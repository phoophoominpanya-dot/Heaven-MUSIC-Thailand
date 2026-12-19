import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  EyeOff,
  Languages,
  Loader2,
  Mic2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type { LyricLine, LyricsResponse, LyricTextSize, LyricWord, PerformanceTier, TrackItem } from '../types/music';
import {
  detectLyricLanguage,
  fallbackTranslateLines,
  getKaraokeReading,
  hasCJKOrHangul,
  type DetectedLyricLang,
  type KaraokeScript,
  type TranslationTarget,
} from '../utils/lyricsHelpers';
import { fetchClientWordLyrics } from '../utils/clientLyrics';

interface SyncedLyricsProps {
  track: TrackItem | null;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  isVisible: boolean;
  isActiveView: boolean;
  batterySaver: boolean;
  chromeVisible?: boolean;
  performanceTier?: PerformanceTier;
  lyricSize?: LyricTextSize;
  neonGlow?: boolean;
  onSeek: (seconds: number) => void;
  onDetectExplicit?: (trackId: string) => void;
}

const LYRIC_SIZE_CLASSES: Record<
  LyricTextSize,
  { rowPad: string; main: string; backing: string; backingOnly: string }
> = {
  small: {
    rowPad: 'pb-4 sm:pb-5',
    main: 'text-[19px] sm:text-[23px] lg:text-[26px] font-bold leading-[1.3] tracking-[-0.015em]',
    backing: 'text-[13px] sm:text-[15px] font-medium leading-[1.34]',
    backingOnly: 'text-[15px] sm:text-[17px] font-medium leading-[1.36]',
  },
  medium: {
    rowPad: 'pb-5 sm:pb-6',
    main: 'text-[23px] sm:text-[28px] lg:text-[32px] font-bold leading-[1.26] tracking-[-0.02em]',
    backing: 'text-[15px] sm:text-[17px] font-medium leading-[1.32]',
    backingOnly: 'text-[17px] sm:text-[19px] font-medium leading-[1.36]',
  },
  large: {
    rowPad: 'pb-6 sm:pb-7',
    main: 'text-[28px] sm:text-[34px] lg:text-[40px] font-bold leading-[1.2] tracking-[-0.025em]',
    backing: 'text-[17px] sm:text-[20px] font-medium leading-[1.3]',
    backingOnly: 'text-[19px] sm:text-[22px] font-medium leading-[1.34]',
  },
};

// Ultra-viscous heavy-spring GPU transition & 0.30s pre-roll offset
const HEAVY_SPRING_TRANSITION = 'transform 1250ms cubic-bezier(0.38, 0.02, 0.15, 1)';
const PRE_ROLL_SECONDS = 0.30;
const AUDIO_OUTPUT_LATENCY_SEC = 0.085;
const SUSTAINED_WORD_DURATION_THRESHOLD = 0.6;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const isGlueablePart = (a: string, b: string): boolean =>
  /[A-Za-z0-9\u00C0-\u024F'’\-]/.test(a) && /[A-Za-z0-9\u00C0-\u024F'’\-.,!?;:)\]]/.test(b);

interface WordCluster {
  items: Array<{ word: LyricWord; wIdx: number }>;
  start: number;
  end: number;
  spaceAfter: boolean;
}

const groupWordClusters = (words: LyricWord[]): WordCluster[] => {
  const clusters: WordCluster[] = [];
  let current: Array<{ word: LyricWord; wIdx: number }> = [];
  let currentLen = 0;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    current.push({ word: w, wIdx: i });
    currentLen += w.text.length;

    const nextW = i + 1 < words.length ? words[i + 1] : null;
    const shouldGlueNext =
      nextW !== null &&
      w.spaceAfter === false &&
      currentLen + nextW.text.length <= 28 &&
      isGlueablePart(w.text, nextW.text);

    if (!shouldGlueNext) {
      let minStart = current[0].word.start;
      let maxEnd = current[0].word.end;
      for (let j = 1; j < current.length; j++) {
        if (current[j].word.start < minStart) minStart = current[j].word.start;
        if (current[j].word.end > maxEnd) maxEnd = current[j].word.end;
      }
      clusters.push({
        items: current,
        start: minStart,
        end: maxEnd,
        spaceAfter: w.spaceAfter !== false && i < words.length - 1,
      });
      current = [];
      currentLen = 0;
    }
  }
  return clusters;
};

// Keep last short word attached to previous word on line-mode text to avoid lonely single-word lines
const preventOrphanLastWord = (text: string): string =>
  text.replace(/(\S{1,12})\s+(\S{1,12})$/, '$1\u00A0$2');

const stripBackingParensText = (text: string): string =>
  text.trim().replace(/^[(\uFF08]+\s*/, '').replace(/\s*[)\uFF09]+$/, '').trim();

const stripBackingParensWords = (words: LyricWord[]): LyricWord[] =>
  words
    .map((w, idx) => {
      let t = w.text;
      if (idx === 0) t = t.replace(/^[(\uFF08]+\s*/, '');
      if (idx === words.length - 1) t = t.replace(/\s*[)\uFF09]+$/, '');
      if (/^[(\uFF08)\uFF09]+$/.test(t.trim())) t = '';
      return { ...w, text: t };
    })
    .filter((w) => w.text.length > 0);

const sanitizeBackingVocals = (data: LyricsResponse): LyricsResponse => {
  const sanitizedLines = (data.lines || []).map((line) => {
    if (line.isBackingOnly) {
      return {
        ...line,
        text: stripBackingParensText(line.text),
        words: stripBackingParensWords(line.words || []),
      };
    }
    if (line.backingText || line.backingWords?.length) {
      return {
        ...line,
        ...(line.backingText ? { backingText: stripBackingParensText(line.backingText) } : {}),
        ...(line.backingWords ? { backingWords: stripBackingParensWords(line.backingWords) } : {}),
      };
    }
    return line;
  });

  // Always default to word-by-word mode whenever real word-level timing exists
  const hasRealWords = sanitizedLines.some(
    (l) => !l.isInstrumental && Array.isArray(l.words) && l.words.length > 0
  );
  return {
    ...data,
    mode: hasRealWords ? 'word' : data.mode,
    lines: sanitizedLines,
  };
};

const smoothstep01 = (v: number) => {
  const c = clamp01(v);
  return c * c * (3 - 2 * c);
};

const SLOW_VOCAL_MIN_DURATION = 0.85;
const SLOW_VOCAL_FULL_DURATION = 2.25;

/**
 * Detect whether a word array comes from linear timing synthesis (regardless of provider)
 * so normal-paced lines stretched before pauses don't falsely trigger sustained neon emphasis.
 */
const isSynthesizedLinearLine = (words: LyricWord[]): boolean => {
  if (words.length < 2) return false;
  let minRatio = Infinity;
  let maxRatio = 0;
  let contiguousCount = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const ratio = (w.end - w.start) / Math.max(1.5, w.text.length);
    if (ratio < minRatio) minRatio = ratio;
    if (ratio > maxRatio) maxRatio = ratio;
    if (i + 1 < words.length && Math.abs(words[i + 1].start - w.end) < 0.025) {
      contiguousCount++;
    }
  }
  return (
    maxRatio > 0 &&
    (maxRatio - minRatio) / maxRatio < 0.08 &&
    contiguousCount >= words.length - 1
  );
};

const isTrackLineSyncedFallback = (data: LyricsResponse): boolean => {
  if (data.source !== 'LRCLIB') return false;
  const multiWordLines = data.lines.filter((l) => !l.isInstrumental && l.words.length >= 2);
  if (!multiWordLines.length) return true;
  return multiWordLines.every((l) => isSynthesizedLinearLine(l.words));
};

const getEffectiveCharCount = (text: string): number => {
  const stripped = text.replace(/[\s.,!?;:'"()\-–—~…]/g, '');
  const collapsed = stripped.replace(/(.)\1+/gu, '$1$1');
  return Math.max(1, collapsed.length);
};

interface SustainedProfile {
  strength: number;
  start: number;
  end: number;
}

const getWordSustainedProfile = (
  cluster: WordCluster,
  word: LyricWord
): SustainedProfile | null => {
  const wDur = word.end - word.start;
  const wChars = getEffectiveCharCount(word.text);
  const wSecPerChar = wDur / wChars;
  const isWordHeld =
    wDur >= SLOW_VOCAL_MIN_DURATION && (wSecPerChar >= 0.14 || wDur >= 1.55);

  if (cluster.items.length === 1) {
    if (!isWordHeld) return null;
    const u = clamp01(
      (wDur - SLOW_VOCAL_MIN_DURATION) / (SLOW_VOCAL_FULL_DURATION - SLOW_VOCAL_MIN_DURATION)
    );
    return {
      strength: Math.pow(u, 1.15),
      start: word.start,
      end: word.end,
    };
  }

  const cDur = cluster.end - cluster.start;
  let minItemDur = Infinity;
  let joined = '';
  for (let i = 0; i < cluster.items.length; i++) {
    const it = cluster.items[i].word;
    const d = it.end - it.start;
    if (d < minItemDur) minItemDur = d;
    joined += it.text;
  }
  const cSecPerChar = cDur / getEffectiveCharCount(joined);
  const isMelismaCluster = cDur >= 0.95 && minItemDur >= 0.42 && cSecPerChar >= 0.17;

  if (isMelismaCluster) {
    const u = clamp01(
      (cDur - SLOW_VOCAL_MIN_DURATION) / (SLOW_VOCAL_FULL_DURATION - SLOW_VOCAL_MIN_DURATION)
    );
    return {
      strength: Math.pow(u, 1.15),
      start: cluster.start,
      end: cluster.end,
    };
  }

  if (isWordHeld) {
    const u = clamp01(
      (wDur - SLOW_VOCAL_MIN_DURATION) / (SLOW_VOCAL_FULL_DURATION - SLOW_VOCAL_MIN_DURATION)
    );
    return {
      strength: Math.pow(u, 1.15),
      start: word.start,
      end: word.end,
    };
  }

  return null;
};

/**
 * Smooth fade-in and fade-out envelope (0..1) scaled by how long the vocal is actually held.
 */
const computeWordNeonIntensity = (profile: SustainedProfile, t: number): number => {
  if (profile.strength <= 0.01 || t < profile.start) return 0;

  const duration = profile.end - profile.start;
  const fadeInDur = Math.min(0.45, Math.max(0.22, duration * 0.28));
  const fadeOutDur = Math.min(0.60, Math.max(0.32, duration * 0.34));

  let env = 0;
  if (t < profile.start + fadeInDur) {
    const p = clamp01((t - profile.start) / fadeInDur);
    env = 0.5 - 0.5 * Math.cos(p * Math.PI);
  } else if (t <= profile.end) {
    env = 1;
  } else if (t <= profile.end + fadeOutDur) {
    const q = clamp01((t - profile.end) / fadeOutDur);
    env = 0.5 + 0.5 * Math.cos(q * Math.PI);
  } else {
    return 0;
  }

  return env * profile.strength;
};

const LYRICS_OFFSET_STORAGE_KEY = 'heaven_lyrics_offsets_v1';

function readStoredLyricOffset(trackId: string): number {
  if (!trackId) return 0;
  try {
    const raw = localStorage.getItem(LYRICS_OFFSET_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const v = Number(map?.[trackId]);
    return Number.isFinite(v) ? Math.max(-12, Math.min(12, v)) : 0;
  } catch {
    return 0;
  }
}

function writeStoredLyricOffset(trackId: string, offsetSec: number): void {
  if (!trackId) return;
  try {
    const raw = localStorage.getItem(LYRICS_OFFSET_STORAGE_KEY);
    const map: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    if (Math.abs(offsetSec) < 0.01) {
      delete map[trackId];
    } else {
      map[trackId] = Number(offsetSec.toFixed(2));
    }
    const keys = Object.keys(map);
    if (keys.length > 150) {
      keys.slice(0, keys.length - 150).forEach((k) => delete map[k]);
    }
    localStorage.setItem(LYRICS_OFFSET_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export const SyncedLyrics: React.FC<SyncedLyricsProps> = ({
  track,
  audioRef,
  isPlaying,
  isVisible,
  isActiveView,
  batterySaver,
  chromeVisible = true,
  performanceTier = 'high',
  lyricSize = 'medium',
  neonGlow = true,
  onSeek,
  onDetectExplicit,
}) => {
  const { lang } = useI18n();
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(-1);
  const [isManualScroll, setIsManualScroll] = useState(false);

  const [translationMode, setTranslationMode] = useState<TranslationTarget>('off');
  const [karaokeMode, setKaraokeMode] = useState<'off' | KaraokeScript>('off');
  const [translationsTh, setTranslationsTh] = useState<Record<number, string>>({});
  const [translationsEn, setTranslationsEn] = useState<Record<number, string>>({});
  const [isTranslating, setIsTranslating] = useState(false);
  const translationCacheRef = useRef<Map<string, Record<number, string>>>(new Map());

  // Sync Calibration, Source Switching & Mismatch Recovery State
  const [syncOffsetSec, setSyncOffsetSec] = useState<number>(0);
  const syncOffsetRef = useRef<number>(0);
  syncOffsetRef.current = syncOffsetSec;
  const [isCalibrationOpen, setIsCalibrationOpen] = useState(false);
  const [altIndex, setAltIndex] = useState<number>(0);
  const [customSearchQuery, setCustomSearchQuery] = useState<string>('');
  const [searchDraft, setSearchDraft] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [lyricsHidden, setLyricsHidden] = useState(false);
  const [mismatchDismissed, setMismatchDismissed] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const dotWrapRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const backingOnlyWrapRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const backingBoxRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const wordRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const dotGroupRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const dotRefs = useRef<Map<string, HTMLSpanElement>>(new Map());

  const lyricsRef = useRef<LyricsResponse | null>(null);
  lyricsRef.current = lyrics;

  const activeLineRef = useRef<number>(-1);
  const scrollLineRef = useRef<number>(-1);
  const lineCountRef = useRef<number>(0);

  // GPU translate3d scroll position state
  const currentScrollYRef = useRef<number>(0);
  const needsReflowRef = useRef<boolean>(false);

  const isManualModeRef = useRef<boolean>(false);
  const touchLastYRef = useRef<number | null>(null);
  const resumeTimerRef = useRef<number>(0);

  const getMaxTranslateY = useCallback((): number => {
    const container = containerRef.current;
    const list = listRef.current;
    if (!container || !list) return 0;
    return Math.max(0, list.scrollHeight - container.clientHeight);
  }, []);

  const applyRowTransform = useCallback(
    (idx: number, y: number, transitionCss: string, delayMs: number) => {
      const row = rowRefs.current.get(idx);
      if (!row) return;
      row.style.transition = transitionCss;
      row.style.transitionDelay = delayMs > 0 ? `${delayMs}ms` : '0ms';
      row.style.transform = `translate3d(0, ${-y.toFixed(2)}px, 0)`;
    },
    []
  );

  const applyAllRowsImmediate = useCallback(
    (y: number) => {
      const n = lineCountRef.current;
      for (let i = 0; i < n; i++) {
        applyRowTransform(i, y, 'none', 0);
      }
      currentScrollYRef.current = y;
      needsReflowRef.current = true;
    },
    [applyRowTransform]
  );

  // Account for any collapsing instrumental rows above lineIdx so the line pulls up seamlessly without overshooting
  const computeLineTargetY = useCallback(
    (lineIdx: number): number => {
      const container = containerRef.current;
      const list = listRef.current;
      const row = rowRefs.current.get(lineIdx);
      if (!container || !list || !row) return 0;

      let transientCollapsedAbove = 0;
      const lines = lyricsRef.current?.lines;
      if (lines) {
        for (let j = 0; j < lineIdx; j++) {
          if (lines[j].isInstrumental) {
            const wrap = dotWrapRefs.current.get(j);
            const h = rowRefs.current.get(j)?.offsetHeight || 0;
            if (wrap && wrap.dataset.open !== '1' && h > 0) {
              transientCollapsedAbove += h;
            }
          } else if (lines[j].isBackingOnly) {
            const wrap = backingOnlyWrapRefs.current.get(j);
            const h = rowRefs.current.get(j)?.offsetHeight || 0;
            if (wrap && wrap.dataset.open !== '1' && h > 0) {
              transientCollapsedAbove += h;
            }
          }
        }
      }

      const settledTop = Math.max(0, row.offsetTop - transientCollapsedAbove);
      const effectiveHeight = Math.max(40, row.offsetHeight);
      // Lock active line around 35% from top of the lyrics container
      const anchorOffset = Math.max(
        0,
        container.clientHeight * 0.35 - Math.min(effectiveHeight * 0.45, 28)
      );
      const maxY = Math.max(0, getMaxTranslateY() - transientCollapsedAbove);
      return Math.max(0, Math.min(maxY, settledTop - anchorOffset));
    },
    [getMaxTranslateY]
  );

  const triggerCascadeToLine = useCallback(
    (lineIdx: number, allowStagger: boolean) => {
      if (!isActiveView || isManualModeRef.current) return;

      const n = lineCountRef.current;
      if (n === 0) return;

      const nextY = computeLineTargetY(lineIdx);

      if (batterySaver || !allowStagger) {
        applyAllRowsImmediate(nextY);
        return;
      }

      if (needsReflowRef.current) {
        void listRef.current?.offsetHeight;
        needsReflowRef.current = false;
      }

      const movingForward = nextY >= currentScrollYRef.current;
      const topVisibleIdx = Math.max(0, lineIdx - 3);
      const bottomVisibleIdx = Math.min(n - 1, lineIdx + 6);

      for (let i = 0; i < n; i++) {
        const rank = movingForward
          ? Math.max(0, i - topVisibleIdx)
          : Math.max(0, bottomVisibleIdx - i);
        const delayMs = Math.min(380, rank * 55);
        applyRowTransform(i, nextY, HEAVY_SPRING_TRANSITION, delayMs);
      }
      currentScrollYRef.current = nextY;
    },
    [applyAllRowsImmediate, applyRowTransform, batterySaver, computeLineTargetY, isActiveView]
  );

  const resumeAutoScroll = useCallback(
    (lineOverride?: number) => {
      if (resumeTimerRef.current) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = 0;
      }
      isManualModeRef.current = false;
      setIsManualScroll(false);
      const idx =
        lineOverride ??
        (scrollLineRef.current >= 0 ? scrollLineRef.current : Math.max(0, activeLineRef.current));
      triggerCascadeToLine(idx, true);
    },
    [triggerCascadeToLine]
  );

  const scheduleResumeAutoScroll = useCallback(() => {
    if (lyrics?.mode === 'plain') return;
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      resumeTimerRef.current = 0;
      resumeAutoScroll();
    }, 2600);
  }, [lyrics?.mode, resumeAutoScroll]);

  const nudgeManualOffset = useCallback(
    (deltaY: number) => {
      if (!isManualModeRef.current) {
        isManualModeRef.current = true;
        setIsManualScroll(true);
      }
      const maxY = getMaxTranslateY();
      const clamped = Math.max(0, Math.min(maxY, currentScrollYRef.current + deltaY));
      applyAllRowsImmediate(clamped);
      scheduleResumeAutoScroll();
    },
    [applyAllRowsImmediate, getMaxTranslateY, scheduleResumeAutoScroll]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.stopPropagation();
      nudgeManualOffset(e.deltaY);
    },
    [nudgeManualOffset]
  );

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    e.stopPropagation();
    touchLastYRef.current = e.touches[0].clientY;
  }, []);

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (e.touches.length !== 1 || touchLastYRef.current === null) return;
      e.stopPropagation();
      const currentY = e.touches[0].clientY;
      const deltaY = touchLastYRef.current - currentY;
      touchLastYRef.current = currentY;
      if (Math.abs(deltaY) > 0.5) {
        nudgeManualOffset(deltaY);
      }
    },
    [nudgeManualOffset]
  );

  const handleTouchEnd = useCallback(() => {
    touchLastYRef.current = null;
  }, []);

  const trackRef = useRef<TrackItem | null>(track);
  trackRef.current = track;
  const onDetectExplicitRef = useRef(onDetectExplicit);
  onDetectExplicitRef.current = onDetectExplicit;
  const trackIdentityKey = track ? `${track.id}::${track.title}::${track.artist}` : '';

  // Reset per-track overrides when switching to a different track
  useEffect(() => {
    setAltIndex(0);
    setCustomSearchQuery('');
    setSearchDraft('');
    setIsSearchOpen(false);
    setLyricsHidden(false);
    setMismatchDismissed(false);
    const savedOffset = track?.id ? readStoredLyricOffset(track.id) : 0;
    setSyncOffsetSec(savedOffset);
    syncOffsetRef.current = savedOffset;
  }, [trackIdentityKey, track?.id]);

  const adjustOffset = useCallback(
    (delta: number) => {
      setSyncOffsetSec((prev) => {
        const next = delta === 0 ? 0 : Math.max(-12, Math.min(12, Number((prev + delta).toFixed(2))));
        syncOffsetRef.current = next;
        if (trackRef.current?.id) {
          writeStoredLyricOffset(trackRef.current.id, next);
        }
        return next;
      });
    },
    []
  );

  // Load lyrics for current track (including alt source / custom query) & reset scroll state
  useEffect(() => {
    if (resumeTimerRef.current) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = 0;
    }
    isManualModeRef.current = false;
    setIsManualScroll(false);
    touchLastYRef.current = null;
    currentScrollYRef.current = 0;
    needsReflowRef.current = false;
    lineCountRef.current = 0;

    const currentTrack = trackRef.current;
    if (!currentTrack || !trackIdentityKey) {
      setLyrics(null);
      setActiveLineIdx(-1);
      activeLineRef.current = -1;
      scrollLineRef.current = -1;
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setActiveLineIdx(-1);
    activeLineRef.current = -1;
    scrollLineRef.current = -1;
    wordRefs.current.clear();
    rowRefs.current.clear();
    dotWrapRefs.current.clear();
    backingOnlyWrapRefs.current.clear();
    backingBoxRefs.current.clear();
    dotGroupRefs.current.clear();
    dotRefs.current.clear();

    (async () => {
      try {
        const params = new URLSearchParams({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album || '',
          duration: String(currentTrack.duration || 0),
          alt: String(altIndex),
        });
        if (customSearchQuery.trim()) {
          params.set('q', customSearchQuery.trim());
        }

        let rawData: LyricsResponse | null = null;
        try {
          const res = await fetch(`/api/lyrics?${params.toString()}`);
          if (res.ok) {
            rawData = (await res.json()) as LyricsResponse;
          }
        } catch {
          rawData = null;
        }

        const hasBackendWordSync =
          rawData &&
          rawData.mode === 'word' &&
          rawData.source !== 'LRCLIB' &&
          rawData.lines?.some((l) => !l.isInstrumental && l.words.length > 0);

        // If backend failed or only returned line-by-line/LRCLIB, fetch real Apple TTML / LyricsPlus word-by-word directly on client
        if (!hasBackendWordSync) {
          const searchTitle = customSearchQuery.trim() || currentTrack.title;
          const clientData = await fetchClientWordLyrics(
            searchTitle,
            currentTrack.artist,
            currentTrack.duration || 0,
            fetch,
            { wordOnly: Boolean(rawData?.lines?.length) }
          );
          if (clientData && (clientData.mode === 'word' || !rawData?.lines?.length)) {
            rawData = clientData;
          }
        }

        if (!rawData) {
          throw new Error('No lyrics available');
        }

        const data = sanitizeBackingVocals(rawData);
        if (!cancelled) {
          lineCountRef.current = data.lines?.length || 0;
          setTranslationsTh({});
          setTranslationsEn({});
          setLyrics(data);
          if (data.explicit && !currentTrack.explicit) {
            onDetectExplicitRef.current?.(currentTrack.id);
          }
        }
      } catch {
        if (!cancelled) {
          lineCountRef.current = 0;
          setLyrics({ mode: 'none', source: 'none', lines: [] });
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [trackIdentityKey, altIndex, customSearchQuery]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) window.clearTimeout(resumeTimerRef.current);
    };
  }, []);

  const detectedLang: DetectedLyricLang = useMemo(() => {
    if (!lyrics?.lines?.length) return 'other';
    if (lyrics.detectedLang && lyrics.detectedLang !== 'other') {
      return lyrics.detectedLang;
    }
    return detectLyricLanguage(lyrics.lines);
  }, [lyrics]);

  const supportsKaraoke = useMemo(() => {
    if (!lyrics?.lines?.length) return false;
    if (detectedLang === 'ko' || detectedLang === 'ja') return true;
    return lyrics.lines.some((l) => !l.isInstrumental && hasCJKOrHangul(l.text));
  }, [lyrics, detectedLang]);

  // Normalize translation mode if switching to an English track from EN/EN+TH mode
  useEffect(() => {
    if (!lyrics?.lines?.length) return;
    if (detectedLang === 'en') {
      if (translationMode === 'both') setTranslationMode('th');
      else if (translationMode === 'en') setTranslationMode('off');
    }
    if (!supportsKaraoke && karaokeMode !== 'off') {
      setKaraokeMode('off');
    }
  }, [lyrics, detectedLang, supportsKaraoke, translationMode, karaokeMode]);

  // Fetch & cache translations cleanly on demand
  useEffect(() => {
    const currentTrack = trackRef.current;
    if (!lyrics?.lines?.length || translationMode === 'off' || !currentTrack || !trackIdentityKey) return;

    const lines = lyrics.lines;
    const targets: Array<'th' | 'en'> = [];
    if (translationMode === 'th' || translationMode === 'both') targets.push('th');
    if ((translationMode === 'en' || translationMode === 'both') && detectedLang !== 'en') {
      targets.push('en');
    }
    if (!targets.length) return;

    const vocalIndices: number[] = [];
    const vocalTexts: string[] = [];
    lines.forEach((line, idx) => {
      if (!line.isInstrumental && line.text.trim()) {
        vocalIndices.push(idx);
        vocalTexts.push(line.text.trim());
      }
    });
    if (!vocalTexts.length) return;

    let cancelled = false;
    const trackKey = trackIdentityKey;

    const fetchTarget = async (target: 'th' | 'en') => {
      const cacheKey = `${trackKey}::${target}`;
      const cached = translationCacheRef.current.get(cacheKey);
      if (cached) {
        if (!cancelled) {
          if (target === 'th') setTranslationsTh(cached);
          else setTranslationsEn(cached);
        }
        return;
      }

      // Apply fast offline dictionary fallback immediately while API translates
      const quickFallback = fallbackTranslateLines(vocalTexts, detectedLang, target);
      const quickMap: Record<number, string> = {};
      vocalIndices.forEach((lineIdx, i) => {
        if (quickFallback[i]) quickMap[lineIdx] = quickFallback[i];
      });
      if (!cancelled && Object.keys(quickMap).length > 0) {
        if (target === 'th') setTranslationsTh((prev) => ({ ...quickMap, ...prev }));
        else setTranslationsEn((prev) => ({ ...quickMap, ...prev }));
      }

      setIsTranslating(true);
      try {
        const res = await fetch('/api/lyrics/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lines: vocalTexts,
            sourceLang: detectedLang,
            targetLang: target,
          }),
        });
        if (!res.ok) throw new Error('Translate request failed');
        const data = (await res.json()) as { translations?: string[] };
        const resultArr = Array.isArray(data.translations) ? data.translations : quickFallback;
        const map: Record<number, string> = {};
        vocalIndices.forEach((lineIdx, i) => {
          const val = (resultArr[i] || quickFallback[i] || '').trim();
          if (val) map[lineIdx] = val;
        });
        translationCacheRef.current.set(cacheKey, map);
        if (!cancelled) {
          if (target === 'th') setTranslationsTh(map);
          else setTranslationsEn(map);
        }
      } catch {
        translationCacheRef.current.set(cacheKey, quickMap);
      } finally {
        if (!cancelled) setIsTranslating(false);
      }
    };

    void Promise.all(targets.map((t) => fetchTarget(t)));
    return () => {
      cancelled = true;
    };
  }, [lyrics, translationMode, detectedLang, trackIdentityKey]);

  // Re-center cleanly when lyrics load, font size changes, translation/karaoke toggles, or viewport resizes
  useEffect(() => {
    if (!isActiveView || !lyrics?.lines.length) return;
    if (isManualModeRef.current) return;

    const idx =
      scrollLineRef.current >= 0 ? scrollLineRef.current : activeLineRef.current >= 0 ? activeLineRef.current : 0;
    const nextY = computeLineTargetY(idx);
    applyAllRowsImmediate(nextY);

    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!isManualModeRef.current) {
        const currentIdx =
          scrollLineRef.current >= 0
            ? scrollLineRef.current
            : activeLineRef.current >= 0
            ? activeLineRef.current
            : 0;
        const resizedY = computeLineTargetY(currentIdx);
        applyAllRowsImmediate(resizedY);
      }
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [
    lyrics,
    lyricSize,
    isActiveView,
    translationMode,
    karaokeMode,
    translationsTh,
    translationsEn,
    computeLineTargetY,
    applyAllRowsImmediate,
  ]);

  // Word sweep + subtle lift + dynamic dot/backing reveals + cascade scroll timing loop
  useEffect(() => {
    if (!lyrics || (lyrics.mode !== 'word' && lyrics.mode !== 'line') || !lyrics.lines.length) return;
    if (!isVisible || !isActiveView) return;

    const lines = lyrics.lines;

    const findLineAtTime = (timeSec: number): number => {
      let lo = 0;
      let hi = lines.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (timeSec >= lines[mid].start) {
          found = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return found;
    };

    const setCollapsibleOpen = (
      el: HTMLDivElement | undefined,
      shouldOpen: boolean,
      withSlideOffset = false
    ) => {
      if (!el) return;
      const nextFlag = shouldOpen ? '1' : '0';
      if (el.dataset.open === nextFlag) return;
      el.dataset.open = nextFlag;
      el.style.gridTemplateRows = shouldOpen ? '1fr' : '0fr';
      el.style.opacity = shouldOpen ? '1' : '0';
      if (withSlideOffset) {
        el.style.transform = shouldOpen ? 'translate3d(0, 0, 0)' : 'translate3d(0, 6px, 0)';
      }
    };

    const syncDynamicReveals = (t: number) => {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.isInstrumental) {
          // Keep dots mounted & row open through the smooth shrink-out exit window (~0.55s)
          const exitGraceSec = batterySaver ? 0 : 0.14;
          const showDots = t >= line.start && t < line.end + exitGraceSec;
          setCollapsibleOpen(dotWrapRefs.current.get(i), showDots, false);
        } else {
          if (line.isBackingOnly) {
            // Do not display standalone backing line ahead of its timestamp
            setCollapsibleOpen(backingOnlyWrapRefs.current.get(i), t >= line.start, true);
          }
          if (line.backingText) {
            const backingStart = line.backingWords?.[0]?.start ?? line.start;
            // Do not display attached backing/overlapping vocal ahead of its timestamp
            setCollapsibleOpen(backingBoxRefs.current.get(i), t >= backingStart, true);
          }
        }
      }
    };

    const applyInstrumentalDots = (
      lineIdx: number,
      line: LyricLine,
      t: number,
      mode: 'active' | 'past' | 'future'
    ) => {
      const group = dotGroupRefs.current.get(lineIdx);
      const d0 = dotRefs.current.get(`${lineIdx}:0`);
      const d1 = dotRefs.current.get(`${lineIdx}:1`);
      const d2 = dotRefs.current.get(`${lineIdx}:2`);
      const dots = [d0, d1, d2];
      if (!group) return;

      if (batterySaver) {
        group.style.opacity = mode === 'past' ? '0' : '1';
        group.style.transform =
          mode === 'past' ? 'translate3d(0, 0, 0) scale(0)' : 'translate3d(0, 0, 0) scale(1)';
        dots.forEach((dot) => {
          if (dot) {
            dot.style.opacity = mode === 'active' ? '0.9' : '0.45';
            dot.style.transform = 'scale(1)';
          }
        });
        return;
      }

      if (mode === 'past') {
        // Only snap fully hidden after the smooth shrink-out grace window finishes
        const exitSpan = 0.14;
        const pastElapsed = t - line.end;
        if (pastElapsed >= 0 && pastElapsed < exitSpan) {
          const tail = clamp01(pastElapsed / exitSpan);
          const easeOut = 1 - Math.pow(1 - tail, 3);
          const s = Math.max(0, 0.18 * (1 - easeOut));
          const o = Math.max(0, 0.14 * (1 - easeOut));
          group.style.opacity = o.toFixed(3);
          group.style.transform = `translate3d(0, 0, 0) scale(${s.toFixed(3)})`;
          dots.forEach((dot) => {
            if (!dot) return;
            dot.style.opacity = '1';
            dot.style.transform = 'translate3d(0, 0, 0) scale(1)';
          });
          return;
        }
        group.style.opacity = '0';
        group.style.transform = 'translate3d(0, 0, 0) scale(0)';
        return;
      }

      if (mode === 'future') {
        group.style.opacity = '1';
        group.style.transform = 'translate3d(0, 0, 0) scale(1)';
        dots.forEach((dot) => {
          if (!dot) return;
          dot.style.opacity = '0.26';
          dot.style.transform = 'translate3d(0, 0, 0) scale(0.88)';
        });
        return;
      }

      // Smooth Apple Music interlude timing:
      // 1) Progress fill phase: each dot brightens & expands continuously on GPU
      // 2) Cue exit phase (last 0.45s - 0.60s before vocal): bounce up to scale(1.25)
      //    with spring overshoot, then shrink smoothly to scale(0) & opacity 0.
      const span = Math.max(1.2, line.end - line.start);
      const cueDur = Math.min(0.60, Math.max(0.42, span * 0.16));
      const fillEnd = Math.max(line.start + 0.45, line.end - cueDur);
      const fillSpan = Math.max(0.45, fillEnd - line.start);

      const springOutCubic = (x: number) => {
        // Matches cubic-bezier(0.34, 1.56, 0.64, 1) feel for the pop-up peak
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
      };

      const smoothShrinkCubic = (x: number) => {
        // Smooth deceleration matching cubic-bezier(0.4, 0, 0.2, 1)
        return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
      };

      if (t < fillEnd) {
        const fp = clamp01((t - line.start) / fillSpan);
        const windows = [
          smoothstep01((fp + 0.05) / 0.36),
          smoothstep01((fp - 0.29) / 0.36),
          smoothstep01((fp - 0.63) / 0.36),
        ];

        group.style.opacity = '1';
        group.style.transform = `translate3d(0, 0, 0) scale(${(0.98 + fp * 0.04).toFixed(3)})`;

        dots.forEach((dot, i) => {
          if (!dot) return;
          const p = windows[i];
          const dotOpacity = 0.26 + p * 0.74;
          const dotScale = 0.88 + p * 0.22;
          const dotLiftY = -1.5 * p;
          dot.style.opacity = dotOpacity.toFixed(3);
          dot.style.transform = `translate3d(0, ${dotLiftY.toFixed(2)}px, 0) scale(${dotScale.toFixed(3)})`;
        });
      } else {
        const cp = clamp01((t - fillEnd) / cueDur);
        let groupScale = 1;
        let groupOpacity = 1;

        if (cp < 0.38) {
          // Spring expansion smoothly up to peak scale(1.25)
          const k = cp / 0.38;
          const sprung = springOutCubic(k);
          groupScale = Math.min(1.28, 1.02 + 0.23 * sprung);
          groupOpacity = 1;
        } else {
          // Smooth shrink-out to near-zero (final tail finishes in exit grace window)
          const k = (cp - 0.38) / 0.62;
          const eased = smoothShrinkCubic(k);
          groupScale = Math.max(0.18 * (1 - k * 0.1), 1.25 * (1 - eased * 0.92));
          groupOpacity = clamp01(1 - Math.pow(eased, 1.35));
        }

        group.style.opacity = groupOpacity.toFixed(3);
        group.style.transform = `translate3d(0, 0, 0) scale(${groupScale.toFixed(3)})`;

        dots.forEach((dot) => {
          if (!dot) return;
          dot.style.opacity = '1';
          dot.style.transform = 'translate3d(0, -1px, 0) scale(1.06)';
        });
      }
    };

    const trackLineSyncedFallback = isTrackLineSyncedFallback(lyrics);

    const applyLineWordState = (
      words: LyricWord[] | undefined,
      prefix: string,
      t: number,
      mode: 'active' | 'past' | 'future'
    ) => {
      if (!words?.length) return;
      const clusters = groupWordClusters(words);
      const allowNeonGlow =
        !batterySaver &&
        performanceTier !== 'lite' &&
        !trackLineSyncedFallback &&
        !isSynthesizedLinearLine(words);

      for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
        const cluster = clusters[cIdx];

        for (let i = 0; i < cluster.items.length; i++) {
          const { word: w, wIdx } = cluster.items[i];
          const el = wordRefs.current.get(`${prefix}:${wIdx}`);
          if (!el) continue;

          const profile = allowNeonGlow ? getWordSustainedProfile(cluster, w) : null;
          const wordEnvAlpha =
            !profile || mode === 'future' ? 0 : computeWordNeonIntensity(profile, t);

          if (mode === 'future') {
            el.style.setProperty('--sweep', '-30%');
            if (profile) {
              el.style.setProperty('--neon-alpha', '0');
              el.style.setProperty('--neon-q', '0');
            }
            continue;
          }

          if (mode === 'past' && t >= w.end) {
            el.style.setProperty('--sweep', '106%');
            if (profile) {
              el.style.setProperty('--neon-alpha', wordEnvAlpha > 0.005 ? wordEnvAlpha.toFixed(3) : '0');
              el.style.setProperty('--neon-q', '1');
            }
            continue;
          }

          if (t >= w.end) {
            el.style.setProperty('--sweep', '106%');
            if (profile) {
              el.style.setProperty('--neon-alpha', wordEnvAlpha > 0.005 ? wordEnvAlpha.toFixed(3) : '0');
              el.style.setProperty('--neon-q', '1');
            }
          } else if (t >= w.start) {
            const span = Math.max(0.06, w.end - w.start);
            const p = clamp01((t - w.start) / span);
            const shapedP = span > 0.65 ? Math.pow(p, 0.86) : p;
            const sweepPct = -30 + shapedP * 136;
            el.style.setProperty('--sweep', `${sweepPct.toFixed(2)}%`);
            if (profile) {
              const wordAlpha = wordEnvAlpha * smoothstep01(p / 0.12);
              el.style.setProperty('--neon-alpha', wordAlpha > 0.005 ? wordAlpha.toFixed(3) : '0');
              el.style.setProperty('--neon-q', shapedP.toFixed(4));
            }
          } else {
            el.style.setProperty('--sweep', '-30%');
            if (profile) {
              el.style.setProperty('--neon-alpha', '0');
              el.style.setProperty('--neon-q', '0');
            }
          }
        }
      }
    };

    const settledPastLines = new Set<number>();

    const syncFrame = () => {
      const audioEl = audioRef.current;
      const baseTime = (audioEl?.currentTime ?? 0) + syncOffsetRef.current;
      const rawT = baseTime > 0 ? baseTime : 0;
      const latencyOffset = audioEl && !audioEl.paused ? AUDIO_OUTPUT_LATENCY_SEC : 0;
      const t = rawT > latencyOffset ? rawT - latencyOffset : 0;
      // Pre-roll offset (+0.30s) so heavy-spring scroll & tilt begin slightly ahead of vocal entry
      const preRollT = rawT + PRE_ROLL_SECONDS;

      // Update collapsed/expanded state of wait dots & timestamp-gated backing vocals first
      syncDynamicReveals(t);

      const found = findLineAtTime(preRollT);
      const scrollTargetIdx = Math.max(0, found);

      if (scrollTargetIdx !== scrollLineRef.current) {
        const prevScroll = scrollLineRef.current;
        scrollLineRef.current = scrollTargetIdx;
        const shouldAnimate = prevScroll >= 0;
        triggerCascadeToLine(scrollTargetIdx, shouldAnimate);
      }

      if (found !== activeLineRef.current) {
        const prevIdx = activeLineRef.current;
        if (prevIdx >= 0 && prevIdx < lines.length) {
          const prevLine = lines[prevIdx];
          const prevMode = found > prevIdx || t >= prevLine.end ? 'past' : 'future';
          settledPastLines.delete(prevIdx);
          if (prevLine.isInstrumental) {
            applyInstrumentalDots(prevIdx, prevLine, t, prevMode);
          } else {
            applyLineWordState(prevLine.words, `m:${prevIdx}`, t, prevMode);
            applyLineWordState(prevLine.backingWords, `b:${prevIdx}`, t, prevMode);
          }
        }

        if (Math.abs(found - prevIdx) > 1) {
          settledPastLines.clear();
          for (let i = 0; i < lines.length; i++) {
            const m = i < found ? 'past' : i > found ? 'future' : 'active';
            if (m !== 'active') {
              if (lines[i].isInstrumental) {
                applyInstrumentalDots(i, lines[i], t, m);
              } else {
                applyLineWordState(lines[i].words, `m:${i}`, t, m);
                applyLineWordState(lines[i].backingWords, `b:${i}`, t, m);
              }
            }
          }
        }

        activeLineRef.current = found;
        setActiveLineIdx(found);
      }

      if (found >= 0) {
        const line = lines[found];
        settledPastLines.delete(found);
        if (line.isInstrumental) {
          applyInstrumentalDots(found, line, t, 'active');
        } else if (!batterySaver && lyrics.mode === 'word') {
          applyLineWordState(line.words, `m:${found}`, t, 'active');
          applyLineWordState(line.backingWords, `b:${found}`, t, 'active');
        }

        // Smoothly finish neon fade-out on recently-ended lines and guarantee a clean final settle
        if (!batterySaver && lyrics.mode === 'word') {
          const settleCutoff = 0.75;
          for (let back = 1; back <= 3; back++) {
            const pIdx = found - back;
            if (pIdx < 0) break;
            const pastLine = lines[pIdx];
            if (pastLine.isInstrumental) continue;
            if (t <= pastLine.end + settleCutoff) {
              settledPastLines.delete(pIdx);
              applyLineWordState(pastLine.words, `m:${pIdx}`, t, 'past');
              applyLineWordState(pastLine.backingWords, `b:${pIdx}`, t, 'past');
            } else if (!settledPastLines.has(pIdx)) {
              const settledT = pastLine.end + settleCutoff + 1;
              applyLineWordState(pastLine.words, `m:${pIdx}`, settledT, 'past');
              applyLineWordState(pastLine.backingWords, `b:${pIdx}`, settledT, 'past');
              settledPastLines.add(pIdx);
            }
          }
        }
      }
    };

    syncFrame();

    const audioEl = audioRef.current;
    audioEl?.addEventListener('seeked', syncFrame);

    if (!isPlaying) {
      return () => {
        audioEl?.removeEventListener('seeked', syncFrame);
      };
    }

    if (batterySaver) {
      const timer = window.setInterval(syncFrame, 250);
      return () => {
        window.clearInterval(timer);
        audioEl?.removeEventListener('seeked', syncFrame);
      };
    }

    let rafId = 0;
    let lastTick = 0;
    const minFrameMs = performanceTier === 'lite' ? 33 : 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (minFrameMs > 0 && now - lastTick < minFrameMs) return;
      lastTick = now;
      syncFrame();
    };
    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      audioEl?.removeEventListener('seeked', syncFrame);
    };
  }, [lyrics, isPlaying, isVisible, isActiveView, batterySaver, performanceTier, audioRef, triggerCascadeToLine]);

  if (isLoading) {
    return (
      <div className="flex h-full flex-col justify-center gap-6 px-4 py-8">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-7 rounded-lg bg-white/10 animate-pulse"
            style={{ width: `${55 + ((i * 19) % 35)}%` }}
          />
        ))}
      </div>
    );
  }

  if (lyricsHidden) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center text-white/60 gap-3">
        <EyeOff size={24} className="text-white/50" />
        <p className="text-sm font-medium text-white/75">
          {lang === 'en' ? 'Lyrics hidden for this track' : 'ซ่อนเนื้อเพลงสำหรับเพลงนี้ชั่วคราว'}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLyricsHidden(false)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-xs font-semibold text-white hover:bg-white/25 transition-colors"
          >
            {lang === 'en' ? 'Show Lyrics' : 'แสดงเนื้อเพลง'}
          </button>
          <button
            type="button"
            onClick={() => {
              setLyricsHidden(false);
              setAltIndex((a) => a + 1);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-xs font-semibold text-white/80 hover:bg-white/15 transition-colors"
          >
            <RefreshCw size={12} />
            <span>{lang === 'en' ? 'Try Another Version' : 'ลองแหล่งเนื้อเพลงอื่น'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!lyrics || lyrics.mode === 'none' || !lyrics.lines.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center text-white/50 gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white/65">
          <Mic2 size={22} />
        </div>
        <p className="text-base font-medium text-white/75">
          {lang === 'en' ? 'No lyrics available for this song' : 'ไม่มีเนื้อเพลงสำหรับเพลงนี้'}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (searchDraft.trim()) setCustomSearchQuery(searchDraft.trim());
          }}
          className="flex w-full max-w-xs items-center gap-1.5"
        >
          <input
            type="text"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder={lang === 'en' ? 'Search lyrics manually...' : 'ค้นหาเนื้อเพลงด้วยชื่ออื่น...'}
            className="h-8 flex-1 rounded-full bg-white/10 border border-white/15 px-3 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/40"
          />
          <button
            type="submit"
            className="inline-flex h-8 items-center gap-1 rounded-full bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25 transition-colors"
          >
            <Search size={12} />
            <span>{lang === 'en' ? 'Find' : 'ค้นหา'}</span>
          </button>
        </form>
      </div>
    );
  }

  const isTimedMode = lyrics.mode === 'word' || lyrics.mode === 'line';
  const useSweepClass = lyrics.mode === 'word' && !batterySaver;
  const sizeSpec = LYRIC_SIZE_CLASSES[lyricSize];

  const vocalLines = lyrics.lines.filter((l) => !l.isInstrumental);
  const lastVocalEnd = vocalLines.length ? vocalLines[vocalLines.length - 1].end : 0;
  const trackDur = track?.duration || audioRef.current?.duration || 0;
  const hasDurationMismatch =
    isTimedMode &&
    trackDur > 40 &&
    lastVocalEnd > 0 &&
    (Math.abs(lastVocalEnd - trackDur) > 42 || lastVocalEnd > trackDur + 18);

  const renderWordSpan = (
    w: LyricWord,
    wIdx: number,
    lineIdx: number,
    prefix: 'm' | 'b',
    isSustained: boolean,
    keyVal?: number
  ) => (
    <span
      key={keyVal}
      ref={(el) => {
        const wordKey = `${prefix}:${lineIdx}:${wIdx}`;
        if (el) wordRefs.current.set(wordKey, el);
        else wordRefs.current.delete(wordKey);
      }}
      data-text={neonGlow && isSustained ? w.text : undefined}
      className={`lyric-word ${useSweepClass ? 'lyric-word-sweep' : ''} ${
        neonGlow && isSustained ? 'lyric-word-neon' : ''
      }`}
    >
      {w.text}
    </span>
  );

  // Group multi-syllable Latin/alphanumeric tokens (e.g. break+able) into unbreakable whole-word clusters.
  const trackIsLineSynced = isTrackLineSyncedFallback(lyrics);
  const renderWords = (words: LyricWord[], lineIdx: number, prefix: 'm' | 'b') => {
    const clusters = groupWordClusters(words);
    const allowClusterNeon =
      useSweepClass &&
      performanceTier !== 'lite' &&
      !trackIsLineSynced &&
      !isSynthesizedLinearLine(words);

    const renderCluster = (cluster: WordCluster, cKey: number) => {
      return (
        <span key={cKey} className="inline-block whitespace-nowrap">
          {cluster.items.map(({ word, wIdx }) => {
            const isSustained =
              allowClusterNeon && getWordSustainedProfile(cluster, word) !== null;
            return renderWordSpan(word, wIdx, lineIdx, prefix, isSustained, wIdx);
          })}
        </span>
      );
    };

    const cn = clusters.length;
    const lastLen = cn > 0 ? clusters[cn - 1].items.reduce((s, it) => s + it.word.text.length, 0) : 0;
    const prevLen = cn > 1 ? clusters[cn - 2].items.reduce((s, it) => s + it.word.text.length, 0) : 0;
    const shouldBindTailPair =
      cn >= 3 &&
      clusters[cn - 2].spaceAfter &&
      lastLen <= 9 &&
      prevLen + lastLen <= 16;

    if (!shouldBindTailPair) {
      return clusters.map((cluster, cIdx) => (
        <React.Fragment key={cIdx}>
          {renderCluster(cluster, cIdx)}
          {cluster.spaceAfter ? ' ' : ''}
        </React.Fragment>
      ));
    }

    return (
      <>
        {clusters.slice(0, cn - 2).map((cluster, cIdx) => (
          <React.Fragment key={cIdx}>
            {renderCluster(cluster, cIdx)}
            {cluster.spaceAfter ? ' ' : ''}
          </React.Fragment>
        ))}
        <span className="inline-block whitespace-nowrap">
          {renderCluster(clusters[cn - 2], cn - 2)}
          {' '}
          {renderCluster(clusters[cn - 1], cn - 1)}
        </span>
      </>
    );
  };

  const isCjkOrKo = detectedLang === 'ko' || detectedLang === 'ja';
  const showTranslateControls = detectedLang !== 'th';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Compact Lyrics Translation, Karaoke & Sync Calibration Bar (auto-hides when idle) */}
      <div
        className={`relative z-10 flex shrink-0 flex-col gap-1.5 px-3 sm:px-5 pb-2 pt-0.5 ${
          chromeVisible || isCalibrationOpen || isSearchOpen || (hasDurationMismatch && !mismatchDismissed)
            ? 'opacity-100 transition-opacity duration-300'
            : 'opacity-0 pointer-events-none transition-opacity duration-500'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {showTranslateControls && (isCjkOrKo ? (
              <div
                role="group"
                aria-label="Translation Mode"
                className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.08] border border-white/[0.12] p-0.5 backdrop-blur-md"
              >
                <span className="inline-flex items-center gap-1 pl-2 pr-1 text-[11px] font-medium text-white/65">
                  <Languages size={12} />
                  <span>{lang === 'en' ? 'Translate' : 'แปล'}</span>
                </span>
                {(
                  [
                    { id: 'off', label: lang === 'en' ? 'Off' : 'ปิด' },
                    { id: 'en', label: 'EN' },
                    { id: 'th', label: 'TH' },
                    { id: 'both', label: 'EN+TH' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTranslationMode(opt.id)}
                    className={`h-6 rounded-full px-2.5 text-[11px] font-semibold transition-colors ${
                      translationMode === opt.id
                        ? 'bg-white text-black'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setTranslationMode((m) => (m === 'th' ? 'off' : 'th'))}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold backdrop-blur-md transition-colors ${
                  translationMode === 'th'
                    ? 'bg-white text-black border-white'
                    : 'bg-white/[0.08] text-white/80 border-white/[0.14] hover:bg-white/[0.15]'
                }`}
              >
                <Languages size={13} />
                <span>{lang === 'en' ? 'Translate to Thai' : 'แปลไทย'}</span>
              </button>
            ))}

            {supportsKaraoke && (
              <div
                role="group"
                aria-label="Karaoke Reading Mode"
                className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.08] border border-white/[0.12] p-0.5 backdrop-blur-md"
              >
                <span className="pl-2 pr-1 text-[11px] font-medium text-white/65">
                  {lang === 'en' ? 'Reading' : 'คำอ่าน'}
                </span>
                {(
                  [
                    { id: 'off', label: lang === 'en' ? 'Off' : 'ปิด' },
                    { id: 'romaji', label: 'Romaji' },
                    { id: 'thai', label: lang === 'en' ? 'Thai' : 'ไทย' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setKaraokeMode(opt.id)}
                    className={`h-6 rounded-full px-2.5 text-[11px] font-semibold transition-colors ${
                      karaokeMode === opt.id
                        ? 'bg-white text-black'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {isTranslating && (
              <span className="inline-flex items-center gap-1 text-[11px] text-white/60 pl-1">
                <Loader2 size={12} className="animate-spin" />
              </span>
            )}
          </div>

          {/* Sync Calibration & Source Switcher Buttons */}
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={() => {
                setIsCalibrationOpen((v) => !v);
                setIsSearchOpen(false);
              }}
              aria-label={lang === 'en' ? 'Adjust Lyrics Timing' : 'ปรับจังหวะเนื้อเพลง'}
              title={lang === 'en' ? 'Sync & Source Calibration' : 'ปรับเวลาซิงก์ / เปลี่ยนแหล่งเนื้อเพลง'}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold backdrop-blur-md transition-colors ${
                isCalibrationOpen || Math.abs(syncOffsetSec) >= 0.05
                  ? 'bg-white text-black border-white'
                  : 'bg-white/[0.08] text-white/80 border-white/[0.14] hover:bg-white/[0.15]'
              }`}
            >
              <SlidersHorizontal size={12} />
              <span className="font-mono-tabular">
                {Math.abs(syncOffsetSec) >= 0.05
                  ? `${syncOffsetSec > 0 ? '+' : ''}${syncOffsetSec.toFixed(2)}s`
                  : lang === 'en'
                  ? 'Sync'
                  : 'ซิงก์'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAltIndex((a) => a + 1)}
              aria-label={lang === 'en' ? 'Switch Lyrics Version' : 'เปลี่ยนเวอร์ชันเนื้อเพลง'}
              title={`${lang === 'en' ? 'Switch Lyrics Source' : 'สลับแหล่งเนื้อเพลง'} (${lyrics.source})`}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-white/[0.08] border border-white/[0.14] px-2.5 text-[11px] font-semibold text-white/80 hover:bg-white/[0.16] transition-colors"
            >
              <RefreshCw size={11} />
              <span className="max-w-[78px] truncate">{lyrics.source}</span>
            </button>
          </div>
        </div>

        {/* Mismatch Detection Banner */}
        {hasDurationMismatch && !mismatchDismissed && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-500/15 border border-amber-400/30 px-3 py-1.5 text-[11px] text-amber-100">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle size={13} className="shrink-0 text-amber-300" />
              <span className="truncate">
                {lang === 'en'
                  ? 'Lyrics timing may belong to another edit/remix.'
                  : 'ความยาวเนื้อเพลงอาจไม่ตรงกับเวอร์ชันเพลงที่กำลังเล่น'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setAltIndex((a) => a + 1)}
                className="rounded-full bg-amber-400/25 px-2.5 py-0.5 font-semibold text-amber-100 hover:bg-amber-400/40 transition-colors"
              >
                {lang === 'en' ? 'Switch Source' : 'สลับเนื้อเพลง'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen(true);
                  setSearchDraft(track?.title || '');
                }}
                className="rounded-full bg-white/15 px-2.5 py-0.5 font-semibold text-white hover:bg-white/25 transition-colors"
              >
                {lang === 'en' ? 'Search' : 'ค้นหาเอง'}
              </button>
              <button
                type="button"
                onClick={() => setLyricsHidden(true)}
                className="rounded-full bg-white/10 px-2 py-0.5 text-white/80 hover:bg-white/20 transition-colors"
              >
                {lang === 'en' ? 'Hide' : 'ซ่อน'}
              </button>
              <button
                type="button"
                onClick={() => setMismatchDismissed(true)}
                className="px-1 text-white/60 hover:text-white"
                aria-label="Dismiss warning"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Expandable Timing Offset & Source Tools */}
        {isCalibrationOpen && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/55 border border-white/12 px-3 py-2 backdrop-blur-md text-[11px] text-white">
            <div className="flex items-center gap-1">
              <span className="text-white/65 mr-1">
                {lang === 'en' ? 'Timing:' : 'ปรับเวลา:'}
              </span>
              {([-0.5, -0.25, 0.25, 0.5] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => adjustOffset(step)}
                  className="h-6 rounded-full bg-white/12 px-2 font-mono-tabular font-semibold hover:bg-white/22 transition-colors"
                >
                  {step > 0 ? `+${step}s` : `${step}s`}
                </button>
              ))}
              <button
                type="button"
                onClick={() => adjustOffset(0)}
                aria-label="Reset lyrics offset"
                title={lang === 'en' ? 'Reset to 0.0s' : 'รีเซ็ต 0.0s'}
                className="inline-flex h-6 items-center gap-1 rounded-full bg-white/10 px-2 text-white/80 hover:bg-white/20 transition-colors"
              >
                <RotateCcw size={11} />
                <span>0s</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen((v) => !v);
                  if (!searchDraft && track?.title) setSearchDraft(`${track.title} ${track.artist}`);
                }}
                className="inline-flex h-6 items-center gap-1 rounded-full bg-white/12 px-2.5 font-semibold hover:bg-white/22 transition-colors"
              >
                <Search size={11} />
                <span>{lang === 'en' ? 'Custom Search' : 'ค้นหาเนื้ออื่น'}</span>
              </button>
              <button
                type="button"
                onClick={() => setLyricsHidden(true)}
                className="inline-flex h-6 items-center gap-1 rounded-full bg-white/10 px-2.5 text-white/80 hover:bg-white/20 transition-colors"
              >
                <EyeOff size={11} />
                <span>{lang === 'en' ? 'Hide' : 'ซ่อน'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Custom Lyrics Re-Search Bar */}
        {isSearchOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchDraft.trim()) {
                setCustomSearchQuery(searchDraft.trim());
                setAltIndex(0);
                setIsSearchOpen(false);
              }
            }}
            className="flex items-center gap-1.5 rounded-2xl bg-black/55 border border-white/12 px-2.5 py-1.5 backdrop-blur-md"
          >
            <input
              type="text"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder={lang === 'en' ? 'Song title + artist...' : 'พิมพ์ชื่อเพลงหรือศิลปินที่ถูกต้อง...'}
              className="h-7 flex-1 bg-transparent text-xs text-white placeholder:text-white/40 focus:outline-none"
            />
            <button
              type="submit"
              className="h-7 rounded-full bg-white text-black px-3 text-[11px] font-semibold hover:opacity-90"
            >
              {lang === 'en' ? 'Search' : 'ค้นหา'}
            </button>
            <button
              type="button"
              onClick={() => setIsSearchOpen(false)}
              className="h-7 rounded-full px-2 text-xs text-white/60 hover:text-white"
            >
              ×
            </button>
          </form>
        )}
      </div>

      <div
        ref={containerRef}
        data-lyrics-scroll="true"
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative flex-1 min-h-0 w-full overflow-hidden px-2 sm:px-4"
        style={{
          maskImage: 'linear-gradient(to bottom, transparent 0%, black 12%, black 84%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 12%, black 84%, transparent 100%)',
          touchAction: 'none',
        }}
      >
        <div
          ref={listRef}
          className={`relative flex flex-col ${
            isTimedMode
              ? 'pt-[16vh] sm:pt-[20vh] md:pt-[22vh] pb-[55vh]'
              : 'pt-6 pb-24'
          }`}
        >
        {lyrics.lines.map((line, idx) => {
          const isCurrent = isTimedMode && idx === activeLineIdx;
          const isPast = isTimedMode && activeLineIdx >= 0 && idx < activeLineIdx;
          const distance = activeLineIdx >= 0 ? Math.abs(idx - activeLineIdx) : 1;

          const restingOpacity =
            lyrics.mode === 'plain'
              ? 0.85
              : isCurrent
              ? 1
              : isPast && line.isInstrumental
              ? 0
              : isManualScroll
              ? 0.62
              : distance === 1
              ? 0.42
              : distance === 2
              ? 0.27
              : 0.18;

          const lineScaleTransform = !isTimedMode
            ? 'translate3d(0, 0, 0) scale(1)'
            : isCurrent
            ? 'translate3d(0, 0, 0) scale(1.03)'
            : isPast
            ? 'translate3d(0, 0, 0) scale(0.97)'
            : 'translate3d(0, 0, 0) scale(0.98)';

          const topVisibleIdx = activeLineIdx >= 0 ? Math.max(0, activeLineIdx - 3) : 0;
          const focusDelayMs =
            !batterySaver && !isManualScroll && activeLineIdx >= 0
              ? Math.min(380, Math.max(0, idx - topVisibleIdx) * 55)
              : 0;

          if (line.isInstrumental) {
            return (
              <div
                key={`${idx}-${line.start}`}
                ref={(el) => {
                  if (el) rowRefs.current.set(idx, el);
                  else rowRefs.current.delete(idx);
                }}
                className="will-change-transform"
                style={{ transform: 'translate3d(0, 0px, 0)' }}
              >
                <div
                  ref={(el) => {
                    if (el) dotWrapRefs.current.set(idx, el);
                    else dotWrapRefs.current.delete(idx);
                  }}
                  data-open="0"
                  style={{
                    display: 'grid',
                    gridTemplateRows: '0fr',
                    opacity: 0,
                    transition: batterySaver
                      ? 'none'
                      : 'grid-template-rows 560ms cubic-bezier(0.4, 0, 0.2, 1), opacity 420ms cubic-bezier(0.4, 0, 0.2, 1)',
                  }}
                >
                  <div className="overflow-hidden">
                    <div className={sizeSpec.rowPad}>
                      <button
                        type="button"
                        onClick={() => {
                          if (isTimedMode) {
                            scrollLineRef.current = idx;
                            resumeAutoScroll(idx);
                            onSeek(line.start);
                          }
                        }}
                        className="w-full text-left focus:outline-none rounded-xl pl-2 pr-5 sm:pr-7 py-1"
                        style={{ pointerEvents: isPast ? 'none' : undefined }}
                      >
                        <span
                          ref={(el) => {
                            if (el) dotGroupRefs.current.set(idx, el);
                            else dotGroupRefs.current.delete(idx);
                          }}
                          className="inline-flex h-8 sm:h-9 items-center gap-2.5 origin-left will-change-[transform,opacity]"
                        >
                          {[0, 1, 2].map((dotIdx) => (
                            <span
                              key={dotIdx}
                              ref={(el) => {
                                const key = `${idx}:${dotIdx}`;
                                if (el) dotRefs.current.set(key, el);
                                else dotRefs.current.delete(key);
                              }}
                              className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-white will-change-[transform,opacity]"
                              style={{ opacity: batterySaver ? 0.65 : 0.28 }}
                            />
                          ))}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          if (line.isBackingOnly) {
            return (
              <div
                key={`${idx}-${line.start}`}
                ref={(el) => {
                  if (el) rowRefs.current.set(idx, el);
                  else rowRefs.current.delete(idx);
                }}
                className="will-change-transform"
                style={{ transform: 'translate3d(0, 0px, 0)' }}
              >
                <div
                  ref={(el) => {
                    if (el) backingOnlyWrapRefs.current.set(idx, el);
                    else backingOnlyWrapRefs.current.delete(idx);
                  }}
                  data-open={isTimedMode ? '0' : '1'}
                  style={
                    isTimedMode
                      ? {
                          display: 'grid',
                          gridTemplateRows: '0fr',
                          opacity: 0,
                          transform: 'translate3d(0, 6px, 0)',
                          transition: batterySaver
                            ? 'none'
                            : 'grid-template-rows 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease, transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }
                      : undefined
                  }
                >
                  <div className="overflow-hidden">
                    <div className={sizeSpec.rowPad}>
                      <button
                        type="button"
                        onClick={() => {
                          if (isTimedMode) {
                            scrollLineRef.current = idx;
                            resumeAutoScroll(idx);
                            onSeek(line.start);
                          }
                        }}
                        className="w-full text-left focus:outline-none rounded-xl pl-2 pr-5 sm:pr-7 py-1 will-change-[transform,opacity]"
                        style={{
                          opacity: restingOpacity,
                          transform: lineScaleTransform,
                          transformOrigin: 'left center',
                          transition: batterySaver
                            ? 'none'
                            : 'transform 1250ms cubic-bezier(0.38, 0.02, 0.15, 1), opacity 750ms cubic-bezier(0.38, 0.02, 0.15, 1)',
                          transitionDelay: `${focusDelayMs}ms`,
                        }}
                      >
                        <span
                          className={`font-display block ${sizeSpec.backingOnly} text-white/85 italic`}
                          style={{ textWrap: 'balance' }}
                        >
                          {lyrics.mode === 'word' && line.words.length > 0
                            ? renderWords(line.words, idx, 'm')
                            : preventOrphanLastWord(line.text)}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div
              key={`${idx}-${line.start}`}
              ref={(el) => {
                if (el) rowRefs.current.set(idx, el);
                else rowRefs.current.delete(idx);
              }}
              className={`will-change-transform ${sizeSpec.rowPad}`}
              style={{ transform: 'translate3d(0, 0px, 0)' }}
            >
              <button
                type="button"
                onClick={() => {
                  if (isTimedMode) {
                    scrollLineRef.current = idx;
                    resumeAutoScroll(idx);
                    onSeek(line.start);
                  }
                }}
                className="w-full text-left focus:outline-none rounded-xl pl-2 pr-5 sm:pr-7 py-1 will-change-[transform,opacity]"
                style={{
                  opacity: restingOpacity,
                  transform: lineScaleTransform,
                  transformOrigin: 'left center',
                  transition: batterySaver
                    ? 'none'
                    : 'transform 1250ms cubic-bezier(0.38, 0.02, 0.15, 1), opacity 750ms cubic-bezier(0.38, 0.02, 0.15, 1)',
                  transitionDelay: `${focusDelayMs}ms`,
                }}
              >
                <span
                  className={`font-display block ${sizeSpec.main} transition-colors duration-300 ${
                    isCurrent && lyrics.mode === 'line' ? 'text-white drop-shadow-[0_2px_12px_rgba(255,255,255,0.28)]' : 'text-white'
                  }`}
                  style={{ textWrap: 'balance' }}
                >
                  {lyrics.mode === 'word' && line.words.length > 0
                    ? renderWords(line.words, idx, 'm')
                    : preventOrphanLastWord(line.text)}
                </span>

                {karaokeMode !== 'off' && (() => {
                  const reading = getKaraokeReading(line.text, detectedLang, karaokeMode);
                  if (!reading) return null;
                  return (
                    <span
                      className="block pt-1 text-[12px] sm:text-[13px] font-medium tracking-wide text-rose-200/85"
                      style={{ textWrap: 'balance' }}
                    >
                      {reading}
                    </span>
                  );
                })()}

                {line.backingText && (
                  <div
                    ref={(el) => {
                      if (el) backingBoxRefs.current.set(idx, el);
                      else backingBoxRefs.current.delete(idx);
                    }}
                    data-open={isTimedMode ? '0' : '1'}
                    style={
                      isTimedMode
                        ? {
                            display: 'grid',
                            gridTemplateRows: '0fr',
                            opacity: 0,
                            transform: 'translate3d(0, 6px, 0)',
                            transition: batterySaver
                              ? 'none'
                              : 'grid-template-rows 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease, transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
                          }
                        : undefined
                    }
                  >
                    <div className="overflow-hidden">
                      <span
                        className={`font-display pt-1 block ${sizeSpec.backing} text-white/75`}
                        style={{ textWrap: 'balance' }}
                      >
                        {lyrics.mode === 'word' && line.backingWords && line.backingWords.length > 0
                          ? renderWords(line.backingWords, idx, 'b')
                          : preventOrphanLastWord(line.backingText)}
                      </span>
                    </div>
                  </div>
                )}

                {translationMode !== 'off' && (
                  <>
                    {(translationMode === 'en' || translationMode === 'both') && translationsEn[idx] && (
                      <span
                        className="block pt-1.5 text-[13px] sm:text-[15px] font-medium leading-snug text-white/78"
                        style={{ textWrap: 'balance' }}
                      >
                        {translationsEn[idx]}
                      </span>
                    )}
                    {(translationMode === 'th' || translationMode === 'both') && translationsTh[idx] && (
                      <span
                        className="block pt-1 text-[13px] sm:text-[15px] font-medium leading-snug text-white/78"
                        style={{ textWrap: 'balance' }}
                      >
                        {translationsTh[idx]}
                      </span>
                    )}
                  </>
                )}
              </button>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
};
