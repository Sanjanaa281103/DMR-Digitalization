export const SESSION_STORAGE_KEY = 'gps_part_change_session_token';

type UnauthorizedListener = () => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export function setUnauthorizedHandler(listener: UnauthorizedListener | null): void {
  unauthorizedListener = listener;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getStoredSessionToken(): string | null {
  return localStorage.getItem(SESSION_STORAGE_KEY);
}

export function setStoredSessionToken(token: string | null): void {
  if (token) {
    localStorage.setItem(SESSION_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredSessionToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    cache: 'no-store',
    headers
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (
      response.status === 401 &&
      token &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/activate') &&
      !path.startsWith('/auth/forgot-password') &&
      !path.startsWith('/auth/reset-password')
    ) {
      setStoredSessionToken(null);
      unauthorizedListener?.();
    }
    throw new ApiError(
      response.status,
      payload.error || `Request failed (${response.status})`,
      payload.code,
      payload.fieldErrors
    );
  }
  return payload as T;
}

export function formatPdfDownloadFilename(changeNo?: string | null): string {
  const trimmed = changeNo?.trim();
  if (!trimmed) {
    return 'DMR.pdf';
  }
  const match = /^GPS\d{4}(.+)$/i.exec(trimmed);
  const rawSerial = (match ? match[1] : trimmed.replace(/^GPS1226/i, '')).trim();
  const safeSerial = rawSerial.replace(/[^A-Za-z0-9_-]/g, '');
  return safeSerial ? `DMR${safeSerial}.pdf` : 'DMR.pdf';
}

function parseDownloadFilename(headerValue: string | null, changeNo?: string | null): string {
  if (headerValue) {
    const match = /filename="?([^";]+)"?/i.exec(headerValue);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return formatPdfDownloadFilename(changeNo);
}

export async function downloadRequestPdf(
  requestId: string,
  changeNo?: string | null
): Promise<void> {
  const token = getStoredSessionToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`/api/requests/${encodeURIComponent(requestId)}/pdf`, {
    method: 'GET',
    cache: 'no-store',
    headers
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401 && token) {
      setStoredSessionToken(null);
      unauthorizedListener?.();
    }
    throw new ApiError(
      response.status,
      payload.error || `PDF download failed (${response.status})`,
      payload.code,
      payload.fieldErrors
    );
  }

  const blob = await response.blob();
  const filename = parseDownloadFilename(response.headers.get('Content-Disposition'), changeNo);

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
