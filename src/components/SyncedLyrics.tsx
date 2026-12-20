import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  EyeOff,
  Loader2,
  Mic2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type { LyricLine, LyricsResponse, LyricTextSize, LyricWord, PerformanceTier, TrackItem } from '../types/music';
import {
  detectLyricLanguage,
  fallbackTranslateLines,
  getKaraokeReading,
  hasCJKOrHangul,
  resolveLyricFontPreset,
  stripLyricsMetadataHeader,
  type DetectedLyricLang,
  type KaraokeScript,
  type LyricFontMode,
  type TranslationTarget,
} from '../utils/lyricsHelpers';
import { fetchClientWordLyrics } from '../utils/clientLyrics';
import { stepSyncOffset } from '../utils/lyricsRedesignHelpers';

export interface LyricsMetaSnapshot {
  source: string;
  mode: LyricsResponse['mode'];
  detectedLang: DetectedLyricLang;
  supportsKaraoke: boolean;
  isTranslating: boolean;
  hasDurationMismatch: boolean;
}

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
  translationMode?: TranslationTarget;
  onChangeTranslationMode?: (next: TranslationTarget) => void;
  karaokeMode?: 'off' | KaraokeScript;
  onChangeKaraokeMode?: (next: 'off' | KaraokeScript) => void;
  fontMode?: LyricFontMode;
  onChangeFontMode?: (next: LyricFontMode) => void;
  syncOffsetSec?: number;
  onChangeSyncOffsetSec?: (next: number) => void;
  altIndex?: number;
  onChangeAltIndex?: (next: number) => void;
  customSearchQuery?: string;
  onChangeCustomSearchQuery?: (next: string) => void;
  isSearchOpen?: boolean;
  onSetIsSearchOpen?: (open: boolean) => void;
  lyricsHidden?: boolean;
  onSetLyricsHidden?: (hidden: boolean) => void;
  onMetaChange?: (meta: LyricsMetaSnapshot) => void;
}

const LYRIC_SIZE_CLASSES: Record<
  LyricTextSize,
  { rowPad: string; main: string; backing: string; backingOnly: string }
> = {
  small: {
    rowPad: 'pb-3 sm:pb-3.5',
    main: 'text-[clamp(1.1rem,1.7vw,1.42rem)] font-semibold leading-[1.32] tracking-[-0.015em]',
    backing: 'text-[clamp(0.84rem,1.15vw,0.98rem)] font-medium leading-[1.34]',
    backingOnly: 'text-[clamp(0.92rem,1.35vw,1.1rem)] font-medium leading-[1.36]',
  },
  medium: {
    rowPad: 'pb-3.5 sm:pb-4.5',
    main: 'text-[clamp(1.25rem,2.05vw,1.72rem)] font-semibold leading-[1.28] tracking-[-0.018em]',
    backing: 'text-[clamp(0.92rem,1.25vw,1.08rem)] font-medium leading-[1.32]',
    backingOnly: 'text-[clamp(1rem,1.45vw,1.2rem)] font-medium leading-[1.36]',
  },
  large: {
    rowPad: 'pb-4.5 sm:pb-5.5',
    main: 'text-[clamp(1.5rem,2.5vw,2.15rem)] font-bold leading-[1.22] tracking-[-0.022em]',
    backing: 'text-[clamp(1.02rem,1.4vw,1.2rem)] font-medium leading-[1.3]',
    backingOnly: 'text-[clamp(1.12rem,1.65vw,1.36rem)] font-medium leading-[1.34]',
  },
};

const FONT_MODE_STORAGE_KEY = 'heaven_lyric_font_mode';
const FONT_CLASS_MAP = {
  modern: 'lyric-font-modern',
  bold: 'lyric-font-bold',
  serif: 'lyric-font-serif',
} as const;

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

const sanitizeBackingVocals = (
  data: LyricsResponse,
  trackTitle?: string,
  trackArtist?: string
): LyricsResponse => {
  const cleanedRaw = stripLyricsMetadataHeader(data.lines || [], trackTitle, trackArtist);
  const sanitizedLines = cleanedRaw.map((line) => {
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
  chromeVisible: _chromeVisible = true,
  performanceTier = 'high',
  lyricSize = 'medium',
  neonGlow = true,
  onSeek,
  onDetectExplicit,
  translationMode: controlledTranslationMode,
  onChangeTranslationMode,
  karaokeMode: controlledKaraokeMode,
  onChangeKaraokeMode,
  fontMode: controlledFontMode,
  onChangeFontMode,
  syncOffsetSec: controlledSyncOffsetSec,
  onChangeSyncOffsetSec,
  altIndex: controlledAltIndex,
  onChangeAltIndex,
  customSearchQuery: controlledCustomSearchQuery,
  onChangeCustomSearchQuery,
  isSearchOpen: controlledIsSearchOpen,
  onSetIsSearchOpen,
  lyricsHidden: controlledLyricsHidden,
  onSetLyricsHidden,
  onMetaChange,
}) => {
  const { lang } = useI18n();
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(-1);
  const [lockedLineIdx, setLockedLineIdx] = useState<number>(-1);
  const [isManualScroll, setIsManualScroll] = useState(false);
  const lockedLineRef = useRef(-1);

  const [innerTranslationMode, setInnerTranslationMode] = useState<TranslationTarget>('off');
  const [innerKaraokeMode, setInnerKaraokeMode] = useState<'off' | KaraokeScript>('off');
  const [innerFontMode, setInnerFontMode] = useState<LyricFontMode>(() => {
    try {
      const saved = localStorage.getItem(FONT_MODE_STORAGE_KEY);
      if (saved === 'auto' || saved === 'modern' || saved === 'bold' || saved === 'serif') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });

  const translationMode = controlledTranslationMode ?? innerTranslationMode;
  const setTranslationMode = useCallback(
    (next: TranslationTarget | ((prev: TranslationTarget) => TranslationTarget)) => {
      const resolved = typeof next === 'function' ? next(translationMode) : next;
      setInnerTranslationMode(resolved);
      onChangeTranslationMode?.(resolved);
    },
    [translationMode, onChangeTranslationMode]
  );

  const karaokeMode = controlledKaraokeMode ?? innerKaraokeMode;
  const setKaraokeMode = useCallback(
    (next: 'off' | KaraokeScript) => {
      setInnerKaraokeMode(next);
      onChangeKaraokeMode?.(next);
    },
    [onChangeKaraokeMode]
  );

  const fontMode = controlledFontMode ?? innerFontMode;
  const setFontMode = useCallback(
    (next: LyricFontMode) => {
      setInnerFontMode(next);
      onChangeFontMode?.(next);
    },
    [onChangeFontMode]
  );

  const [translationsTh, setTranslationsTh] = useState<Record<number, string>>({});
  const [translationsEn, setTranslationsEn] = useState<Record<number, string>>({});
  const [isTranslating, setIsTranslating] = useState(false);
  const translationCacheRef = useRef<Map<string, Record<number, string>>>(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(FONT_MODE_STORAGE_KEY, fontMode);
    } catch {
      // ignore storage errors
    }
  }, [fontMode]);

  const resolvedFontPreset = useMemo(
    () => resolveLyricFontPreset(track?.genre, fontMode),
    [track?.genre, fontMode]
  );
  const activeLyricFontClass = FONT_CLASS_MAP[resolvedFontPreset];

  // Sync Calibration, Source Switching & Mismatch Recovery State
  const [innerSyncOffsetSec, setInnerSyncOffsetSec] = useState<number>(0);
  const syncOffsetSec = controlledSyncOffsetSec ?? innerSyncOffsetSec;
  const setSyncOffsetSec = useCallback(
    (next: number | ((prev: number) => number)) => {
      const resolved = typeof next === 'function' ? next(syncOffsetSec) : next;
      setInnerSyncOffsetSec(resolved);
      onChangeSyncOffsetSec?.(resolved);
    },
    [syncOffsetSec, onChangeSyncOffsetSec]
  );
  const syncOffsetRef = useRef<number>(syncOffsetSec);
  syncOffsetRef.current = syncOffsetSec;

  const [innerAltIndex, setInnerAltIndex] = useState<number>(0);
  const altIndex = controlledAltIndex ?? innerAltIndex;
  const setAltIndex = useCallback(
    (next: number | ((prev: number) => number)) => {
      const resolved = typeof next === 'function' ? next(altIndex) : next;
      setInnerAltIndex(resolved);
      onChangeAltIndex?.(resolved);
    },
    [altIndex, onChangeAltIndex]
  );

  const [innerCustomSearchQuery, setInnerCustomSearchQuery] = useState<string>('');
  const customSearchQuery = controlledCustomSearchQuery ?? innerCustomSearchQuery;
  const setCustomSearchQuery = useCallback(
    (next: string) => {
      setInnerCustomSearchQuery(next);
      onChangeCustomSearchQuery?.(next);
    },
    [onChangeCustomSearchQuery]
  );

  const [searchDraft, setSearchDraft] = useState<string>('');
  const [innerIsSearchOpen, setInnerIsSearchOpen] = useState(false);
  const isSearchOpen = controlledIsSearchOpen ?? innerIsSearchOpen;
  const setIsSearchOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(isSearchOpen) : next;
      setInnerIsSearchOpen(resolved);
      onSetIsSearchOpen?.(resolved);
    },
    [isSearchOpen, onSetIsSearchOpen]
  );

  const [innerLyricsHidden, setInnerLyricsHidden] = useState(false);
  const lyricsHidden = controlledLyricsHidden ?? innerLyricsHidden;
  const setLyricsHidden = useCallback(
    (next: boolean) => {
      setInnerLyricsHidden(next);
      onSetLyricsHidden?.(next);
    },
    [onSetLyricsHidden]
  );

  const [mismatchDismissed, setMismatchDismissed] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const backingOnlyWrapRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const backingBoxRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const wordRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const lockBoxRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const lockEmojiRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const lockTextRefs = useRef<Map<number, HTMLSpanElement>>(new Map());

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

  // Account for any collapsing backing-only rows above lineIdx so the line pulls up seamlessly without overshooting
  const computeLineTargetY = useCallback(
    (lineIdx: number): number => {
      const container = containerRef.current;
      const list = listRef.current;
      const row = rowRefs.current.get(lineIdx);
      if (!container || !list || !row) return 0;

      let transientCollapsedAbove = 0;
      const lines = displayLinesRef.current;
      if (lines.length) {
        for (let j = 0; j < lineIdx; j++) {
          if (lines[j]?.isBackingOnly) {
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

  const lastTrackKeyRef = useRef(trackIdentityKey);

  // Reset per-track overrides when switching to a different track
  useEffect(() => {
    lastTrackKeyRef.current = trackIdentityKey;
    setAltIndex(0);
    setCustomSearchQuery('');
    setSearchDraft('');
    setIsSearchOpen(false);
    setLyricsHidden(false);
    setMismatchDismissed(false);
    lockedLineRef.current = -1;
    setLockedLineIdx(-1);
    const savedOffset = track?.id ? readStoredLyricOffset(track.id) : 0;
    setSyncOffsetSec(savedOffset);
    syncOffsetRef.current = savedOffset;
  }, [trackIdentityKey, track?.id]);

  // Keep per-track stored offset synchronized whenever external controls adjust syncOffsetSec
  useEffect(() => {
    if (track?.id && lastTrackKeyRef.current === trackIdentityKey) {
      writeStoredLyricOffset(track.id, stepSyncOffset(syncOffsetSec, 0, -12, 12));
    }
  }, [syncOffsetSec, track?.id, trackIdentityKey]);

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
      setLockedLineIdx(-1);
      lockedLineRef.current = -1;
      activeLineRef.current = -1;
      scrollLineRef.current = -1;
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setActiveLineIdx(-1);
    setLockedLineIdx(-1);
    lockedLineRef.current = -1;
    activeLineRef.current = -1;
    scrollLineRef.current = -1;
    wordRefs.current.clear();
    rowRefs.current.clear();
    backingOnlyWrapRefs.current.clear();
    backingBoxRefs.current.clear();
    lockBoxRefs.current.clear();
    lockEmojiRefs.current.clear();
    lockTextRefs.current.clear();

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

        const data = sanitizeBackingVocals(rawData, currentTrack.title, currentTrack.artist);
        if (!cancelled) {
          setTranslationsTh({});
          setTranslationsEn({});
          setLyrics(data);
          if (data.explicit && !currentTrack.explicit) {
            onDetectExplicitRef.current?.(currentTrack.id);
          }
        }
      } catch {
        if (!cancelled) {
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

  // Build vocal-only display lines (no dot/note rows) and attach pre-vocal / interlude wait-lock windows
  const { displayLines, waitWindows } = useMemo(() => {
    const outLines: LyricLine[] = [];
    const windows = new Map<number, { waitStart: number; unlockAt: number }>();
    const raw = lyrics?.lines || [];
    const timed = lyrics?.mode === 'word' || lyrics?.mode === 'line';

    let prevVocalEnd = 0;
    let hadInstrumentalGap = false;
    let gapStart = 0;

    for (let i = 0; i < raw.length; i++) {
      const line = raw[i];
      if (line.isInstrumental) {
        if (!hadInstrumentalGap) {
          gapStart = Math.max(prevVocalEnd, line.start);
        }
        hadInstrumentalGap = true;
        continue;
      }

      const displayIdx = outLines.length;
      if (timed && !line.isBackingOnly) {
        if (displayIdx === 0 && line.start > 0.45) {
          windows.set(displayIdx, { waitStart: 0, unlockAt: line.start });
        } else if (hadInstrumentalGap || (prevVocalEnd > 0 && line.start - prevVocalEnd >= 2.4)) {
          const wStart = hadInstrumentalGap ? Math.min(gapStart, prevVocalEnd || gapStart) : prevVocalEnd;
          if (line.start - wStart >= 1.8) {
            windows.set(displayIdx, { waitStart: wStart, unlockAt: line.start });
          }
        }
      }

      if (!line.isBackingOnly) {
        prevVocalEnd = Math.max(prevVocalEnd, line.end);
        hadInstrumentalGap = false;
      }
      outLines.push(line);
    }

    return { displayLines: outLines, waitWindows: windows };
  }, [lyrics]);

  const displayLinesRef = useRef<LyricLine[]>([]);
  displayLinesRef.current = displayLines;
  lineCountRef.current = displayLines.length;

  const waitWindowsRef = useRef<Map<number, { waitStart: number; unlockAt: number }>>(new Map());
  waitWindowsRef.current = waitWindows;

  const detectedLang: DetectedLyricLang = useMemo(() => {
    if (!displayLines.length) return 'other';
    if (lyrics?.detectedLang && lyrics.detectedLang !== 'other') {
      return lyrics.detectedLang;
    }
    return detectLyricLanguage(displayLines);
  }, [lyrics?.detectedLang, displayLines]);

  const supportsKaraoke = useMemo(() => {
    if (!displayLines.length) return false;
    if (detectedLang === 'ko' || detectedLang === 'ja') return true;
    return displayLines.some((l) => hasCJKOrHangul(l.text));
  }, [displayLines, detectedLang]);

  const hasDurationMismatchMeta = useMemo(() => {
    if (!displayLines.length) return false;
    const timed = lyrics?.mode === 'word' || lyrics?.mode === 'line';
    if (!timed) return false;
    const lastEnd = displayLines[displayLines.length - 1].end;
    const trackDur = track?.duration || audioRef.current?.duration || 0;
    return (
      trackDur > 40 &&
      lastEnd > 0 &&
      (Math.abs(lastEnd - trackDur) > 42 || lastEnd > trackDur + 18)
    );
  }, [lyrics?.mode, displayLines, track?.duration, audioRef]);

  useEffect(() => {
    onMetaChange?.({
      source: lyrics?.source || 'none',
      mode: lyrics?.mode || 'none',
      detectedLang,
      supportsKaraoke,
      isTranslating,
      hasDurationMismatch: hasDurationMismatchMeta,
    });
  }, [lyrics?.source, lyrics?.mode, detectedLang, supportsKaraoke, isTranslating, hasDurationMismatchMeta, onMetaChange]);

  // Normalize translation mode if switching to an English track from EN/EN+TH mode
  useEffect(() => {
    if (!displayLines.length) return;
    if (detectedLang === 'en') {
      if (translationMode === 'both') setTranslationMode('th');
      else if (translationMode === 'en') setTranslationMode('off');
    }
    if (!supportsKaraoke && karaokeMode !== 'off') {
      setKaraokeMode('off');
    }
  }, [displayLines.length, detectedLang, supportsKaraoke, translationMode, karaokeMode, setTranslationMode, setKaraokeMode]);

  // Fetch & cache translations cleanly on demand
  useEffect(() => {
    const currentTrack = trackRef.current;
    if (!displayLines.length || translationMode === 'off' || !currentTrack || !trackIdentityKey) return;

    const lines = displayLines;
    const targets: Array<'th' | 'en'> = [];
    if (translationMode === 'th' || translationMode === 'both') targets.push('th');
    if ((translationMode === 'en' || translationMode === 'both') && detectedLang !== 'en') {
      targets.push('en');
    }
    if (!targets.length) return;

    const vocalIndices: number[] = [];
    const vocalTexts: string[] = [];
    lines.forEach((line, idx) => {
      if (line.text.trim()) {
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
    if (!isActiveView || !displayLines.length) return;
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
    displayLines,
    lyricSize,
    isActiveView,
    translationMode,
    karaokeMode,
    translationsTh,
    translationsEn,
    computeLineTargetY,
    applyAllRowsImmediate,
  ]);

  // Word sweep + pre-vocal red lock countdown overlay + cascade scroll timing loop
  useEffect(() => {
    if (!lyrics || (lyrics.mode !== 'word' && lyrics.mode !== 'line') || !displayLines.length) return;
    if (!isVisible || !isActiveView) return;

    const lines = displayLines;
    const lockMap = waitWindows;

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
        if (line.isBackingOnly) {
          setCollapsibleOpen(backingOnlyWrapRefs.current.get(i), t >= line.start, true);
        }
        if (line.backingText) {
          const backingStart = line.backingWords?.[0]?.start ?? line.start;
          setCollapsibleOpen(backingBoxRefs.current.get(i), t >= backingStart, true);
        }
      }
    };

    const syncWaitLockOverlays = (t: number): number => {
      let currentLockedIdx = -1;
      const unlockDuration = batterySaver ? 0.15 : 0.52;

      lockMap.forEach((win, idx) => {
        const box = lockBoxRefs.current.get(idx);
        const emoji = lockEmojiRefs.current.get(idx);
        const textSpan = lockTextRefs.current.get(idx);
        const unlockEdge = win.unlockAt - 0.04;

        if (t >= win.waitStart && t < unlockEdge) {
          currentLockedIdx = idx;
          const span = Math.max(0.25, unlockEdge - win.waitStart);
          const p = clamp01((t - win.waitStart) / span);
          const easedGlow = Math.pow(p, 1.35);

          if (box) {
            box.dataset.lockState = 'locked';
            box.style.opacity = '1';
            box.style.transform = 'translate3d(0, 0, 0) scale(1)';
            box.style.boxShadow = `0 0 ${(6 + easedGlow * 14).toFixed(1)}px rgba(239, 68, 68, ${(0.18 + easedGlow * 0.38).toFixed(2)})`;
          }
          if (emoji) {
            if (emoji.textContent !== '🔒') emoji.textContent = '🔒';
            emoji.style.opacity = '1';
            emoji.style.transform = 'translate3d(0, 0, 0) rotate(-14deg) scale(1)';
          }
          if (textSpan) {
            textSpan.style.filter = 'none';
            textSpan.style.opacity = '0.84';
          }
        } else if (t >= unlockEdge && t < unlockEdge + unlockDuration) {
          const u = clamp01((t - unlockEdge) / unlockDuration);
          const fadeOut = 1 - smoothstep01((u - 0.18) / 0.82);
          const emojiFade = 1 - smoothstep01((u - 0.28) / 0.72);
          const emojiPop = 1 + 0.26 * Math.sin(u * Math.PI);

          if (box) {
            box.dataset.lockState = 'unlocking';
            box.style.opacity = fadeOut.toFixed(3);
            box.style.transform = `translate3d(0, 0, 0) scale(${(1 - 0.08 * u).toFixed(4)})`;
            box.style.boxShadow = `0 0 ${(18 * fadeOut).toFixed(1)}px rgba(239, 68, 68, ${(0.42 * fadeOut).toFixed(2)})`;
          }
          if (emoji) {
            if (emoji.textContent !== '🔓') emoji.textContent = '🔓';
            emoji.style.opacity = emojiFade.toFixed(3);
            emoji.style.transform = `translate3d(0, ${(-u * 6).toFixed(1)}px, 0) rotate(${(-14 + u * 22).toFixed(1)}deg) scale(${emojiPop.toFixed(3)})`;
          }
          if (textSpan) {
            textSpan.style.filter = 'none';
            textSpan.style.opacity = (0.84 + 0.16 * Math.min(1, u * 2.4)).toFixed(3);
          }
        } else {
          if (box && box.dataset.lockState !== 'idle') {
            box.dataset.lockState = 'idle';
            box.style.opacity = '0';
            box.style.transform = 'translate3d(0, 0, 0) scale(0.95)';
            box.style.boxShadow = 'none';
          }
          if (emoji && emoji.textContent !== '🔒') {
            emoji.textContent = '🔒';
            emoji.style.transform = 'translate3d(0, 0, 0) rotate(-14deg) scale(1)';
          }
          if (textSpan && (textSpan.style.filter !== 'none' || textSpan.style.opacity !== '1')) {
            textSpan.style.filter = 'none';
            textSpan.style.opacity = '1';
          }
        }
      });

      return currentLockedIdx;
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
      const preRollT = rawT + PRE_ROLL_SECONDS;

      // Update timestamp-gated backing vocals & Red Wait Lock Countdown Overlays
      syncDynamicReveals(t);
      const nextLockedIdx = syncWaitLockOverlays(t);
      if (nextLockedIdx !== lockedLineRef.current) {
        lockedLineRef.current = nextLockedIdx;
        setLockedLineIdx(nextLockedIdx);
      }

      const found = findLineAtTime(preRollT);
      const scrollTargetIdx = nextLockedIdx >= 0 ? nextLockedIdx : Math.max(0, found);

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
          applyLineWordState(prevLine.words, `m:${prevIdx}`, t, prevMode);
          applyLineWordState(prevLine.backingWords, `b:${prevIdx}`, t, prevMode);
        }

        if (Math.abs(found - prevIdx) > 1) {
          settledPastLines.clear();
          for (let i = 0; i < lines.length; i++) {
            const m = i < found ? 'past' : i > found ? 'future' : 'active';
            if (m !== 'active') {
              applyLineWordState(lines[i].words, `m:${i}`, t, m);
              applyLineWordState(lines[i].backingWords, `b:${i}`, t, m);
            }
          }
        }

        activeLineRef.current = found;
        setActiveLineIdx(found);
      }

      if (found >= 0) {
        const line = lines[found];
        settledPastLines.delete(found);
        if (!batterySaver && lyrics.mode === 'word') {
          applyLineWordState(line.words, `m:${found}`, t, 'active');
          applyLineWordState(line.backingWords, `b:${found}`, t, 'active');
        }

        if (!batterySaver && lyrics.mode === 'word') {
          const settleCutoff = 0.75;
          for (let back = 1; back <= 3; back++) {
            const pIdx = found - back;
            if (pIdx < 0) break;
            const pastLine = lines[pIdx];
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
  }, [lyrics, displayLines, waitWindows, isPlaying, isVisible, isActiveView, batterySaver, performanceTier, audioRef, triggerCascadeToLine]);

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

  const vocalLines = displayLines;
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

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Only surface compact Obsidian Matte mismatch alert or manual search bar when explicitly needed */}
      {((hasDurationMismatch && !mismatchDismissed) || isSearchOpen) && (
        <div className="relative z-10 flex shrink-0 flex-col gap-1.5 px-3 sm:px-5 pb-2 pt-0.5">
          {hasDurationMismatch && !mismatchDismissed && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#121215] border border-amber-400/35 px-3 py-1.5 text-[11px] text-amber-100 shadow-lg">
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
                  className="rounded-full bg-amber-400/20 px-2.5 py-0.5 font-semibold text-amber-100 hover:bg-amber-400/35 transition-colors"
                >
                  {lang === 'en' ? 'Switch Source' : 'สลับเนื้อเพลง'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSearchOpen(true);
                    setSearchDraft(track?.title || '');
                  }}
                  className="rounded-full bg-white/12 px-2.5 py-0.5 font-semibold text-white hover:bg-white/22 transition-colors"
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
              className="flex items-center gap-2 rounded-2xl bg-[#121215] border border-white/10 px-3 py-1.5 shadow-xl"
            >
              <Search size={13} className="text-white/50 shrink-0" />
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
                aria-label={lang === 'en' ? 'Close search' : 'ปิดการค้นหา'}
                className="h-7 rounded-full px-2 text-xs text-white/60 hover:text-white"
              >
                ×
              </button>
            </form>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        data-lyrics-scroll="true"
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative flex-1 min-h-0 w-full overflow-hidden px-2 sm:px-4"
        style={{
          maskImage: 'linear-gradient(to bottom, transparent 0%, black 15%, black 80%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 15%, black 80%, transparent 100%)',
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
        {displayLines.map((line, idx) => {
          const waitWin = waitWindows.get(idx);
          const isCurrent = isTimedMode && idx === activeLineIdx;
          const isLocked = isTimedMode && idx === lockedLineIdx;
          const anchorIdx = lockedLineIdx >= 0 ? lockedLineIdx : activeLineIdx;
          const isPast = isTimedMode && activeLineIdx >= 0 && idx < activeLineIdx;
          const distance = anchorIdx >= 0 ? Math.abs(idx - anchorIdx) : 1;

          const restingOpacity =
            lyrics.mode === 'plain'
              ? 0.88
              : isCurrent || isLocked
              ? 1
              : isManualScroll
              ? 0.68
              : distance === 1
              ? 0.48
              : distance === 2
              ? 0.39
              : 0.32;

          const lineScaleTransform = !isTimedMode
            ? 'translate3d(0, 0, 0) scale(1)'
            : isCurrent
            ? 'translate3d(0, 0, 0) scale(1.015)'
            : 'translate3d(0, 0, 0) scale(1)';

          const topVisibleIdx = anchorIdx >= 0 ? Math.max(0, anchorIdx - 3) : 0;
          const focusDelayMs =
            !batterySaver && !isManualScroll && anchorIdx >= 0
              ? Math.min(380, Math.max(0, idx - topVisibleIdx) * 55)
              : 0;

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
                          className={`${activeLyricFontClass} block ${sizeSpec.backingOnly} text-white/90 italic drop-shadow-[0_2px_10px_rgba(0,0,0,0.35)]`}
                          style={{ textWrap: 'pretty' }}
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
                className="relative w-full text-left focus:outline-none rounded-xl pl-2 pr-5 sm:pr-7 py-1.5 will-change-[transform,opacity]"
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
                {/* Pre-Vocal / Wait Lock Frame: Clean Transparent Red Border + Larger Tilted 🔒/🔓 */}
                {waitWin && (
                  <div
                    ref={(el) => {
                      if (el) lockBoxRefs.current.set(idx, el);
                      else lockBoxRefs.current.delete(idx);
                    }}
                    aria-hidden="true"
                    data-lock-state="idle"
                    className="pointer-events-none absolute inset-x-0 -inset-y-1 z-20 rounded-2xl border-[1.5px] border-red-500/85 bg-transparent origin-center will-change-[transform,opacity]"
                    style={{ opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.95)' }}
                  >
                    {/* Top-Right Larger Tilted Lock Emoji (🔒 -> 🔓) */}
                    <span
                      ref={(el) => {
                        if (el) lockEmojiRefs.current.set(idx, el);
                        else lockEmojiRefs.current.delete(idx);
                      }}
                      className="absolute -top-3.5 right-2.5 select-none text-[24px] sm:text-[26px] leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)] will-change-[transform,opacity]"
                      style={{ transform: 'translate3d(0, 0, 0) rotate(-14deg) scale(1)' }}
                    >
                      🔒
                    </span>
                  </div>
                )}

                <span
                  ref={(el) => {
                    if (waitWin) {
                      if (el) lockTextRefs.current.set(idx, el);
                      else lockTextRefs.current.delete(idx);
                    }
                  }}
                  className={`${activeLyricFontClass} block ${sizeSpec.main} drop-shadow-[0_1px_4px_rgba(0,0,0,0.22)] transition-[filter,opacity,color] duration-300 text-white`}
                  style={{ textWrap: 'pretty' }}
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
                        className={`${activeLyricFontClass} pt-1 block ${sizeSpec.backing} text-white/85 drop-shadow-[0_2px_10px_rgba(0,0,0,0.35)]`}
                        style={{ textWrap: 'pretty' }}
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
