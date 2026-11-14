BEGIN;
-- Existing attempts and image bytes are preserved. Each image in a message has
-- its own durable reservation so retries and the shared budget remain accurate.
ALTER TABLE design_briefing_jobs DROP CONSTRAINT IF EXISTS design_briefing_jobs_pkey;
ALTER TABLE design_briefing_jobs ADD CONSTRAINT design_briefing_jobs_pkey PRIMARY KEY(message_id,image_id);
ALTER TABLE design_briefing_images DROP CONSTRAINT IF EXISTS design_briefing_images_data_check;
ALTER TABLE design_briefing_images ADD CONSTRAINT design_briefing_images_data_check CHECK(octet_length(data)>0 AND octet_length(data)<=8388608);
COMMIT;
