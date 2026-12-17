# Local PostgreSQL backup and recovery

Use this procedure only for dedicated local databases. It does not define a production backup or recovery process. Stop application writers and background jobs, identify the server, database, role and available disk space, and confirm the target is not shared. Keep database credentials in a protected PostgreSQL password file or equivalent; do not put them in commands, logs or repository files. Backups contain customer data and must be protected and retained according to the owner's policy.

Use PostgreSQL client tools compatible with the server version. Choose a private directory outside the repository, create it with permissions `700`, and use `umask 077`. For each database, set `PGHOST`, `PGPORT`, `PGUSER` and `PGDATABASE` to the verified local source, then create a uniquely named custom-format dump without overwriting an existing file:

```sh
umask 077
backup_dir=/path/to/private/backups
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
backup="$backup_dir/${PGDATABASE}-$(date -u +%Y%m%dT%H%M%SZ).dump"
(set -C; pg_dump --format=custom > "$backup")
```

Check the command succeeded and the file is readable with `pg_restore --list "$backup"`; listing alone does not establish recoverability. Restore into a newly created, isolated disposable PostgreSQL database on a separate local instance. Confirm its identity before restoring; do not restore over an existing database. For an independently owned restore target, use `pg_restore --exit-on-error --no-owner --no-acl --dbname="$RESTORE_DATABASE" "$backup"`, with the connection environment set to that disposable instance. The flags deliberately do not reproduce ownership and grants, so inspect and document those separately before a real recovery.

Compare every table's row count and a deterministic digest of its rows, migration history, column definitions, constraints and validation state, indexes, triggers and functions between the source snapshot and restored database. Investigate differences; PostgreSQL may render equivalent constraint expressions differently, which must be checked individually rather than ignored. To guarantee a consistent comparison on an active server, use an exported repeatable-read snapshot for `pg_dump --snapshot` and source comparisons; otherwise keep all writers stopped throughout the dump and comparison. Recheck that the source has not changed since the verified backup immediately before migration. Verify the documented normalized-SKU preflight in [the product API migration prerequisites](admin-products-api.md). If any check fails, stop before migrating.

For recovery, first preserve the original database and investigate the failure. Restore a verified backup to a separate empty target and validate it before planning a controlled cutover; never use `--clean` or a database reset as an automatic recovery step. A custom dump does not include cluster-wide roles or settings, and a successful restore alone does not prove application behavior. Keep the backup and recovery plan available until post-migration verification is complete, and remove only disposable restore resources created for the exercise.
