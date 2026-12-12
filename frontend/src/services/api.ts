import axios, { AxiosError, AxiosRequestConfig } from "axios";

let accessToken: string | null = null;
let onAuthLost: (() => void) | null = null;
let onSession: ((user: any) => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}
export function getAccessToken() {
  return accessToken;
}
export function setAuthLostHandler(fn: () => void) {
  onAuthLost = fn;
}
/** Called with the account of every refreshed session (it may differ if another tab logged in as someone else). */
export function setSessionHandler(fn: (user: any) => void) {
  onSession = fn;
}

export const http = axios.create({ baseURL: "/api", withCredentials: true, timeout: 30000 });

http.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

let refreshing: Promise<any> | null = null;

/** Resolves to the new session, or null when the server says it is gone (401/403).
 *  Rejects on network errors, rate limits and server errors: the user is still signed in then. */
export async function refreshSession(): Promise<any> {
  if (!refreshing) {
    refreshing = axios
      .post("/api/auth/refresh", {}, { withCredentials: true, headers: { "X-Requested-With": "XMLHttpRequest" } })
      .then((r) => {
        accessToken = r.data.data.access_token;
        onSession?.(r.data.data.user);
        return r.data.data;
      })
      .catch((e: AxiosError) => {
        const status = e.response?.status;
        if (status === 401 || status === 403) {
          accessToken = null;
          return null;
        }
        throw e;
      })
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

// These work without a session, so a 401 from them is a real answer, not an expired token.
const NO_REFRESH = ["/auth/staff/login", "/auth/customer/", "/auth/refresh", "/auth/logout"];

http.interceptors.response.use(
  (r) => r,
  async (error: AxiosError<any>) => {
    const original: any = error.config;
    const url = original?.url || "";
    if (error.response?.status === 401 && !original?._retry && !NO_REFRESH.some((p) => url.startsWith(p)) && accessToken) {
      original._retry = true;
      let session: any;
      try {
        session = await refreshSession();
      } catch {
        return Promise.reject(error);
      }
      if (session?.access_token) {
        original.headers.Authorization = `Bearer ${session.access_token}`;
        return http(original);
      }
      onAuthLost?.();
    }
    return Promise.reject(error);
  },
);

export interface ApiFailure {
  message: string;
  code?: string;
  status?: number;
  details?: { field: string; message: string }[];
}

export function parseError(err: unknown): ApiFailure {
  const e = err as AxiosError<any>;
  if (e?.response?.data?.error) {
    const er = e.response.data.error;
    return { message: er.message, code: er.code, status: e.response.status, details: er.details };
  }
  if (e?.code === "ECONNABORTED") return { message: "The server took too long to respond. Please try again." };
  if (e?.message === "Network Error") return { message: "Cannot reach the server. Check your internet connection." };
  return { message: (e as any)?.message || "Something went wrong" };
}

export interface Page<T> {
  data: T;
  meta?: { page: number; per_page: number; total: number; pages: number; unread?: number };
}

export async function get<T = any>(url: string, params?: Record<string, any>, config?: AxiosRequestConfig): Promise<Page<T>> {
  const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== "" && v !== undefined && v !== null));
  const r = await http.get(url, { params: clean, ...config });
  return { data: r.data.data as T, meta: r.data.meta };
}
export async function post<T = any>(url: string, body?: any, config?: AxiosRequestConfig): Promise<Page<T>> {
  const r = await http.post(url, body ?? {}, config);
  return { data: r.data.data as T, meta: r.data.meta };
}
export async function put<T = any>(url: string, body?: any): Promise<Page<T>> {
  const r = await http.put(url, body ?? {});
  return { data: r.data.data as T, meta: r.data.meta };
}
export async function del<T = any>(url: string): Promise<Page<T>> {
  const r = await http.delete(url);
  return { data: r.data.data as T, meta: r.data.meta };
}

/** Fetch a protected binary (e.g. payment screenshot) as an object URL. */
export async function fetchBlobUrl(url: string): Promise<string> {
  const r = await http.get(url, { responseType: "blob" });
  return URL.createObjectURL(r.data);
}

export async function downloadCsv(url: string, params: Record<string, any>, filename: string) {
  let r;
  try {
    r = await http.get(url, { params: { ...params, format: "csv" }, responseType: "blob" });
  } catch (e: any) {
    // The error body arrives as a Blob here; turn it back into JSON so parseError can read the message.
    const body = e?.response?.data;
    if (body instanceof Blob) {
      try { e.response.data = JSON.parse(await body.text()); } catch { /* not JSON: keep the generic message */ }
    }
    throw e;
  }
  const href = URL.createObjectURL(r.data);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export const fileUrl = (id?: string | null) => (id ? `/api/public/files/${id}` : null);
