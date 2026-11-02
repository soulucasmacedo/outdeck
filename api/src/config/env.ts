import { resolve } from 'node:path';
import { config } from 'dotenv';

// Server-side only. Existing process/container variables keep precedence.
config({ path: resolve(__dirname,'../../../.env.local') });
config();
if (!process.env.WORKERS_AI_API_TOKEN && process.env.TOKEN_WORKERAI) process.env.WORKERS_AI_API_TOKEN = process.env.TOKEN_WORKERAI;
// The manually supplied second token is used only with an explicit vision account.
if (process.env.WORKERS_AI_VISION_ACCOUNT_ID && !process.env.WORKERS_AI_VISION_API_TOKEN && process.env.TOKEN_DOIS_WORKERAI) process.env.WORKERS_AI_VISION_API_TOKEN = process.env.TOKEN_DOIS_WORKERAI;
