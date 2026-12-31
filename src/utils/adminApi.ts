export const LS_ADMIN_BACKEND_URL = 'ssf_admin_backend_url_v1';
export const DEFAULT_RENDER_BACKEND_URL = 'https://fahim-official-smart-live-tv-4uz8.onrender.com';

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Returns the configured backend API base URL for the standalone Admin Software.
 * Empty string means same-origin (used when hosted together or inside preview).
 */
export function getAdminBackendBaseUrl(): string {
  try {
    const saved = localStorage.getItem(LS_ADMIN_BACKEND_URL);
    if (saved !== null && saved.trim() !== '') {
      return normalizeBaseUrl(saved);
    }
  } catch {
    // Ignore storage errors
  }
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
  if (envBase.trim()) {
    return normalizeBaseUrl(envBase);
  }
  return '';
}

export function setAdminBackendBaseUrl(raw: string): string {
  const normalized = normalizeBaseUrl(raw);
  try {
    if (normalized) {
      localStorage.setItem(LS_ADMIN_BACKEND_URL, normalized);
    } else {
      localStorage.removeItem(LS_ADMIN_BACKEND_URL);
    }
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

export function resolveAdminApiUrl(input: string): string {
  if (!input.startsWith('/api/')) return input;
  const base = getAdminBackendBaseUrl();
  return base ? `${base}${input}` : input;
}

export function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(resolveAdminApiUrl(input), init);
}

export function getAdminDisplayOrigin(): string {
  const base = getAdminBackendBaseUrl();
  if (base) return base;
  if (typeof window !== 'undefined') return window.location.origin;
  return DEFAULT_RENDER_BACKEND_URL;
}
