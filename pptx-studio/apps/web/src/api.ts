import type { AssetReference } from './types';
const configuredBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
export const apiBase = (configuredBase || '/api/v1').replace(/\/$/, '');

let token = sessionStorage.getItem('outdeck-api-token') || '';

export function setApiToken(value: string) {
  token = value.trim();
  if (token) sessionStorage.setItem('outdeck-api-token', token);
  else sessionStorage.removeItem('outdeck-api-token');
}

export function getApiToken() { return token; }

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
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`${apiBase}${path}`, { ...init, headers, signal: init.signal || AbortSignal.timeout(15000) });
  return parseResponse(response) as Promise<T>;
}

export async function downloadBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const headers = new Headers();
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
