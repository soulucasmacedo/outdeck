import type { FastifyRequest } from 'fastify';
import { query } from './db/index.js';

// Internal team workspace: authenticated members can read shared material.
// Only project owners/admins may change it; shared asset deletion is administrative.
export async function authorizeMutation(request: FastifyRequest): Promise<boolean> {
  const principal = request.principal;
  if (!principal) return false;
  if (principal.kind === 'service' || principal.role === 'admin') return true;
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
  const route = request.routeOptions.url ?? '';
  if (route.endsWith('/design/chart')) return true;
  if (route.endsWith('/designs/:id/export')) return true;
  if (principal.role === 'viewer') return false;
  if (request.method === 'DELETE' && route.includes('/media/assets/')) return false;
  const params = request.params as Record<string, string>;
  let sql: string | undefined;
  let id: string | undefined;
  if (route.includes('/projects/:')) {
    id = params.projectId;
    sql = 'SELECT user_id FROM projects WHERE id = $1';
  } else if (route.includes('/presentations/:')) {
    id = params.id ?? params.presentationId;
    sql = 'SELECT pr.user_id FROM presentations p JOIN projects pr ON pr.id = p.project_id WHERE p.id = $1';
  } else if (route.includes('/jobs/:')) {
    id = params.jobId ?? params.id;
    sql = 'SELECT pr.user_id FROM jobs j JOIN presentations p ON p.id = j.presentation_id JOIN projects pr ON pr.id = p.project_id WHERE j.id = $1';
  }
  // Let each route return its existing 400/404 for invalid or missing resources.
  if (!sql || !id || !/^[0-9a-f-]{36}$/i.test(id)) return true;
  const result = await query<{ user_id: string }>(sql, [id]);
  return !result.rowCount || result.rows[0].user_id === principal.id;
}
