import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APP_BUILD,
  APP_VERSION,
  isRemoteVersionNewer,
  normalizeGithubVersionUrl,
  type VersionManifest,
} from '../utils/appVersion';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'updating'
  | 'error';

export interface AppUpdaterState {
  currentVersion: string;
  currentBuild: number;
  status: AppUpdateStatus;
  updateAvailable: boolean;
  remoteVersion: string | null;
  remoteBuild: number | null;
  releaseNotes: string | null;
  lastCheckedAt: number | null;
  bannerDismissed: boolean;
  swWaiting: boolean;
  justUpdatedVersion: string | null;
  githubRepoUrl: string;
  setGithubRepoUrl: (url: string) => void;
  clearJustUpdated: () => void;
  checkForUpdates: (manual?: boolean) => Promise<boolean>;
  applyUpdate: () => Promise<void>;
  dismissBanner: () => void;
}

const OFFLINE_AUDIO_CACHE_KEEP = 'cadence-offline-audio-v1';
const GITHUB_REPO_STORAGE_KEY = 'heaven_github_repo_v1';
const JUST_UPDATED_STORAGE_KEY = 'heaven_just_updated_v1';

function readInitialGithubRepo(): string {
  try {
    const saved = localStorage.getItem(GITHUB_REPO_STORAGE_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GITHUB_VERSION_URL;
  return typeof envUrl === 'string' ? envUrl : '';
}

function consumeJustUpdatedVersion(): string | null {
  try {
    const val = sessionStorage.getItem(JUST_UPDATED_STORAGE_KEY);
    if (val) {
      sessionStorage.removeItem(JUST_UPDATED_STORAGE_KEY);
      return val;
    }
  } catch {
    // ignore
  }
  return null;
}

export function useAppUpdater(): AppUpdaterState {
  const [status, setStatus] = useState<AppUpdateStatus>('idle');
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [remoteBuild, setRemoteBuild] = useState<number | null>(null);
  const [releaseNotes, setReleaseNotes] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [swWaiting, setSwWaiting] = useState(false);
  const [justUpdatedVersion, setJustUpdatedVersion] = useState<string | null>(() =>
    consumeJustUpdatedVersion()
  );
  const [githubRepoUrl, setGithubRepoUrlState] = useState<string>(() => readInitialGithubRepo());

  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);
  const remoteVersionRef = useRef<string | null>(null);
  remoteVersionRef.current = remoteVersion;

  const setGithubRepoUrl = useCallback((url: string) => {
    const clean = url.trim();
    setGithubRepoUrlState(clean);
    try {
      if (clean) localStorage.setItem(GITHUB_REPO_STORAGE_KEY, clean);
      else localStorage.removeItem(GITHUB_REPO_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const clearJustUpdated = useCallback(() => {
    setJustUpdatedVersion(null);
  }, []);

  const inspectServiceWorker = useCallback(async (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg) return false;

      if (reg.waiting) {
        waitingWorkerRef.current = reg.waiting;
        setSwWaiting(true);
        return true;
      }

      await reg.update().catch(() => {});
      if (reg.waiting) {
        waitingWorkerRef.current = reg.waiting;
        setSwWaiting(true);
        return true;
      }

      if (reg.installing) {
        const installing = reg.installing;
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 2500);
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' || installing.state === 'redundant') {
              window.clearTimeout(timer);
              resolve();
            }
          });
        });
        if (reg.waiting) {
          waitingWorkerRef.current = reg.waiting;
          setSwWaiting(true);
          return true;
        }
      }
    } catch {
      // ignore SW inspection error
    }
    return false;
  }, []);

  const fetchVersionManifest = useCallback(async (url: string): Promise<VersionManifest | null> => {
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}_=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return (await res.json()) as VersionManifest;
    } catch {
      return null;
    }
  }, []);

  const checkForUpdates = useCallback(
    async (manual = false): Promise<boolean> => {
      setStatus('checking');
      let hasSwUpdate = false;
      let hasVersionUpdate = false;

      try {
        const ghRawUrl = normalizeGithubVersionUrl(githubRepoUrl);
        const [swFound, localManifest, githubManifest] = await Promise.all([
          inspectServiceWorker(),
          fetchVersionManifest(`${import.meta.env.BASE_URL}version.json`),
          ghRawUrl ? fetchVersionManifest(ghRawUrl) : Promise.resolve(null),
        ]);

        hasSwUpdate = swFound;

        const candidates = [githubManifest, localManifest].filter(
          (m): m is VersionManifest => Boolean(m && (m.version || typeof m.build === 'number'))
        );

        let newestManifest: VersionManifest | null = null;
        for (const m of candidates) {
          if (!newestManifest) {
            newestManifest = m;
          } else if (
            isRemoteVersionNewer(m, newestManifest.version || APP_VERSION, newestManifest.build ?? 0)
          ) {
            newestManifest = m;
          }
        }

        if (newestManifest) {
          if (newestManifest.version) setRemoteVersion(newestManifest.version);
          if (typeof newestManifest.build === 'number') setRemoteBuild(newestManifest.build);
          if (newestManifest.notes) setReleaseNotes(newestManifest.notes);
          hasVersionUpdate = isRemoteVersionNewer(newestManifest, APP_VERSION, APP_BUILD);
        }

        const available = hasSwUpdate || hasVersionUpdate;
        setLastCheckedAt(Date.now());
        if (available) {
          setStatus('update-available');
          if (manual) setBannerDismissed(false);
          return true;
        }
        setStatus(candidates.length > 0 ? 'up-to-date' : manual ? 'error' : 'idle');
        return false;
      } catch {
        setLastCheckedAt(Date.now());
        if (hasSwUpdate) {
          setStatus('update-available');
          return true;
        }
        setStatus(manual ? 'error' : 'idle');
        return false;
      }
    },
    [fetchVersionManifest, githubRepoUrl, inspectServiceWorker]
  );

  const applyUpdate = useCallback(async () => {
    if (reloadingRef.current) return;
    setStatus('updating');

    try {
      try {
        sessionStorage.setItem(
          JUST_UPDATED_STORAGE_KEY,
          remoteVersionRef.current || APP_VERSION
        );
      } catch {
        // ignore
      }

      // Force-refresh latest version manifest
      await fetch(`${import.meta.env.BASE_URL}version.json?_=${Date.now()}`, { cache: 'no-store' }).catch(() => {});

      // Clear stale runtime caches while preserving offline saved audio tracks
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k !== OFFLINE_AUDIO_CACHE_KEEP)
            .map((k) => caches.delete(k).catch(() => false))
        );
      }

      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        const waiting = waitingWorkerRef.current || reg?.waiting;
        if (waiting) {
          reloadingRef.current = true;
          let handled = false;
          const onControllerChange = () => {
            if (handled) return;
            handled = true;
            window.location.reload();
          };
          navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, {
            once: true,
          });
          waiting.postMessage({ type: 'SKIP_WAITING' });
          window.setTimeout(() => {
            if (!handled) {
              handled = true;
              window.location.reload();
            }
          }, 1200);
          return;
        }
      }
    } catch {
      // ignore cleanup failures
    }

    reloadingRef.current = true;
    window.location.reload();
  }, []);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
  }, []);

  // Silent initial check + listen for SW updates and VitePWA need-refresh events
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkForUpdates(false);
    }, 1500);

    const onSwNeedRefresh = () => {
      setSwWaiting(true);
      setStatus('update-available');
      setBannerDismissed(false);
      void inspectServiceWorker();
    };
    window.addEventListener('heaven:sw-need-refresh', onSwNeedRefresh);

    let cleanupSwListener: (() => void) | undefined;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting) {
            waitingWorkerRef.current = reg.waiting;
            setSwWaiting(true);
            setStatus('update-available');
          }
          const onUpdateFound = () => {
            const worker = reg.installing;
            if (!worker) return;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                waitingWorkerRef.current = reg.waiting || worker;
                setSwWaiting(true);
                setStatus('update-available');
              }
            });
          };
          reg.addEventListener('updatefound', onUpdateFound);
          cleanupSwListener = () => reg.removeEventListener('updatefound', onUpdateFound);
        })
        .catch(() => {});
    }

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('heaven:sw-need-refresh', onSwNeedRefresh);
      cleanupSwListener?.();
    };
  }, [checkForUpdates, inspectServiceWorker]);

  return {
    currentVersion: APP_VERSION,
    currentBuild: APP_BUILD,
    status,
    updateAvailable: status === 'update-available' || swWaiting,
    remoteVersion,
    remoteBuild,
    releaseNotes,
    lastCheckedAt,
    bannerDismissed,
    swWaiting,
    justUpdatedVersion,
    githubRepoUrl,
    setGithubRepoUrl,
    clearJustUpdated,
    checkForUpdates,
    applyUpdate,
    dismissBanner,
  };
}
