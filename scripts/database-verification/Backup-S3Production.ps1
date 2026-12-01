[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[A-Za-z0-9_.-]{1,100}$')]
    [string]$DispatchRole,
    [Parameter(Mandatory)]
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9.-]+$')]
    [string]$PoolerHost,
    [Parameter(Mandatory)]
    [ValidatePattern('^[A-Za-z0-9_.-]{1,100}$')]
    [string]$PoolerUser,
    [string]$Certificate = (Join-Path $env:USERPROFILE 'Downloads\prod-ca-2021.crt')
)

$ErrorActionPreference = 'Stop'
function Invoke-Docker {
    docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed ($($args[0]))." }
}

$ca = (Resolve-Path -LiteralPath $Certificate).Path
$id = [guid]::NewGuid().ToString('N')
$directory = Join-Path $env:LOCALAPPDATA "Zentro-S3-PrivateBackup-$id"
New-Item -ItemType Directory -Path $directory | Out-Null
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls.exe $directory /inheritance:r /grant:r "${me}:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not protect the backup directory.' }
Write-Host "Private backup directory: $directory"

$aclQuery = @'
WITH objects AS (
  SELECT 'schema' AS kind, nspname AS object_name, pg_get_userbyid(nspowner) AS owner,
         ARRAY(SELECT entry::text FROM unnest(nspacl) AS entry ORDER BY entry::text)::text AS acl,
         has_schema_privilege(:'app_role', oid, 'USAGE')::text AS app_access
  FROM pg_namespace WHERE nspname = 'dispatch'
  UNION ALL
  SELECT c.relkind::text, c.relname, pg_get_userbyid(c.relowner),
         ARRAY(SELECT entry::text FROM unnest(c.relacl) AS entry ORDER BY entry::text)::text,
         CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(:'app_role', c.oid, 'USAGE')::text
              ELSE concat_ws('/', has_table_privilege(:'app_role', c.oid, 'SELECT'),
                    has_table_privilege(:'app_role', c.oid, 'INSERT'),
                    has_table_privilege(:'app_role', c.oid, 'UPDATE'),
                    has_table_privilege(:'app_role', c.oid, 'DELETE')) END
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'dispatch' AND c.relkind IN ('r','p','v','m','S')
  UNION ALL
  SELECT 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         pg_get_userbyid(p.proowner),
         ARRAY(SELECT entry::text FROM unnest(p.proacl) AS entry ORDER BY entry::text)::text,
         has_function_privilege(:'app_role', p.oid, 'EXECUTE')::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'dispatch'
  UNION ALL
  SELECT 'default-acl', pg_get_userbyid(a.defaclrole) || ':' || a.defaclobjtype::text,
         pg_get_userbyid(a.defaclrole),
         ARRAY(SELECT entry::text FROM unnest(a.defaclacl) AS entry ORDER BY entry::text)::text, ''
  FROM pg_default_acl a WHERE a.defaclnamespace = 'dispatch'::regnamespace
)
SELECT * FROM objects ORDER BY kind, object_name;
'@

$dependencyQuery = @'
SELECT DISTINCT target.type, target.identity
FROM pg_depend d
CROSS JOIN LATERAL pg_identify_object(d.classid, d.objid, d.objsubid) AS source
CROSS JOIN LATERAL pg_identify_object(d.refclassid, d.refobjid, d.refobjsubid) AS target
WHERE (source.schema = 'dispatch' OR
       (d.classid = 'pg_namespace'::regclass AND d.objid = 'dispatch'::regnamespace))
  AND ((target.schema IS NOT NULL AND target.schema NOT IN ('dispatch','pg_catalog','information_schema'))
       OR target.type IN ('extension','foreign server'))
ORDER BY target.type, target.identity;
'@

$metadata = @'
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT 'dispatch'::regnamespace, :'app_role'::regrole;
\o /backup/restore-roles.sql
WITH RECURSIVE scoped_roles(oid) AS (
  SELECT :'app_role'::regrole::oid
  UNION
  SELECT refobjid FROM pg_shdepend d
  CROSS JOIN LATERAL pg_identify_object(d.classid,d.objid,d.objsubid) AS obj
  WHERE d.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
    AND d.refclassid = 'pg_authid'::regclass AND d.objid <> 0
    AND (obj.schema = 'dispatch' OR (d.classid = 'pg_namespace'::regclass
                                   AND d.objid = 'dispatch'::regnamespace)
         OR (d.classid = 'pg_default_acl'::regclass AND EXISTS (
             SELECT FROM pg_default_acl a WHERE a.oid=d.objid
               AND a.defaclnamespace='dispatch'::regnamespace)))
), roles(oid) AS (
  SELECT oid FROM scoped_roles
  UNION
  SELECT m.roleid FROM roles r JOIN pg_auth_members m ON m.member = r.oid
)
SELECT format('CREATE ROLE %I NOLOGIN %s;', rolname, CASE WHEN rolinherit THEN 'INHERIT' ELSE 'NOINHERIT' END)
FROM roles JOIN pg_roles USING (oid) WHERE rolname <> 'postgres' AND rolname !~ '^pg_' ORDER BY rolname;
\o /backup/production-grants.txt
'@
$encoding = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText((Join-Path $directory 'metadata.sql'), "$metadata`n$aclQuery`n\o /backup/production-dependencies.txt`n$dependencyQuery`nROLLBACK;`n", $encoding)
[System.IO.File]::WriteAllText((Join-Path $directory 'check-grants.sql'), $aclQuery, $encoding)
[System.IO.File]::WriteAllText((Join-Path $directory 'check-dependencies.sql'), $dependencyQuery, $encoding)

$connection = "host=$PoolerHost port=5432 dbname=postgres user=$PoolerUser sslmode=verify-full sslrootcert=/supabase-ca.crt connect_timeout=10"
$export = @('run', '--rm', '--pull', 'never', '-it', '--mount', "type=bind,source=$ca,target=/supabase-ca.crt,readonly",
    '--mount', "type=bind,source=$directory,target=/backup", 'postgres:17-alpine')

Write-Host 'Enter the production password at each PostgreSQL prompt. Keep schema changes paused during capture.'
Invoke-Docker @export pg_dump -W --dbname=$connection --schema=dispatch --strict-names `
    --format=custom --no-publications --no-subscriptions --lock-wait-timeout=5s --file=/backup/dispatch.dump
Invoke-Docker @export psql -X -qAt -W --dbname=$connection -v ON_ERROR_STOP=1 `
    -v "app_role=$DispatchRole" -f /backup/metadata.sql

$network = 'zentro-s3-backup-' + $id.Substring(0, 10)
$container = "$network-pg"
$localPassword = [guid]::NewGuid().ToString('N')
$networkCreated = $false
$containerStarted = $false
$verified = $false
try {
    Invoke-Docker network create --internal $network | Out-Null
    $networkCreated = $true
    Invoke-Docker run --rm --pull never -d --name $container --network $network `
        -e "POSTGRES_PASSWORD=$localPassword" --mount "type=bind,source=$directory,target=/backup,readonly" postgres:17-alpine | Out-Null
    $containerStarted = $true
    $ready = $false
    foreach ($attempt in 1..30) {
        docker exec $container pg_isready -h 127.0.0.1 -U postgres -d postgres *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Local restore database did not become ready.' }

    Invoke-Docker exec $container psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 -f /backup/restore-roles.sql
    Invoke-Docker exec $container pg_restore -U postgres -d postgres --single-transaction --exit-on-error /backup/dispatch.dump
    $restoredGrants = @(Invoke-Docker exec $container psql -X -qAt -U postgres -d postgres `
        -v ON_ERROR_STOP=1 -v "app_role=$DispatchRole" -f /backup/check-grants.sql)
    $productionGrants = @(Get-Content -LiteralPath (Join-Path $directory 'production-grants.txt') -Encoding UTF8)
    if ($productionGrants.Count -eq 0 -or ($productionGrants -join "`n") -cne ($restoredGrants -join "`n")) {
        throw 'Grant comparison failed. Ask the DBA to review external role memberships or privileges before using this backup.'
    }
    $restoredDependencies = @(Invoke-Docker exec $container psql -X -qAt -U postgres -d postgres `
        -v ON_ERROR_STOP=1 -f /backup/check-dependencies.sql)
    $productionDependencies = @(Get-Content -LiteralPath (Join-Path $directory 'production-dependencies.txt') -Encoding UTF8)
    if (($productionDependencies -join "`n") -cne ($restoredDependencies -join "`n")) {
        throw 'External dependency comparison failed. Have the DBA review the private dependency list.'
    }

    $history = Invoke-Docker exec $container psql -XAt -U postgres -d postgres -v ON_ERROR_STOP=1 -c `
        "SELECT count(*)=8 AND count(*) FILTER (WHERE version IS NOT NULL AND success)=8 AND bool_and(CASE version WHEN '5' THEN checksum=1530139319 WHEN '8' THEN checksum=2125172075 ELSE true END) FROM dispatch.flyway_schema_history WHERE version IS NOT NULL"
    if ($history -cne 't') { throw 'Restored legacy Flyway history did not pass verification.' }

    $hash = (Get-FileHash -LiteralPath (Join-Path $directory 'dispatch.dump') -Algorithm SHA256).Hash
    @('PASS: S3 archive restored in isolated PostgreSQL 17 with ownership and ACLs enabled.',
      'Dispatch ownership, ACLs and examined effective application privileges matched production.',
      'Catalog-visible external dependencies matched the source. Dependencies resolved dynamically at runtime remain a DBA review item.',
      'Legacy Flyway V1-V8 and historical V5/V8 checksums verified.',
      "dispatch.dump SHA-256: $hash") | Set-Content -LiteralPath (Join-Path $directory 'recovery-evidence.txt') -Encoding ASCII
    $verified = $true
} finally {
    if ($containerStarted) { docker stop $container | Out-Null; if ($LASTEXITCODE -ne 0) { Write-Warning "Remove local container $container." } }
    if ($networkCreated) { docker network rm $network | Out-Null; if ($LASTEXITCODE -ne 0) { Write-Warning "Remove local network $network." } }
}
if ($verified) { Write-Host "Recovery verified. Evidence: $(Join-Path $directory 'recovery-evidence.txt')" }
