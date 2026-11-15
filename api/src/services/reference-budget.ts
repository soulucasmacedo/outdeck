/** Callers hold outdeck.reference.ai.budget until their reservation is committed. */
export const referenceDailyUsageSql = `SELECT (
  (SELECT count(*) FROM design_reference_jobs WHERE created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') +
  (SELECT count(*) FROM design_briefing_jobs WHERE created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') +
  (SELECT count(*) FROM design_edit_reviews WHERE created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
)::int AS total`;
