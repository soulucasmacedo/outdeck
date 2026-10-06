SELECT e.id, e.status, e."startedAt", e."stoppedAt",
  d.data::jsonb #>> '{resultData,lastNodeExecuted}' AS last_node,
  d.data::jsonb #>> '{resultData,error,message}' AS error_message
FROM execution_entity e
LEFT JOIN execution_data d ON d."executionId" = e.id
WHERE e."workflowId" = '2QaYJOqfyK2WY58Q'
ORDER BY e.id DESC LIMIT 5;
SELECT jsonb_typeof(data::jsonb->0->'resultData') AS result_type,
  jsonb_typeof(data::jsonb->0->'executionData') AS execution_type
FROM execution_data WHERE "executionId" = 11493;
WITH record AS (SELECT data::jsonb AS items FROM execution_data WHERE "executionId" = 11493),
result AS (SELECT items, items->((items->0->>'resultData')::int) AS body FROM record)
SELECT jsonb_typeof(body) AS body_type, jsonb_typeof(body->'error') AS error_type,
  jsonb_typeof(body->'lastNodeExecuted') AS last_node_type
FROM result;
WITH record AS (SELECT data::jsonb AS items FROM execution_data WHERE "executionId" = 11493),
result AS (SELECT items, items->((items->0->>'resultData')::int) AS body FROM record),
error_object AS (SELECT items, body,
  items->((body->>'error')::int) AS problem FROM result)
SELECT CASE WHEN (body->>'lastNodeExecuted') ~ '^[0-9]+$'
    THEN items->>((body->>'lastNodeExecuted')::int)
    ELSE body->>'lastNodeExecuted' END AS last_node,
  CASE WHEN (problem->>'message') ~ '^[0-9]+$'
    THEN items->>((problem->>'message')::int)
    ELSE problem->>'message' END AS error_message
FROM error_object;
WITH record AS (SELECT data::jsonb AS items FROM execution_data WHERE "executionId" = 11493),
result AS (SELECT items, items->((items->0->>'resultData')::int) AS body FROM record),
error_object AS (SELECT items->((body->>'error')::int) AS problem FROM result)
SELECT jsonb_object_keys(problem) FROM error_object;
WITH record AS (SELECT data::jsonb AS items FROM execution_data WHERE "executionId" = 11493),
result AS (SELECT items, items->((items->0->>'resultData')::int) AS body FROM record),
error_object AS (SELECT items, items->((body->>'error')::int) AS problem FROM result)
SELECT CASE WHEN (problem->>'description') ~ '^[0-9]+$'
  THEN items->>((problem->>'description')::int)
  ELSE problem->>'description' END AS error_description
FROM error_object;
