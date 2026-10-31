import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import { query } from './db/index.js';

export type OutdeckPrincipal = {
  kind: 'user' | 'service';
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'member' | 'viewer';
};

declare module 'fastify' {
  interface FastifyRequest {
    principal?: OutdeckPrincipal;
  }
}

type PocketBaseRecord = {
  id: string;
  collectionName?: string;
  email?: string;
  nome?: string;
  papel?: string;
  status?: string;
  verified?: boolean;
};

const CACHE_TTL_MS = 60_000;
const principalCache = new Map<string, { principal: OutdeckPrincipal; expiresAt: number }>();

export function tokenMatches(value: unknown, expected: string): boolean {
  const actual = Buffer.from(typeof value === 'string' ? value : '');
  const target = Buffer.from(expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

function pocketBaseConfig() {
  const url = process.env.POCKETBASE_URL?.trim().replace(/\/$/, '');
  const collection = process.env.POCKETBASE_AUTH_COLLECTION?.trim() || 'users_copylot';
  const domains = (process.env.POCKETBASE_ALLOWED_DOMAINS || '')
    .split(',').map((domain) => domain.trim().toLowerCase()).filter(Boolean);
  return { url, collection, domains };
}

export function authConfigured(): boolean {
  return Boolean(pocketBaseConfig().url || process.env.OUTDECK_API_TOKEN);
}

function decodeTokenPayload(token: string): Record<string, unknown> | null {
  const [, payload] = token.split('.');
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function roleFromPapel(papel: string | undefined): OutdeckPrincipal['role'] {
  return papel === 'owner' || papel === 'admin' ? 'admin' : 'member';
}

async function ensureOutdeckUser(email: string, name: string, role: OutdeckPrincipal['role']): Promise<string> {
  const result = await query<{ id: string }>(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, '!pocketbase-oauth', $2, $3::user_role)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, updated_at = NOW()
     RETURNING id`,
    [email, name, role],
  );
  return result.rows[0].id;
}

async function servicePrincipal(): Promise<OutdeckPrincipal | null> {
  const result = await query<{ id: string; email: string; name: string; role: OutdeckPrincipal['role'] }>(
    `SELECT id, email, name, role FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1`,
  );
  const row = result.rows[0];
  return row ? { kind: 'service', ...row } : null;
}

async function verifyPocketBaseToken(token: string): Promise<OutdeckPrincipal | null> {
  const { url, collection, domains } = pocketBaseConfig();
  if (!url) return null;
  const payload = decodeTokenPayload(token);
  if (!payload || payload.type !== 'auth' || typeof payload.id !== 'string') return null;
  if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) return null;

  // PocketBase validates the signature; viewRule "id = @request.auth.id" only returns the record to its own token.
  const response = await fetch(`${url}/api/collections/${encodeURIComponent(collection)}/records/${encodeURIComponent(payload.id)}`, {
    headers: { Authorization: token, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return null;
  const record = await response.json() as PocketBaseRecord;
  const email = record.email?.trim().toLowerCase();
  if (!email || record.id !== payload.id) return null;
  if (record.verified !== true || record.status !== 'ativo') return null;
  if (domains.length && !domains.includes(email.split('@')[1] || '')) return null;

  const name = record.nome?.trim() || email.split('@')[0];
  const role = roleFromPapel(record.papel);
  const id = await ensureOutdeckUser(email, name.slice(0, 150), role);
  return { kind: 'user', id, email, name, role };
}

export async function authenticate(request: FastifyRequest): Promise<OutdeckPrincipal | null> {
  const header = request.headers.authorization;
  const token = typeof header === 'string' ? header.replace(/^Bearer\s+/i, '').trim() : '';
  if (!token) return null;

  const serviceToken = process.env.OUTDECK_API_TOKEN?.trim();
  if (serviceToken && tokenMatches(token, serviceToken)) return servicePrincipal();

  const key = createHash('sha256').update(token).digest('hex');
  const cached = principalCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.principal;

  const principal = await verifyPocketBaseToken(token);
  if (!principal) {
    principalCache.delete(key);
    return null;
  }
  if (principalCache.size > 1000) principalCache.clear();
  principalCache.set(key, { principal, expiresAt: Date.now() + CACHE_TTL_MS });
  return principal;
}

export const authRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get('/me', async (request, reply) => {
    const principal = request.principal;
    if (!principal) return reply.code(401).send({ error: 'Unauthorized' });
    return { id: principal.id, email: principal.email, name: principal.name, role: principal.role, kind: principal.kind };
  });
};
