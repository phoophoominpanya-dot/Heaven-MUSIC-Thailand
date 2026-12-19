/**
 * Platform-aware authentication & deep-link utilities for Web, Electron (Windows),
 * and Capacitor (Android APK) builds.
 */

export type AuthPlatform = 'web' | 'electron' | 'capacitor';

export interface LocalDiscordAccount {
  id: string;
  username: string;
  mode: 'oauth' | 'quick-id' | 'local';
  connectedAt: number;
}

const DISCORD_LOCAL_KEY = 'heaven_discord_account_v1';

interface AuthWindowGlobals {
  heavenDesktop?: {
    openExternal?: (url: string) => Promise<boolean> | boolean | void;
    onDeepLink?: (cb: (url: string) => void) => (() => void) | void;
  };
  electronAPI?: {
    openExternal?: (url: string) => Promise<boolean> | boolean | void;
    onDeepLink?: (cb: (url: string) => void) => (() => void) | void;
  };
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      Browser?: { open?: (opts: { url: string }) => Promise<void> };
      App?: {
        addListener?: (
          eventName: 'appUrlOpen',
          cb: (data: { url: string }) => void
        ) => Promise<{ remove: () => void }> | { remove: () => void };
      };
    };
  };
}

function getWin(): (Window & AuthWindowGlobals) | null {
  return typeof window !== 'undefined' ? (window as Window & AuthWindowGlobals) : null;
}

export function detectAuthPlatform(): AuthPlatform {
  const w = getWin();
  if (!w) return 'web';
  if (w.heavenDesktop || w.electronAPI) return 'electron';
  if (w.Capacitor?.isNativePlatform?.()) return 'capacitor';
  const proto = w.location?.protocol || '';
  if (proto === 'capacitor:' || proto === 'ionic:') return 'capacitor';
  if (proto === 'file:') return 'electron';
  return 'web';
}

export function isPackagedAuthRuntime(): boolean {
  const p = detectAuthPlatform();
  return p === 'electron' || p === 'capacitor';
}

export function isSafeExternalAuthUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Opens an OAuth authorization URL in the external system browser on Electron/Android
 * (avoiding blocked file:// or WebView popups). Never opens non-http(s) URLs.
 */
export async function openAuthInExternalBrowser(url: string): Promise<boolean> {
  if (!isSafeExternalAuthUrl(url)) return false;
  const w = getWin();
  if (!w) return false;

  const platform = detectAuthPlatform();
  if (platform === 'electron') {
    const bridge = w.heavenDesktop || w.electronAPI;
    if (bridge?.openExternal) {
      await bridge.openExternal(url);
      return true;
    }
  }

  if (platform === 'capacitor') {
    const browserPlugin = w.Capacitor?.Plugins?.Browser;
    if (browserPlugin?.open) {
      await browserPlugin.open({ url });
      return true;
    }
  }

  // Fallback for browsers / WebViews without native external browser plugin
  const opened = w.open(url, '_blank', 'noopener,noreferrer');
  return Boolean(opened);
}

export interface ParsedAuthDeepLink {
  kind: 'google' | 'discord' | 'unknown';
  status: 'ok' | 'error';
  user?: string;
  userId?: string;
  error?: string;
}

/**
 * Parses `heavenmusic://auth?...` or `heavenmusic://discord-callback?...` safely
 * without trusting raw tokens in persistent URLs.
 */
export function parseAuthDeepLink(rawUrl: string): ParsedAuthDeepLink | null {
  try {
    const trimmed = (rawUrl || '').trim();
    if (!/^heavenmusic:\/\//i.test(trimmed)) return null;
    const parsed = new URL(trimmed);
    const host = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase();
    const status = parsed.searchParams.get('error') ? 'error' : 'ok';
    const user = (parsed.searchParams.get('user') || '').trim().slice(0, 80) || undefined;
    const userId = (parsed.searchParams.get('id') || '').trim().slice(0, 40) || undefined;
    const error = (parsed.searchParams.get('error') || '').trim().slice(0, 180) || undefined;

    if (host.includes('discord')) {
      return { kind: 'discord', status, user, userId, error };
    }
    if (host.includes('auth')) {
      return { kind: 'google', status, user, userId, error };
    }
    return { kind: 'unknown', status, user, userId, error };
  } catch {
    return null;
  }
}

export function subscribeAuthDeepLinks(handler: (link: ParsedAuthDeepLink, rawUrl: string) => void): () => void {
  const w = getWin();
  if (!w) return () => {};

  const cleanups: Array<() => void> = [];

  // Electron IPC deep link channel
  const bridge = w.heavenDesktop || w.electronAPI;
  if (bridge?.onDeepLink) {
    const unsub = bridge.onDeepLink((rawUrl: string) => {
      const parsed = parseAuthDeepLink(rawUrl);
      if (parsed) handler(parsed, rawUrl);
    });
    if (typeof unsub === 'function') cleanups.push(unsub);
  }

  // Capacitor Android appUrlOpen deep link channel
  const appPlugin = w.Capacitor?.Plugins?.App;
  if (appPlugin?.addListener) {
    try {
      const handlePromise = appPlugin.addListener('appUrlOpen', (event) => {
        const parsed = parseAuthDeepLink(event?.url || '');
        if (parsed) handler(parsed, event.url);
      });
      if (handlePromise && typeof (handlePromise as Promise<{ remove: () => void }>).then === 'function') {
        (handlePromise as Promise<{ remove: () => void }>)
          .then((h) => cleanups.push(() => h?.remove?.()))
          .catch(() => {});
      } else if (handlePromise && typeof (handlePromise as { remove: () => void }).remove === 'function') {
        cleanups.push(() => (handlePromise as { remove: () => void }).remove());
      }
    } catch {
      // ignore
    }
  }

  // Custom DOM event fallback for testing / custom shells
  const onCustom = (ev: Event) => {
    const url = (ev as CustomEvent<{ url?: string }>).detail?.url || '';
    const parsed = parseAuthDeepLink(url);
    if (parsed) handler(parsed, url);
  };
  w.addEventListener('heaven:deep-link', onCustom);
  cleanups.push(() => w.removeEventListener('heaven:deep-link', onCustom));

  return () => {
    cleanups.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  };
}

export function loadLocalDiscordAccount(): LocalDiscordAccount | null {
  try {
    const raw = localStorage.getItem(DISCORD_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalDiscordAccount>;
    if (!parsed.id || !parsed.username) return null;
    return {
      id: String(parsed.id).trim().slice(0, 40),
      username: String(parsed.username).trim().slice(0, 60),
      mode: parsed.mode === 'oauth' || parsed.mode === 'quick-id' ? parsed.mode : 'local',
      connectedAt: Number(parsed.connectedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export function saveLocalDiscordAccount(account: LocalDiscordAccount | null): void {
  try {
    if (!account) localStorage.removeItem(DISCORD_LOCAL_KEY);
    else localStorage.setItem(DISCORD_LOCAL_KEY, JSON.stringify(account));
  } catch {
    // ignore storage failures
  }
}
