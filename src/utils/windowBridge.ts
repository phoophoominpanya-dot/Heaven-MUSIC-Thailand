export type DesktopRuntime = 'electron' | 'webview2' | 'browser';

export interface DiscordRpcActivityPayload {
  title: string;
  artist?: string;
  album?: string;
  isPlaying: boolean;
  startTimestamp?: number;
}

export interface DiscordRpcStatus {
  supported: boolean;
  enabled: boolean;
  connected: boolean;
}

interface HeavenDesktopApi {
  minimize?: () => Promise<void> | void;
  toggleMaximize?: () => Promise<boolean | void> | boolean | void;
  close?: () => Promise<void> | void;
  isMaximized?: () => Promise<boolean> | boolean;
  onMaximizedChange?: (cb: (maximized: boolean) => void) => (() => void) | void;
  openExternal?: (url: string) => Promise<boolean> | boolean | void;
  onDeepLink?: (cb: (url: string) => void) => (() => void) | void;
  discordRpcGetStatus?: () => Promise<DiscordRpcStatus>;
  discordRpcSetEnabled?: (enabled: boolean) => Promise<DiscordRpcStatus>;
  discordRpcUpdateActivity?: (activity: DiscordRpcActivityPayload) => Promise<{ connected?: boolean }>;
  discordRpcClearActivity?: () => Promise<{ connected?: boolean }>;
}

interface DesktopWindowGlobals {
  heavenDesktop?: HeavenDesktopApi;
  electronAPI?: HeavenDesktopApi;
  chrome?: {
    webview?: {
      postMessage?: (msg: unknown) => void;
    };
  };
}

function getWin(): (Window & DesktopWindowGlobals) | null {
  return typeof window !== 'undefined' ? (window as Window & DesktopWindowGlobals) : null;
}

export function detectDesktopRuntime(): DesktopRuntime {
  const w = getWin();
  if (!w) return 'browser';
  if (w.heavenDesktop || w.electronAPI) return 'electron';
  if (w.chrome?.webview?.postMessage) return 'webview2';
  return 'browser';
}

/**
 * Strictly determines whether the current device is a true Desktop/Laptop computer
 * environment that should render desktop window controls (Minimize / Maximize / Close).
 * Explicitly excludes iPads (including iPadOS Safari reporting Macintosh + touch),
 * Android/Windows tablets, phones, and touch-primary devices regardless of screen width.
 */
export function isDesktopWindowEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const ua = navigator.userAgent || '';
  const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  // Exclude explicit mobile/tablet OS & iPadOS desktop-mode UA (Macintosh + touch points)
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Tablet|PlayBook|Silk|Kindle/i.test(ua)) {
    return false;
  }
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) {
    return false;
  }

  // Check pointer capabilities: coarse pointers belong to phones/tablets/iPads
  const hasCoarsePrimary = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
  const canHover = window.matchMedia?.('(hover: hover)').matches ?? false;
  const anyCoarse = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;

  if (hasCoarsePrimary) return false;
  // Touch-enabled device without fine hover (e.g. tablets)
  if (maxTouchPoints > 0 && (!hasFinePointer || !canHover || anyCoarse)) {
    return false;
  }

  const runtime = detectDesktopRuntime();
  if (runtime !== 'browser') {
    return true;
  }

  // Desktop PWA window-controls-overlay or regular desktop browser (>= 768px + fine hover + desktop OS)
  const isWideViewport = window.innerWidth >= 768;
  const isDesktopOs = /Windows|Macintosh|Linux|CrOS|X11/i.test(ua);
  const isWindowOverlayPwa =
    window.matchMedia?.('(display-mode: window-controls-overlay)').matches ?? false;

  if (isWindowOverlayPwa && isDesktopOs && hasFinePointer) {
    return true;
  }

  return isDesktopOs && isWideViewport && hasFinePointer && canHover && maxTouchPoints === 0;
}

export function subscribeDesktopWindowEnvironment(onChange: (isDesktop: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const update = () => onChange(isDesktopWindowEnvironment());
  update();

  const queries = [
    '(pointer: fine)',
    '(pointer: coarse)',
    '(hover: hover)',
    '(display-mode: window-controls-overlay)',
  ];
  const mqls = queries
    .map((q) => (window.matchMedia ? window.matchMedia(q) : null))
    .filter((m): m is MediaQueryList => Boolean(m));

  mqls.forEach((m) => m.addEventListener?.('change', update));
  window.addEventListener('resize', update);

  return () => {
    mqls.forEach((m) => m.removeEventListener?.('change', update));
    window.removeEventListener('resize', update);
  };
}

export async function minimizeWindow(): Promise<void> {
  const w = getWin();
  if (!w) return;

  try {
    const electron = w.heavenDesktop || w.electronAPI;
    if (electron?.minimize) {
      await electron.minimize();
      return;
    }

    if (w.chrome?.webview?.postMessage) {
      w.chrome.webview.postMessage({ type: 'window:minimize' });
      return;
    }

    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch {
    // Safe fallback in browser context
  }
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  const w = getWin();
  if (!w) return false;

  try {
    const electron = w.heavenDesktop || w.electronAPI;
    if (electron?.toggleMaximize) {
      const res = await electron.toggleMaximize();
      if (typeof res === 'boolean') return res;
      if (electron.isMaximized) return Boolean(await electron.isMaximized());
      return false;
    }

    if (w.chrome?.webview?.postMessage) {
      w.chrome.webview.postMessage({ type: 'window:toggle-maximize' });
      return false;
    }

    // Standard browser / PWA fullscreen fallback
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      return true;
    } else {
      await document.exitFullscreen?.();
      return false;
    }
  } catch {
    return Boolean(document.fullscreenElement);
  }
}

export async function closeWindow(): Promise<void> {
  const w = getWin();
  if (!w) return;

  try {
    const electron = w.heavenDesktop || w.electronAPI;
    if (electron?.close) {
      await electron.close();
      return;
    }

    if (w.chrome?.webview?.postMessage) {
      w.chrome.webview.postMessage({ type: 'window:close' });
      return;
    }

    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
    w.close();
  } catch {
    // Safe fallback in regular browser tabs where scripts cannot close tab
  }
}

export function subscribeWindowState(onMaximizedChange: (maximized: boolean) => void): () => void {
  const w = getWin();
  if (!w) return () => {};

  const cleanups: Array<() => void> = [];

  try {
    const electron = w.heavenDesktop || w.electronAPI;
    if (electron?.isMaximized) {
      Promise.resolve(electron.isMaximized())
        .then((val) => onMaximizedChange(Boolean(val)))
        .catch(() => {});
    }
    if (electron?.onMaximizedChange) {
      const unsub = electron.onMaximizedChange(onMaximizedChange);
      if (typeof unsub === 'function') cleanups.push(unsub);
    }
  } catch {
    // ignore
  }

  const onFullscreenChange = () => {
    onMaximizedChange(Boolean(document.fullscreenElement));
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  cleanups.push(() => document.removeEventListener('fullscreenchange', onFullscreenChange));

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

export async function getDiscordRpcStatus(): Promise<DiscordRpcStatus> {
  const w = getWin();
  const electron = w?.heavenDesktop || w?.electronAPI;
  if (!electron?.discordRpcGetStatus) {
    return { supported: false, enabled: false, connected: false };
  }
  try {
    return await electron.discordRpcGetStatus();
  } catch {
    return { supported: true, enabled: false, connected: false };
  }
}

export async function setDiscordRpcEnabled(enabled: boolean): Promise<DiscordRpcStatus> {
  const w = getWin();
  const electron = w?.heavenDesktop || w?.electronAPI;
  if (!electron?.discordRpcSetEnabled) {
    return { supported: false, enabled: false, connected: false };
  }
  try {
    return await electron.discordRpcSetEnabled(enabled);
  } catch {
    return { supported: true, enabled, connected: false };
  }
}

export async function updateDiscordRpcActivity(
  activity: DiscordRpcActivityPayload
): Promise<void> {
  const w = getWin();
  const electron = w?.heavenDesktop || w?.electronAPI;
  if (!electron?.discordRpcUpdateActivity) return;
  try {
    await electron.discordRpcUpdateActivity(activity);
  } catch {
    // ignore RPC errors silently
  }
}

export async function clearDiscordRpcActivity(): Promise<void> {
  const w = getWin();
  const electron = w?.heavenDesktop || w?.electronAPI;
  if (!electron?.discordRpcClearActivity) return;
  try {
    await electron.discordRpcClearActivity();
  } catch {
    // ignore RPC errors silently
  }
}
