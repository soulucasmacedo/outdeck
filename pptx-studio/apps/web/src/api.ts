import PocketBase, { ClientResponseError } from 'pocketbase';
import type { AssetReference } from './types';
const configuredBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
export const apiBase = (configuredBase || '/api/v1').replace(/\/$/, '');

const pocketBaseUrl = (import.meta.env.VITE_POCKETBASE_URL as string | undefined) || 'https://pocketbase.figueira.cloud';
const authCollection = (import.meta.env.VITE_POCKETBASE_AUTH_COLLECTION as string | undefined) || 'users_copylot';
export const pb = new PocketBase(pocketBaseUrl);
sessionStorage.removeItem('outdeck-api-token');

export function getApiToken() { return pb.authStore.isValid ? pb.authStore.token : ''; }

export function currentUserLabel() {
  const record = pb.authStore.record;
  return record ? String(record.nome || record.email || '') : '';
}

export async function signInWithGoogle() {
  try {
    await pb.collection(authCollection).authWithOAuth2({ provider: 'google' });
  } catch (err) {
    pb.authStore.clear();
    if (err instanceof ClientResponseError && err.isAbort) throw new Error('O login foi cancelado.');
    if (err instanceof ClientResponseError && [400, 401, 403].includes(err.status)) throw new Error('Seu e-mail não tem acesso ativo ao OutDeck. Peça um convite à equipe responsável.');
    throw new Error('Não foi possível entrar com o Google agora. Tente novamente.');
  }
}

/** Renews the PocketBase session; it also re-checks that the account is still active. */
export async function refreshSession() {
  if (!pb.authStore.isValid) return false;
  try { await pb.collection(authCollection).authRefresh(); return true; }
  catch (err) { if (err instanceof ClientResponseError && [401, 403, 404].includes(err.status)) { pb.authStore.clear(); return false; } return true; }
}

export function signOut() { pb.authStore.clear(); }

export class ApiError extends Error {
  status: number;
  data: Record<string,unknown>;
  constructor(status: number, message: string, data:Record<string,unknown> = {}) { super(message); this.status = status; this.data=data; }
}

async function parseResponse(response: Response) {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.message || `Falha na API (${response.status})`, body);
  }
  return response.status === 204 ? undefined : response.json();
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  const token = getApiToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${apiBase}${path}`, { ...init, headers, signal: init.signal || AbortSignal.timeout(15000) });
  return parseResponse(response) as Promise<T>;
}

export async function downloadBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const headers = new Headers();
  const token = getApiToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(resolveApiPath(path), { headers, signal: signal || AbortSignal.timeout(45000) });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.message || `Não foi possível abrir o arquivo (${response.status})`);
  }
  return response.blob();
}

export async function uploadAsset(file: File): Promise<AssetReference> {
  const headers = new Headers({ Accept: 'application/json', 'Content-Type': 'application/octet-stream' });
  const token = getApiToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${apiBase}/media/uploads`, {
    method: 'POST', headers, body: file, signal: AbortSignal.timeout(45000),
  });
  return parseResponse(response) as Promise<AssetReference>;
}

export function resolveApiPath(path: string): string {
  const origin = apiBase.startsWith('http') ? new URL(apiBase).origin : window.location.origin;
  const target = new URL(path,`${origin}/`);
  if(target.origin!==origin || !['http:','https:'].includes(target.protocol)) throw new Error('Endereço de arquivo inválido.');
  return target.href;
}

export async function checkHealth() {
  const root = apiBase.replace(/\/api\/v1$/, '');
  const response = await fetch(`${root}/health`, { signal: AbortSignal.timeout(8000) });
  return parseResponse(response);
}
