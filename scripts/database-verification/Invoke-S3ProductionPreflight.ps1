[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9.-]+$')]
    [string]$PoolerHost,
    [Parameter(Mandatory)]
    [ValidatePattern('^[A-Za-z0-9_.-]{1,100}$')]
    [string]$PoolerUser,
    # Supply only DB_USER read from the running Dispatch container in a trusted VM session.
    [string]$DispatchLogin,
    [string]$Certificate = (Join-Path $env:USERPROFILE 'Downloads\prod-ca-2021.crt')
)

$ErrorActionPreference = 'Stop'
$vm = 'azureuser@zentro-production.indiasouthcentral.cloudapp.azure.com'
$composeHash = '3d0e0e5284d7f49b53be64f708bb85d9c8e0583291b8a2af55db1e7d126f404d'
$runtimeEvidence = 'Pending: verify the staged Compose hash and preserved flags in the trusted VM session.'

if (-not $DispatchLogin) {
    $remote = @'
set -eu
cd /opt/zentro/infra/compose/production
sudo -n docker exec zentro-production-dispatch-courier-service-1 printenv DB_USER
hash=$(sudo -n sha256sum compose.yml)
printf '%s\n' "${hash%% *}"
sudo -n docker compose --env-file release.env --env-file images.env -f compose.yml config --format json 2>/dev/null |
  jq -er '.services as $s |
    $s["dispatch-courier-service"].environment as $d |
    $s["notification-integration-service"].environment as $n |
    if $d.SPRING_FLYWAY_ENABLED == "false" and $d.POD_WORKER_ENABLED == "true"
       and $d.OUTBOX_ENABLED == "true" and (($n.WEBHOOKS_ENABLED // "false") == "false")
    then "FLAGS_OK" else "FLAGS_MISMATCH" end'
'@
    $vmResult = @($remote -replace "`r", '' | ssh.exe -o BatchMode=yes -o StrictHostKeyChecking=yes `
        -o UpdateHostKeys=no -o ConnectTimeout=5 $vm 'bash -s')
    if ($LASTEXITCODE -ne 0 -or $vmResult.Count -ne 3) {
        throw 'Trusted VM access or non-interactive sudo is unavailable. Read only DB_USER in the trusted VM session and rerun with -DispatchLogin.'
    }
    $DispatchLogin = $vmResult[0].Trim()
    if ($vmResult[1].Trim() -ne $composeHash -or $vmResult[2].Trim() -ne 'FLAGS_OK') {
        throw 'Staged Compose checksum or worker/webhook flags differ from the reviewed release configuration.'
    }
    $runtimeEvidence = 'Reviewed staged Compose SHA-256 matched. Flyway=false, POD worker=true, Dispatch outbox=true, webhooks=false.'
}

if ($DispatchLogin -notmatch '^[A-Za-z0-9_.-]{1,100}$') {
    throw 'DispatchLogin must be the container DB_USER value only.'
}
$ca = (Resolve-Path -LiteralPath $Certificate).Path
$sql = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 's3-production-preflight.sql')).Path
$reportDir = Join-Path $env:LOCALAPPDATA ('Zentro-S3-Preflight-' + [guid]::NewGuid().ToString('N'))
New-Item -Path $reportDir -ItemType Directory | Out-Null
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls.exe $reportDir /inheritance:r /grant:r "${me}:(OI)(CI)F" | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Unable to restrict the report directory.' }

$connection = "host=$PoolerHost port=5432 dbname=postgres user=$PoolerUser sslmode=verify-full sslrootcert=/supabase-ca.crt connect_timeout=10"
Write-Host 'Enter the authorized production database password at the PostgreSQL prompt.'
docker run --rm --pull never -it `
    --mount "type=bind,source=$ca,target=/supabase-ca.crt,readonly" `
    --mount "type=bind,source=$sql,target=/preflight.sql,readonly" `
    --mount "type=bind,source=$reportDir,target=/report" `
    postgres:17-alpine psql -X -W --dbname=$connection -v ON_ERROR_STOP=1 `
    -v "app_login=$DispatchLogin" -v "pooler_login=$PoolerUser" `
    -P pager=off -o /report/s3-preflight.txt -f /preflight.sql
if ($LASTEXITCODE -ne 0) { throw 'Preflight query failed. Do not use the partial report for approval.' }

$runtimeEvidence | Add-Content -LiteralPath (Join-Path $reportDir 's3-preflight.txt')
Write-Host "Private report: $(Join-Path $reportDir 's3-preflight.txt')"
Write-Host 'Review the results with the DBA. Query completion does not authorize migration.'
