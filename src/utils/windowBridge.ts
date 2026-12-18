export type DesktopRuntime = 'electron' | 'tauri' | 'pywebview' | 'webview2' | 'browser';

interface HeavenDesktopApi {
  minimize?: () => Promise<void> | void;
  toggleMaximize?: () => Promise<boolean | void> | boolean | void;
  close?: () => Promise<void> | void;
  isMaximized?: () => Promise<boolean> | boolean;
  onMaximizedChange?: (cb: (maximized: boolean) => void) => (() => void) | void;
}

interface TauriWindowHandle {
  minimize?: () => Promise<void>;
  toggleMaximize?: () => Promise<void>;
  close?: () => Promise<void>;
  isMaximized?: () => Promise<boolean>;
}

interface PyWebViewApi {
  minimize?: () => Promise<void> | void;
  toggle_maximize?: () => Promise<boolean | void> | boolean | void;
  close?: () => Promise<void> | void;
  is_maximized?: () => Promise<boolean> | boolean;
}

interface DesktopWindowGlobals {
  heavenDesktop?: HeavenDesktopApi;
  electronAPI?: HeavenDesktopApi;
  __TAURI__?: {
    window?: {
      getCurrentWindow?: () => TauriWindowHandle;
      appWindow?: TauriWindowHandle;
    };
  };
  __TAURI_INTERNALS__?: unknown;
  pywebview?: {
    api?: PyWebViewApi;
  };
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
  if (w.__TAURI__ || w.__TAURI_INTERNALS__) return 'tauri';
  if (w.pywebview?.api) return 'pywebview';
  if (w.chrome?.webview?.postMessage) return 'webview2';
  return 'browser';
}

export function hasPyWebViewBridge(): boolean {
  return Boolean(getWin()?.pywebview?.api);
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
  window.addEventListener('pywebviewready', update);

  return () => {
    mqls.forEach((m) => m.removeEventListener?.('change', update));
    window.removeEventListener('resize', update);
    window.removeEventListener('pywebviewready', update);
  };
}

function getTauriWindow(): TauriWindowHandle | null {
  const w = getWin();
  return w?.__TAURI__?.window?.getCurrentWindow?.() || w?.__TAURI__?.window?.appWindow || null;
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

    const tauriWin = getTauriWindow();
    if (tauriWin?.minimize) {
      await tauriWin.minimize();
      return;
    }

    if (w.pywebview?.api?.minimize) {
      await w.pywebview.api.minimize();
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

    const tauriWin = getTauriWindow();
    if (tauriWin?.toggleMaximize) {
      await tauriWin.toggleMaximize();
      if (tauriWin.isMaximized) return Boolean(await tauriWin.isMaximized());
      return false;
    }

    if (w.pywebview?.api?.toggle_maximize) {
      const res = await w.pywebview.api.toggle_maximize();
      if (typeof res === 'boolean') return res;
      if (w.pywebview.api.is_maximized) return Boolean(await w.pywebview.api.is_maximized());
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

    const tauriWin = getTauriWindow();
    if (tauriWin?.close) {
      await tauriWin.close();
      return;
    }

    if (w.pywebview?.api?.close) {
      await w.pywebview.api.close();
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

  const syncPyWebViewMaximized = () => {
    try {
      const api = getWin()?.pywebview?.api;
      if (api?.is_maximized) {
        Promise.resolve(api.is_maximized())
          .then((val) => onMaximizedChange(Boolean(val)))
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  };
  syncPyWebViewMaximized();
  window.addEventListener('pywebviewready', syncPyWebViewMaximized);
  cleanups.push(() => window.removeEventListener('pywebviewready', syncPyWebViewMaximized));

  const onFullscreenChange = () => {
    onMaximizedChange(Boolean(document.fullscreenElement));
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  cleanups.push(() => document.removeEventListener('fullscreenchange', onFullscreenChange));

  return () => {
    cleanups.forEach((fn) => fn());
  };
}
