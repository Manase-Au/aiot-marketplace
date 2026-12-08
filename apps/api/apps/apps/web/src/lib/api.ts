const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000/api/v1';

export class ApiError extends Error {
  constructor(message: string, public status: number, public errors?: { field: string; message: string }[]) { super(message); }
}

let accessToken: string | null = null;
export const setAccessToken = (t: string | null) => { accessToken = t; };
export const hasAccessToken = () => !!accessToken;

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!res.ok) { accessToken = null; return false; }
      accessToken = (await res.json()).data.accessToken;
      return true;
    } catch { return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
  })();
  return refreshing;
}

interface Options { method?: string; body?: unknown; form?: FormData; token?: string | null; retry?: boolean }

async function request<T>(path: string, opts: Options = {}): Promise<T> {
  const token = opts.token === undefined ? accessToken : opts.token;
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET', credentials: 'include',
      headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
  } catch { throw new ApiError('Cannot reach the server. Check your connection and try again.', 0); }

  if (res.status === 401 && opts.retry !== false && opts.token === undefined && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    if (await refresh()) return request<T>(path, { ...opts, retry: false });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(json?.message ?? 'Something went wrong. Please try again.', res.status, json?.errors);
  return json.data as T;
}

export const api = {
  get: <T>(path: string, o?: Options) => request<T>(path, o),
  post: <T>(path: string, body?: unknown, o?: Options) => request<T>(path, { ...o, method: 'POST', body: body ?? undefined }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', form }),
  /** Fetches a protected file with the bearer token and saves it with the given file name. */
  async download(path: string, filename: string) {
    const doOnce = () => fetch(`${BASE}${path}`, { credentials: 'include', headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
    let res = await doOnce();
    if (res.status === 401 && (await refresh())) res = await doOnce();
    if (!res.ok) { const j = await res.json().catch(() => null); throw new ApiError(j?.message ?? 'Could not download the file.', res.status); }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  /** Fetches a protected file with the bearer token and opens it in a new tab. */
  async openFile(path: string) {
    const doOnce = () => fetch(`${BASE}${path}`, { credentials: 'include', headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
    let res = await doOnce();
    if (res.status === 401 && (await refresh())) res = await doOnce();
    if (res.status === 404) throw new ApiError('This file is no longer available. Please upload it again.', 404);
    if (!res.ok) throw new ApiError('Could not open the document.', res.status);
    const url = URL.createObjectURL(await res.blob());
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
