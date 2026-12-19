import type {
  HealthCheckItem,
  HelpCenterIssue,
  PrePlayHealthReport,
  TrackItem,
} from '../types/music';
import { buildAudioProxyUrl, OFFLINE_CACHE_NAME } from '../hooks/useLibrary';
import {
  cleanAudioSearchTitle,
  scoreOfficialChannelPriority,
  shouldHardRejectCandidate,
  STREAM_FETCH_TIMEOUT_MS,
  STREAM_ROUND_FALLBACK_MS,
} from './audioFilter';

export interface CloudHealthContext {
  isConfigured: boolean;
  isSignedIn: boolean;
  isSyncing: boolean;
  cloudError: string | null;
}

export interface PrePlayCheckInput {
  track: TrackItem;
  deckAReady: boolean;
  deckBReady: boolean;
  cloud: CloudHealthContext;
  forceDeepLyricsCheck?: boolean;
  skipStreamAndLyricsProbe?: boolean;
}

let cachedServerHealth: { ok: boolean; latencyMs: number; detail: string; ts: number } | null = null;
const cachedLyricsProbe = new Map<string, { ok: boolean; latencyMs: number; detail: string; ts: number }>();

function stripNoiseQuery(text: string): string {
  return cleanAudioSearchTitle(text);
}

export function describeDeviceEnvironment(): string {
  if (typeof navigator === 'undefined') return 'Unknown device';
  const ua = navigator.userAgent || '';
  let os = 'Desktop/Web';
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) os = 'iPadOS';
  else if (/iPhone|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  const vp = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';
  return `${os} · ${browser}${vp ? ` (${vp})` : ''}`;
}

export async function runPrePlayHealthCheck(input: PrePlayCheckInput): Promise<PrePlayHealthReport> {
  const checks: HealthCheckItem[] = [];
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;

  // 1. UI & Dual-Deck Player State
  const playerOk = Boolean(input.deckAReady && input.deckBReady && input.track?.id && input.track?.title);
  checks.push({
    key: 'ui_player',
    label: 'UI & Dual-Deck Player',
    status: playerOk ? 'ok' : 'failed',
    detail: playerOk
      ? 'Deck A/B initialized and track metadata valid'
      : 'Audio deck element or track payload is incomplete',
  });

  // 2. Google Cloud / Firebase Sync State (quota-safe cached check, no per-play Firestore read)
  if (!online) {
    checks.push({
      key: 'google_cloud',
      label: 'Google Cloud & Sync',
      status: 'degraded',
      detail: 'Device is offline; cloud sync paused cleanly',
    });
  } else if (input.cloud.cloudError) {
    checks.push({
      key: 'google_cloud',
      label: 'Google Cloud & Sync',
      status: 'degraded',
      detail: input.cloud.cloudError,
    });
  } else if (!input.cloud.isConfigured) {
    checks.push({
      key: 'google_cloud',
      label: 'Google Cloud & Sync',
      status: 'ok',
      detail: 'Local mode ready (Cloud sync optional)',
    });
  } else {
    checks.push({
      key: 'google_cloud',
      label: 'Google Cloud & Sync',
      status: 'ok',
      detail: input.cloud.isSignedIn
        ? input.cloud.isSyncing
          ? 'Google Cloud Sync active'
          : 'Google Cloud connected'
        : 'Firebase configured (Guest session)',
    });
  }

  // 3. Server & Lyrics API Readiness (TTL-cached so track skipping stays fast)
  let serverOk = true;
  const now = Date.now();
  if (!online) {
    checks.push({
      key: 'lyrics_api',
      label: 'Lyrics & Backend API',
      status: 'degraded',
      detail: 'Offline mode; live lyrics API unreachable',
    });
    serverOk = false;
  } else {
    if (!cachedServerHealth || now - cachedServerHealth.ts > 15000) {
      const t0 = performance.now();
      try {
        const res = await fetch('/api/health', { signal: AbortSignal.timeout(3200) });
        const latencyMs = Math.round(performance.now() - t0);
        if (res.ok) {
          const json = (await res.json()) as { ok?: boolean; services?: { lyricsProviders?: number } };
          cachedServerHealth = {
            ok: Boolean(json?.ok),
            latencyMs,
            detail: `API healthy (${json?.services?.lyricsProviders ?? 5} lyrics providers, ${latencyMs}ms)`,
            ts: Date.now(),
          };
        } else {
          cachedServerHealth = {
            ok: false,
            latencyMs,
            detail: `Backend health HTTP ${res.status}`,
            ts: Date.now(),
          };
        }
      } catch (err) {
        cachedServerHealth = {
          ok: false,
          latencyMs: Math.round(performance.now() - t0),
          detail: err instanceof Error ? err.message : 'Backend /api/health unreachable',
          ts: Date.now(),
        };
      }
    }

    let lyricsCheck = cachedServerHealth;
    const lyricsKey = `${input.track.title}::${input.track.artist}`;
    if (!input.skipStreamAndLyricsProbe && (input.forceDeepLyricsCheck || !cachedLyricsProbe.has(lyricsKey))) {
      const t1 = performance.now();
      try {
        const lRes = await fetch(
          `/api/lyrics?title=${encodeURIComponent(input.track.title)}&artist=${encodeURIComponent(
            input.track.artist
          )}&duration=${Math.round(input.track.duration || 0)}`,
          { signal: AbortSignal.timeout(4500) }
        );
        const lLatency = Math.round(performance.now() - t1);
        const entry = {
          ok: lRes.ok,
          latencyMs: lLatency,
          detail: lRes.ok
            ? `Lyrics API responded in ${lLatency}ms`
            : `Lyrics endpoint returned HTTP ${lRes.status}`,
          ts: Date.now(),
        };
        cachedLyricsProbe.set(lyricsKey, entry);
        if (cachedLyricsProbe.size > 40) {
          const oldest = cachedLyricsProbe.keys().next().value;
          if (oldest) cachedLyricsProbe.delete(oldest);
        }
        lyricsCheck = entry;
      } catch {
        // Keep cachedServerHealth detail if lyrics request aborted/timed out
      }
    } else {
      lyricsCheck = cachedLyricsProbe.get(lyricsKey) || cachedServerHealth;
    }

    serverOk = Boolean(cachedServerHealth.ok);
    checks.push({
      key: 'lyrics_api',
      label: 'Lyrics & Backend API',
      status: cachedServerHealth.ok ? (lyricsCheck.ok ? 'ok' : 'degraded') : 'failed',
      detail: lyricsCheck.detail,
      latencyMs: lyricsCheck.latencyMs,
    });
  }

  // 4. Audio Stream / Offline Cache Readiness
  const proxyUrl = buildAudioProxyUrl(input.track);
  let offlineAvailable = false;
  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const cached = await cache.match(proxyUrl);
      offlineAvailable = Boolean(cached);
    } catch {
      offlineAvailable = false;
    }
  }

  if (offlineAvailable) {
    checks.push({
      key: 'audio_stream',
      label: 'Audio Source & Stream',
      status: 'ok',
      detail: 'Playing from verified offline cache',
    });
  } else if (!online) {
    checks.push({
      key: 'audio_stream',
      label: 'Audio Source & Stream',
      status: 'failed',
      detail: 'No internet connection and track is not saved offline',
    });
  } else if (input.skipStreamAndLyricsProbe) {
    checks.push({
      key: 'audio_stream',
      label: 'Audio Source & Stream',
      status: 'ok',
      detail: 'Direct playback active (zero-probe fast start)',
    });
  } else {
    const t2 = performance.now();
    try {
      const sRes = await fetch(
        `/api/stream?id=${encodeURIComponent(input.track.id)}&q=${encodeURIComponent(input.track.fallbackQuery)}`,
        { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
      );
      const latencyMs = Math.round(performance.now() - t2);
      if (sRes.ok) {
        const sJson = (await sRes.json()) as { resolvedFrom?: string; mimeType?: string; embedOnly?: boolean };
        checks.push({
          key: 'audio_stream',
          label: 'Audio Source & Stream',
          status: 'ok',
          detail: sJson.embedOnly
            ? `Stream ready (YouTube Embed, ${latencyMs}ms)`
            : `Stream ready (${sJson.resolvedFrom || input.track.source}, ${latencyMs}ms)`,
          latencyMs,
        });
      } else {
        checks.push({
          key: 'audio_stream',
          label: 'Audio Source & Stream',
          status: 'failed',
          detail: `Stream resolver HTTP ${sRes.status}`,
          latencyMs,
        });
      }
    } catch (err) {
      checks.push({
        key: 'audio_stream',
        label: 'Audio Source & Stream',
        status: 'failed',
        detail: err instanceof Error ? err.message : 'Stream probe timed out',
        latencyMs: Math.round(performance.now() - t2),
      });
    }
  }

  const audioCheck = checks.find((c) => c.key === 'audio_stream');
  const allOk = playerOk && serverOk && audioCheck?.status === 'ok';

  return {
    ok: allOk,
    recovered: false,
    checks,
    checkedAt: Date.now(),
  };
}

export async function attemptTrackAutoRecovery(
  failedTrack: TrackItem,
  fallbackPool: TrackItem[] = []
): Promise<{
  recoveredTrack: TrackItem;
  srcUrl: string;
  embedVideoId?: string;
  fallbackVideoIds?: string[];
  note: string;
} | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  const cleanTitle = stripNoiseQuery(failedTrack.title);
  const primaryArtist = (failedTrack.artist || '').split(/,|feat\.|ft\.|&/i)[0].trim();
  const cleanQuery = `${cleanTitle} ${primaryArtist}`.trim() || failedTrack.fallbackQuery;

  // Step 1: Round 1 (`${cleanTitle} ${artist}`) with 5s timeout + Round 2 (`${cleanTitle}` alone if failed or >4s)
  const retryAttempts = [
    {
      label: cleanQuery,
      id: `resolve:${encodeURIComponent(primaryArtist)}|${encodeURIComponent(cleanTitle)}|${Math.round(
        failedTrack.duration || 0
      )}`,
    },
  ];
  if (cleanTitle && cleanTitle.toLowerCase() !== cleanQuery.toLowerCase()) {
    retryAttempts.push({
      label: cleanTitle,
      id: `resolve:${encodeURIComponent(primaryArtist)}|${encodeURIComponent(cleanTitle)}|${Math.round(
        failedTrack.duration || 0
      )}`,
    });
  }

  for (let i = 0; i < retryAttempts.length; i++) {
    const attempt = retryAttempts[i];
    const t0 = Date.now();
    try {
      const retryRes = await fetch(
        `/api/stream?id=${encodeURIComponent(attempt.id)}&q=${encodeURIComponent(attempt.label)}`,
        { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
      );
      if (retryRes.ok) {
        const retryJson = (await retryRes.json()) as {
          embedOnly?: boolean;
          videoId?: string;
          fallbackVideoIds?: string[];
        };
        const recoveredTrack: TrackItem = {
          ...failedTrack,
          id: attempt.id !== failedTrack.id ? attempt.id : failedTrack.id,
          source: 'resolve',
          fallbackQuery: attempt.label,
          videoId: retryJson.videoId || failedTrack.videoId,
        };
        if (retryJson.embedOnly && retryJson.videoId) {
          return {
            recoveredTrack,
            srcUrl: '',
            embedVideoId: retryJson.videoId,
            fallbackVideoIds: retryJson.fallbackVideoIds || [],
            note: `Switched to embed player for "${cleanTitle}"`,
          };
        }
        return {
          recoveredTrack,
          srcUrl: buildAudioProxyUrl(recoveredTrack),
          note: `Re-routed audio source cleanly for "${cleanTitle}"`,
        };
      }
    } catch {
      // continue to Round 2 if timed out or failed
    }
    if (i === 0 && Date.now() - t0 > STREAM_ROUND_FALLBACK_MS) {
      // proceed immediately to Round 2
    }
  }

  // Step 2: Search alternate original candidates matching artist + title (strictly reject covers/remixes)
  const searchQueries = cleanTitle && cleanTitle.toLowerCase() !== cleanQuery.toLowerCase()
    ? [cleanQuery, cleanTitle]
    : [cleanQuery];

  for (const sq of searchQueries) {
    try {
      const searchRes = await fetch(`/api/search?q=${encodeURIComponent(sq)}&type=tracks`, {
        signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS),
      });
      if (!searchRes.ok) continue;
      const data = (await searchRes.json()) as { tracks?: TrackItem[] };
      const pool = Array.isArray(data.tracks) ? data.tracks : [];
      const normT = cleanTitle.toLowerCase();
      const normA = primaryArtist.toLowerCase();

      const ranked = pool
        .filter((c) => c && c.id && c.id !== failedTrack.id)
        .filter((c) => !shouldHardRejectCandidate(c.title, failedTrack.title, c.artist))
        .sort((a, b) => {
          const score = (item: TrackItem) => {
            let s = item.source === 'saavn' ? 20 : item.source === 'piped' ? 25 : 10;
            s += scoreOfficialChannelPriority(item.artist, primaryArtist);
            const it = item.title.toLowerCase();
            const ia = item.artist.toLowerCase();
            if (normT && (it.includes(normT) || normT.includes(it))) s += 40;
            if (normA && ia.includes(normA)) s += 40;
            if (failedTrack.duration > 0 && item.duration > 0) {
              if (Math.abs(failedTrack.duration - item.duration) <= 10) s += 20;
            }
            return s;
          };
          return score(b) - score(a);
        });

      for (const candidate of ranked.slice(0, 3)) {
        try {
          const testRes = await fetch(
            `/api/stream?id=${encodeURIComponent(candidate.id)}&q=${encodeURIComponent(candidate.fallbackQuery)}`,
            { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
          );
          if (testRes.ok) {
            const testJson = (await testRes.json()) as {
              embedOnly?: boolean;
              videoId?: string;
              fallbackVideoIds?: string[];
            };
            const mergedTrack: TrackItem = {
              ...candidate,
              artwork: failedTrack.artwork || candidate.artwork,
              videoId: testJson.videoId || candidate.videoId,
            };
            if (testJson.embedOnly && testJson.videoId) {
              return {
                recoveredTrack: mergedTrack,
                srcUrl: '',
                embedVideoId: testJson.videoId,
                fallbackVideoIds: testJson.fallbackVideoIds || [],
                note: `Switched to embed backup (${candidate.source})`,
              };
            }
            return {
              recoveredTrack: mergedTrack,
              srcUrl: buildAudioProxyUrl(candidate),
              note: `Switched to verified backup source (${candidate.source})`,
            };
          }
        } catch {
          // try next candidate
        }
      }
    } catch {
      // try next search query
    }
  }

  // Step 3: Check fallbackPool for matching artist/title track (strictly reject covers/remixes)
  const matchInPool = fallbackPool.find(
    (c) =>
      c.id !== failedTrack.id &&
      !shouldHardRejectCandidate(c.title, failedTrack.title, c.artist) &&
      c.title.toLowerCase().includes(cleanTitle.toLowerCase()) &&
      c.artist.toLowerCase().includes(primaryArtist.toLowerCase())
  );
  if (matchInPool) {
    try {
      const testRes = await fetch(
        `/api/stream?id=${encodeURIComponent(matchInPool.id)}&q=${encodeURIComponent(matchInPool.fallbackQuery)}`,
        { signal: AbortSignal.timeout(STREAM_FETCH_TIMEOUT_MS) }
      );
      if (testRes.ok) {
        const matchJson = (await testRes.json()) as {
          embedOnly?: boolean;
          videoId?: string;
          fallbackVideoIds?: string[];
        };
        if (matchJson.embedOnly && matchJson.videoId) {
          return {
            recoveredTrack: matchInPool,
            srcUrl: '',
            embedVideoId: matchJson.videoId,
            fallbackVideoIds: matchJson.fallbackVideoIds || [],
            note: `Recovered from catalog embed (${matchInPool.source})`,
          };
        }
        return {
          recoveredTrack: matchInPool,
          srcUrl: buildAudioProxyUrl(matchInPool),
          note: `Recovered from catalog backup (${matchInPool.source})`,
        };
      }
    } catch {
      // unrecoverable
    }
  }

  return null;
}

export function buildHelpCenterIssue(params: {
  track: TrackItem;
  pageContext: string;
  errorMessage: string;
  checks: HealthCheckItem[];
}): HelpCenterIssue {
  return {
    id: `issue_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    track: params.track,
    pageContext: params.pageContext,
    errorMessage: params.errorMessage,
    checks: params.checks,
    deviceInfo: describeDeviceEnvironment(),
    timestamp: new Date().toISOString(),
  };
}
