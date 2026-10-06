# OutDeck implementation notes

## Verified baseline

- The VPS API health endpoint returned `200` with PostgreSQL healthy.
- The processor generated editable PPTX files, PDFs, and PNG previews. A saved five-slide deck was inspected: readable and valid, but its content pages used a single generic text-card layout.
- The API image had compiled JavaScript only; the workspace now contains a recoverable API source tree plus the project and job console routes.
- Public generation previously accepted invalid request bodies as empty objects. The revised handler reports validation errors and normalizes `briefing`/`slideCountTarget` into the existing n8n payload contract.

## API access

Production product routes require `Authorization: Bearer <OUTDECK_API_TOKEN>`. The health route remains public. Internal callbacks continue to work without a token unless `INTERNAL_API_TOKEN` is configured, to avoid breaking the current n8n workflow. Before public deployment, verify that internal callbacks cannot be reached through the public proxy and configure the shared internal token across the callers.

The frontend must receive its token at runtime through the sign-in prompt. Never bake it into `VITE_*` variables because Vite includes those values in public browser assets.

## Visual contract

`theme_config.visual_style` selects one of three palettes. Colors can still be overridden per presentation. The new layouts map to the existing PostgreSQL `layout_type_enum`, so no database migration is needed.

## DNS / HTTPS dependency

The audited candidates `api.outdeck.figueira.cloud`, `api.pptx.figueira.cloud`, and `api.figueira.cloud` did not resolve. Nginx syntax was valid, but the existing OutDeck API vhost only listened on HTTP. DNS must point the selected hostname at the VPS before Certbot can issue a trusted certificate.
