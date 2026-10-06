SELECT id, status, "startedAt", "stoppedAt" FROM execution_entity
WHERE "workflowId" = '2QaYJOqfyK2WY58Q'
ORDER BY id DESC LIMIT 1;
WITH latest AS (
  SELECT e.id, e.status, d.data::jsonb AS items
  FROM execution_entity e
  LEFT JOIN execution_data d ON d."executionId" = e.id
  WHERE e."workflowId" = '2QaYJOqfyK2WY58Q'
  ORDER BY e.id DESC LIMIT 1
), result AS (
  SELECT id, status, items,
    items->((items->0->>'resultData')::int) AS body
  FROM latest WHERE items IS NOT NULL
), problem AS (
  SELECT id, status, items, body,
    items->((body->>'error')::int) AS error
  FROM result WHERE body ? 'error'
)
SELECT id, status,
  CASE WHEN (body->>'lastNodeExecuted') ~ '^[0-9]+$'
    THEN items->>((body->>'lastNodeExecuted')::int)
    ELSE body->>'lastNodeExecuted' END AS last_node,
  CASE WHEN (error->>'message') ~ '^[0-9]+$'
    THEN items->>((error->>'message')::int)
    ELSE error->>'message' END AS error_message,
  CASE WHEN (error->>'description') ~ '^[0-9]+$'
    THEN items->>((error->>'description')::int)
    ELSE error->>'description' END AS error_description
FROM problem;
