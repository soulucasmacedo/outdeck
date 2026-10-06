SELECT schemaname, tablename
FROM pg_tables
WHERE tablename LIKE 'execution%'
ORDER BY schemaname, tablename;
SELECT c.relname, a.attname
FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
WHERE c.relname IN ('execution_entity', 'execution_data') AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY c.relname, a.attnum;
SELECT c.relname, c.relowner::regrole AS owner, has_table_privilege(current_user, c.oid, 'SELECT') AS can_read
FROM pg_class c
WHERE c.relname IN ('execution_entity', 'execution_data');
