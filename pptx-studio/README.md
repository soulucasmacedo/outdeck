# OutDeck

OutDeck turns a presentation brief into a structured story, an editable PowerPoint, a PDF, and slide previews. The current workspace contains the React console, orchestration API, and PPTX processor.

## Local development

1. Copy `apps/web/.env.example` to `apps/web/.env.local`.
2. Install dependencies and start the web console from `apps/web` with `npm install` and `npm run dev`.
3. Start the API from `apps/api` with `npm install` and `npm start`. Provide `DATABASE_URL` and `N8N_WEBHOOK_URL`; in production also set `OUTDECK_API_TOKEN` and an exact `CORS_ORIGINS` list.
4. Run the processor from `apps/processor` with `npm ci`, `npm run build`, and `npm start`. LibreOffice and Poppler are needed for PDF and PNG previews.

The web console stores its bearer token in `sessionStorage` for the current browser session. Do not add a production token to a `VITE_*` build variable; those values are public in the generated JavaScript.

## API console contract

- `GET /api/v1/overview`
- `GET /api/v1/projects` and `POST /api/v1/projects`
- `GET /api/v1/projects/:projectId/presentations` and `POST /api/v1/projects/:projectId/presentations`
- `POST /api/v1/presentations/:id/generate`
- `GET /api/v1/jobs`, `GET /api/v1/jobs/:jobId`, and `GET /api/v1/jobs/:jobId/events/stream`
- `GET /api/v1/download/:jobId/:filename`

The generate endpoint accepts `prompt` or `briefing`, `objective`, `audience`, `language`, `tone`, `slideCount` or `slideCountTarget`, and `themeConfig`. Invalid JSON is rejected with `400` rather than silently replaced by an empty brief.

## Design directions

The processor supports `editorial_minimal`, `executive_dark`, and `bold_future`. Its seven database-compatible layouts are `title_slide`, `bullet_points`, `two_columns`, `stat_highlight`, `quote`, `table_grid`, and `closing_slide`.

## Deployment notes

The current VPS serves the API through an Nginx vhost for the old `api.pptx.figueira.cloud` name, but the audited API hostnames did not resolve in DNS. Create an A record for the chosen API hostname before issuing a trusted TLS certificate. Keep the API and database ports private; expose the API through Nginx after HTTPS and the token are configured.
