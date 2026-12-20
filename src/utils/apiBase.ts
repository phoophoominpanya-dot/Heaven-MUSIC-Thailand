const API_BASE_STORAGE_KEY = 'heaven_api_base_url_v1';

function normalizeOrigin(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Returns the configured external backend API base URL (e.g. from VITE_API_BASE_URL
 * or user override), or '' when talking to the same origin.
 */
export function getApiBaseUrl(): string {
  try {
    const stored =
      typeof window !== 'undefined' ? window.localStorage?.getItem(API_BASE_STORAGE_KEY) : '';
    const normStored = normalizeOrigin(stored);
    if (normStored) return normStored;
  } catch {
    // ignore storage access issues
  }

  const envBase = normalizeOrigin(
    (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL
  );
  return envBase;
}

export function setCustomApiBaseUrl(url: string): void {
  try {
    const norm = normalizeOrigin(url);
    if (norm) window.localStorage?.setItem(API_BASE_STORAGE_KEY, norm);
    else window.localStorage?.removeItem(API_BASE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * True when running inside a packaged or static host where no Express /api/*
 * backend exists on the current window origin.
 * Returns false on the hosted Web App (*.run.app) and dev server (localhost:3000).
 */
export function isStaticPackagedOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  if (getApiBaseUrl()) return false;

  const { protocol, hostname, port } = window.location;
  if (protocol === 'file:' || protocol === 'capacitor:' || protocol === 'app:') return true;

  // Capacitor Android WebView serves local dist/ at https://localhost (no port)
  if (protocol === 'https:' && hostname === 'localhost' && !port) return true;

  // Electron embedded static server runs on http://localhost:17841 (not dev port 3000)
  const win = window as Window & { heavenDesktop?: unknown; Capacitor?: unknown };
  if (win.Capacitor) return true;
  if (win.heavenDesktop && (hostname === 'localhost' || hostname === '127.0.0.1') && port !== '3000') {
    return true;
  }

  // GitHub Pages static deployments
  if (/\.github\.io$/i.test(hostname)) return true;

  return false;
}

export function isLocalExpressOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  const { protocol, hostname, port } = window.location;
  if (getApiBaseUrl()) return true;
  if (protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1') && port === '3000') {
    return true;
  }
  return !isStaticPackagedOrigin();
}

export function apiUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  const base = getApiBaseUrl();
  if (!base) return path;
  return `${base}${path}`;
}

export function resolveArtworkSrc(src?: string): string {
  if (!src) return '';
  if (src.startsWith('/') || src.startsWith('data:') || src.startsWith('blob:')) {
    return src.startsWith('/api/') ? apiUrl(src) : src;
  }
  if (isStaticPackagedOrigin() && !getApiBaseUrl()) {
    // No backend /api/artwork proxy on static hosts; load HTTPS image directly.
    return /^https?:\/\//i.test(src) ? src : '';
  }
  return `${apiUrl('/api/artwork')}?url=${encodeURIComponent(src)}`;
}

export function isArtworkProxyUrl(url: string): boolean {
  return url.startsWith('/api/artwork') || url.includes('/api/artwork?url=');
}

let bridgeInstalled = false;

/**
 * Installs a narrow fetch interceptor ONLY for relative `/api/*` requests when
 * running inside a packaged/static build (Android APK, GitHub Pages, Electron EXE)
 * or when VITE_API_BASE_URL is explicitly configured.
 *
 * On the working Web App (dev server localhost:3000 / hosted *.run.app), this is
 * a complete no-op so existing Web App behavior is 100% untouched.
 */
export function installPackagedApiBridge(): void {
  if (typeof window === 'undefined' || bridgeInstalled) return;
  const configuredBase = getApiBaseUrl();
  const staticOrigin = isStaticPackagedOrigin();
  const isDifferentConfiguredBase = Boolean(
    configuredBase && configuredBase !== window.location.origin
  );
  if (!isDifferentConfiguredBase && !staticOrigin) return;

  const nativeFetch = window.fetch.bind(window);

  const wrappedFetch: typeof window.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    let rawUrl = '';
    if (typeof input === 'string') {
      rawUrl = input;
    } else if (input instanceof URL) {
      rawUrl = input.toString();
    } else if (input instanceof Request) {
      rawUrl = input.url;
    }

    const isRelativeApi = rawUrl.startsWith('/api/');
    const sameOriginApiPrefix = `${window.location.origin}/api/`;
    const isSameOriginApi = rawUrl.startsWith(sameOriginApiPrefix);

    if (!isRelativeApi && !isSameOriginApi) {
      return nativeFetch(input, init);
    }

    const apiPath = isRelativeApi ? rawUrl : rawUrl.slice(window.location.origin.length);

    // 1. If an explicit external backend URL is configured, forward there directly.
    if (isDifferentConfiguredBase) {
      const target = `${configuredBase}${apiPath}`;
      return nativeFetch(target, init);
    }

    // 2. Otherwise (standalone static packaged build with no Express backend),
    //    try the embedded Electron local proxy first if present, else use live upstream APIs.
    const win = window as Window & { heavenDesktop?: unknown };
    if (
      win.heavenDesktop &&
      (apiPath.startsWith('/api/artwork') ||
        apiPath.startsWith('/api/audio-proxy') ||
        apiPath.startsWith('/api/import-playlist'))
    ) {
      return nativeFetch(apiPath, init);
    }

    const { handleStandaloneApiRequest } = await import('./standaloneApi');
    return handleStandaloneApiRequest(apiPath, init, nativeFetch);
  };

  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!desc || desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        configurable: true,
        enumerable: desc ? Boolean(desc.enumerable) : true,
      });
      bridgeInstalled = true;
    } else if (desc.writable) {
      window.fetch = wrappedFetch;
      bridgeInstalled = true;
    } else {
      console.warn('[apiBase] window.fetch is non-configurable and read-only; skipping fetch interception.');
    }
  } catch (err) {
    console.warn('[apiBase] Failed to override window.fetch; continuing with native fetch.', err);
  }
}
