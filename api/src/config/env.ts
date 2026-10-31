import { resolve } from 'node:path';
import { config } from 'dotenv';

// Server-side only. Existing process/container variables keep precedence.
config({ path: resolve(__dirname,'../../../.env.local') });
config();
if (!process.env.WORKERS_AI_API_TOKEN && process.env.TOKEN_WORKERAI) process.env.WORKERS_AI_API_TOKEN = process.env.TOKEN_WORKERAI;
