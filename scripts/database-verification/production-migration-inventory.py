"""Build an offline migration checksum inventory from Git and the S3 backup."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zlib


ROOT = Path(__file__).resolve().parents[2]
HISTORICAL_MANIFEST = "0ccd38366a29a41d8d27aeb0888c57320f97dc8484546f9e5ee78b47b24882e8"
S3_V5_CHECKSUM = 1530139319
S3_V8_RECORDED_CHECKSUM = 2125172075
SERVICES = {
    "S1": ("identity-partner-service", "identity"),
    "S2": ("parcel-pricing-service", "pricing"),
    "S3": ("dispatch-courier-service", "dispatch"),
    "S4": ("tracking-reporting-service", "tracking"),
    "S5": ("notification-integration-service", "notification"),
}
MIGRATION_NAME = re.compile(r"V([1-9][0-9]*)__[^/\\]+\.sql")


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def flyway_checksum(data):
    # Flyway ignores the initial UTF-8 BOM and line endings, and stores a signed CRC32.
    sql = data.decode("utf-8-sig").replace("\r", "").replace("\n", "")
    checksum = zlib.crc32(sql.encode("utf-8"))
    return int.from_bytes(checksum.to_bytes(4, "big"), "big", signed=True)


def migration_record(name, data):
    match = MIGRATION_NAME.fullmatch(name)
    if not match:
        raise ValueError(f"unexpected migration filename: {name}")
    return {
        "version": int(match[1]),
        "script": name,
        "sha256": sha256(data),
        "flyway_checksum": flyway_checksum(data),
    }


def historical_s3(backup):
    manifest = (backup / "migration-artifact-manifest.json").read_bytes()
    if sha256(manifest) != HISTORICAL_MANIFEST:
        raise ValueError("S3 historical manifest SHA-256 differs from the owner-approved manifest")

    artifact = backup / "migration-artifact"
    entries = json.loads(manifest)["files"]
    if {path.name for path in artifact.iterdir()} != {entry["file"] for entry in entries}:
        raise ValueError("S3 historical artifact file set differs from the manifest")

    records = []
    for entry in entries:
        record = migration_record(entry["file"], (artifact / entry["file"]).read_bytes())
        if record["sha256"] != entry["sha256"] or record["flyway_checksum"] != entry["flywayChecksum"]:
            raise ValueError(f"S3 historical migration differs from the manifest: {record['script']}")
        records.append(record)

    records.sort(key=lambda record: record["version"])
    if [record["version"] for record in records] != list(range(1, 8)):
        raise ValueError("S3 historical artifact must contain exactly V1 through V7")
    if records[4]["flyway_checksum"] != S3_V5_CHECKSUM:
        raise ValueError("S3 historical V5 checksum is unexpected")
    return records


def git(*args):
    result = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, check=True)
    return result.stdout


def release_migrations(release, service):
    directory = f"backend/{service}/src/main/resources/db/migration/"
    paths = git("ls-tree", "-r", "--name-only", "-z", release, "--", directory).decode().split("\0")
    migrations = []
    for path in filter(None, paths):
        data = git("show", f"{release}:{path}")
        record = migration_record(path.removeprefix(directory), data)
        if service == SERVICES["S3"][0] and record["version"] == 8:
            if zlib.crc32(data) != S3_V8_RECORDED_CHECKSUM or record["flyway_checksum"] != 1645854167:
                raise ValueError("S3 V8 bytes differ from the documented production checksum evidence")
            record["production_recorded_checksum"] = S3_V8_RECORDED_CHECKSUM
        migrations.append(record)
    migrations.sort(key=lambda record: record["version"])
    versions = [record["version"] for record in migrations]
    if not versions or len(set(versions)) != len(versions):
        raise ValueError(f"missing migration set or duplicate versions for {service}")
    return migrations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--historical-backup", required=True, type=Path)
    parser.add_argument("--release", required=True, help="full 40-character release commit SHA")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.release):
        parser.error("--release must be a full lowercase commit SHA")

    try:
        historical = historical_s3(args.historical_backup)
        inventory = {"release": args.release, "services": {}}
        for key, (service, schema) in SERVICES.items():
            migrations = release_migrations(args.release, service)
            if key == "S3":
                migrations = historical + [record for record in migrations if record["version"] >= 8]
                if 8 not in {record["version"] for record in migrations}:
                    raise ValueError("release is missing S3 V8")
            inventory["services"][key] = {"history_schema": schema, "migrations": migrations}
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Migration inventory failed: {error}\n")

    print(json.dumps(inventory, indent=2))


if __name__ == "__main__":
    main()
