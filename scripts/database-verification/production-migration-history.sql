\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';

SELECT installed_rank, version, script, checksum, success
FROM :"history_schema".flyway_schema_history
ORDER BY installed_rank;

ROLLBACK;
