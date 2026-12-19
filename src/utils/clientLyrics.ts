import type { LyricLine, LyricsResponse, LyricWord } from '../types/music';

interface AmllIndexEntry {
  title: string;
  artists: string[];
  file: string;
}

const AMLL_INDEX_URL =
  'https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/metadata/raw-lyrics-index.jsonl';
const AMLL_RAW_BASE_URL =
  'https://raw.githubusercontent.com/Steve-xmh/amll-ttml-db/main/raw-lyrics/';
const LYRICSPLUS_API = 'https://lyricsplus.binimum.org/v2/lyrics/get';
const LRCLIB_API = 'https://lrclib.net/api/search';

let amllIndexCache: { byTitle: Map<string, AmllIndexEntry[]>; expiresAt: number } | null = null;
let amllIndexPromise: Promise<Map<string, AmllIndexEntry[]>> | null = null;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function cleanTrackTitle(raw: string): string {
  return raw
    .replace(
      /\s*[\(\[]\s*(official\s*(music\s*)?(video|audio|lyric\s*video|mv)|lyrics?|visualizer|hd|4k|hq|audio|remastered.*?|explicit|live\s*session)\s*[\)\]]/gi,
      ''
    )
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripParentheticals(raw: string): string {
  return cleanTrackTitle(raw)
    .replace(
      /\s*[\(\[]\s*(feat\.?|ft\.?|with|taylor'?s\s*version|deluxe|bonus\s*track|remaster(ed)?|from\s*[^)\]]+|single|version|explicit|clean)[^)\]]*[\)\]]/gi,
      ''
    )
    .replace(/\s+(feat\.?|ft\.?)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeForMatch(str: string): string {
  return cleanTrackTitle(str)
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function artistsShareIdentity(a: string, b: string): boolean {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const tokensA = na.split(' ').filter((w) => w.length >= 2);
  const tokensB = new Set(nb.split(' ').filter((w) => w.length >= 2));
  const overlap = tokensA.filter((w) => tokensB.has(w));
  return overlap.length >= Math.min(2, tokensA.length) && overlap.length > 0;
}

function parseTtmlTimestamp(tag: string): number {
  const clean = tag.trim();
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

function stripBackingParensWords(words: LyricWord[]): LyricWord[] {
  return words
    .map((w, idx) => {
      let t = w.text;
      if (idx === 0) t = t.replace(/^[(\uFF08]+\s*/, '');
      if (idx === words.length - 1) t = t.replace(/\s*[)\uFF09]+$/, '');
      if (/^[(\uFF08)\uFF09]+$/.test(t.trim())) t = '';
      return { ...w, text: t };
    })
    .filter((w) => w.text.length > 0);
}

function joinTokensToText(words: LyricWord[]): string {
  return words
    .map((w, i) => (w.spaceAfter !== false && i < words.length - 1 ? `${w.text} ` : w.text))
    .join('');
}

function stripRoleSpans(xml: string, roles: string[]): string {
  let out = xml;
  for (const role of roles) {
    const openRegex = new RegExp(`<span\\b[^>]*ttm:role=["']${role}["'][^>]*>`, 'i');
    while (true) {
      const m = openRegex.exec(out);
      if (!m) break;
      const start = m.index;
      let cursor = start + m[0].length;
      let depth = 1;
      while (depth > 0 && cursor < out.length) {
        const nextOpen = out.indexOf('<span', cursor);
        const nextClose = out.indexOf('</span>', cursor);
        if (nextClose === -1) {
          cursor = out.length;
          break;
        }
        if (nextOpen !== -1 && nextOpen < nextClose) {
          depth++;
          cursor = nextOpen + 5;
        } else {
          depth--;
          cursor = nextClose + 7;
        }
      }
      out = out.slice(0, start) + out.slice(cursor);
    }
  }
  return out;
}

function extractBgRoleBlock(xml: string): { mainXml: string; bgXml: string } {
  const openRegex = /<span\b[^>]*ttm:role=["']x-bg["'][^>]*>/i;
  const m = openRegex.exec(xml);
  if (!m) return { mainXml: xml, bgXml: '' };
  const start = m.index;
  const innerStart = start + m[0].length;
  let cursor = innerStart;
  let depth = 1;
  while (depth > 0 && cursor < xml.length) {
    const nextOpen = xml.indexOf('<span', cursor);
    const nextClose = xml.indexOf('</span>', cursor);
    if (nextClose === -1) {
      cursor = xml.length;
      break;
    }
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++;
      cursor = nextOpen + 5;
    } else {
      depth--;
      cursor = nextClose + 7;
    }
  }
  const innerEnd = Math.max(innerStart, cursor - 7);
  const bgXml = xml.slice(innerStart, innerEnd);
  const mainXml = xml.slice(0, start) + xml.slice(cursor);
  return { mainXml, bgXml };
}

function parseTtmlSpanTokens(fragment: string): LyricWord[] {
  const words: LyricWord[] = [];
  const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  let match: RegExpExecArray | null;
  while ((match = spanRegex.exec(fragment)) !== null) {
    const attrs = match[1];
    const beginM = attrs.match(/begin=["']([^"']+)["']/i);
    const endM = attrs.match(/end=["']([^"']+)["']/i);
    if (!beginM || !endM) continue;
    const rawInner = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''));
    const text = rawInner.trim();
    if (!text) continue;
    if (/^\s/.test(rawInner) && words.length > 0) {
      words[words.length - 1].spaceAfter = true;
    }
    const afterChar = fragment[match.index + match[0].length] || '';
    const spaceAfter = /\s$/.test(rawInner) || /^\s/.test(afterChar);
    const start = parseTtmlTimestamp(beginM[1]);
    const end = Math.max(start + 0.06, parseTtmlTimestamp(endM[1]));
    words.push({ text, start, end, spaceAfter });
  }
  return words;
}

function injectInstrumentalGaps(rawLines: LyricLine[]): LyricLine[] {
  if (!rawLines.length) return rawLines;
  const sorted = [...rawLines].sort((a, b) => a.start - b.start);
  const result: LyricLine[] = [];

  const first = sorted[0];
  if (!first.isInstrumental && first.start >= 3.0) {
    result.push({
      start: 0,
      end: first.start,
      text: '•••',
      words: [],
      isInstrumental: true,
    });
  }

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur.isInstrumental && result.length > 0 && result[result.length - 1].isInstrumental) {
      result[result.length - 1].end = Math.max(result[result.length - 1].end, cur.end);
      continue;
    }

    result.push(cur);

    if (i + 1 < sorted.length) {
      const next = sorted[i + 1];
      const gap = next.start - cur.end;
      if (!cur.isInstrumental && !next.isInstrumental && gap >= 4.5) {
        const markerStart = Math.min(cur.end + 0.18, next.start - 3.6);
        result.push({
          start: markerStart,
          end: next.start,
          text: '•••',
          words: [],
          isInstrumental: true,
        });
      }
    }
  }
  return result;
}

/**
 * Pure client-side Apple Music TTML XML parser (runs in Browser, Electron, and Capacitor WebView).
 * Extracts word-by-word timestamps, backing vocals (ttm:role="x-bg"), and strips translations/romanizations.
 */
export function parseAppleTtmlClient(ttmlXml: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let match: RegExpExecArray | null;

  while ((match = pRegex.exec(ttmlXml)) !== null) {
    const attrs = match[1];
    const beginM = attrs.match(/begin=["']([^"']+)["']/i);
    const endM = attrs.match(/end=["']([^"']+)["']/i);
    if (!beginM || !endM) continue;

    const lineStart = parseTtmlTimestamp(beginM[1]);
    let lineEnd = Math.max(lineStart + 0.3, parseTtmlTimestamp(endM[1]));

    const cleaned = stripRoleSpans(match[2], ['x-translation', 'x-roman', 'x-trans']);
    const { mainXml, bgXml } = extractBgRoleBlock(cleaned);
    const mainWords = parseTtmlSpanTokens(mainXml);
    const bgWords = bgXml ? stripBackingParensWords(parseTtmlSpanTokens(bgXml)) : [];

    if (!mainWords.length && !bgWords.length) {
      // Truly line-only TTML <p> with no word-level <span> timestamps
      const fallbackText = decodeHtmlEntities(mainXml.replace(/<[^>]+>/g, '')).trim();
      if (fallbackText) {
        lines.push({
          start: lineStart,
          end: lineEnd,
          text: fallbackText,
          words: [],
        });
      }
      continue;
    }

    if (bgWords.length) {
      const lastBgEnd = bgWords[bgWords.length - 1].end;
      if (lastBgEnd > lineEnd) lineEnd = lastBgEnd;
    }

    if (!mainWords.length && bgWords.length) {
      lines.push({
        start: lineStart,
        end: lineEnd,
        text: joinTokensToText(bgWords),
        words: bgWords,
        isBackingOnly: true,
      });
    } else {
      lines.push({
        start: lineStart,
        end: lineEnd,
        text: joinTokensToText(mainWords),
        words: mainWords,
        ...(bgWords.length
          ? {
              backingText: joinTokensToText(bgWords),
              backingWords: bgWords,
            }
          : {}),
      });
    }
  }

  lines.sort((a, b) => a.start - b.start);
  return injectInstrumentalGaps(lines);
}

async function getClientAmllIndex(fetcher: typeof fetch = fetch): Promise<Map<string, AmllIndexEntry[]>> {
  if (amllIndexCache && Date.now() < amllIndexCache.expiresAt) {
    return amllIndexCache.byTitle;
  }
  if (amllIndexPromise) return amllIndexPromise;

  amllIndexPromise = (async () => {
    try {
      const res = await fetcher(AMLL_INDEX_URL, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return new Map();
      const raw = await res.text();
      const byTitle = new Map<string, AmllIndexEntry[]>();
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line) as {
            metadata?: Array<[string, string[]]>;
            rawLyricFile?: string;
          };
          if (!parsed.rawLyricFile || !parsed.metadata) continue;
          let title = '';
          let artists: string[] = [];
          for (const [k, vals] of parsed.metadata) {
            if (k === 'musicName' && vals?.[0]) title = vals[0];
            else if (k === 'artists' && Array.isArray(vals)) artists = vals;
          }
          if (!title || !artists.length) continue;
          const key = normalizeForMatch(title);
          if (!key) continue;
          const arr = byTitle.get(key) || [];
          arr.push({ title, artists, file: parsed.rawLyricFile });
          byTitle.set(key, arr);
        } catch {
          // skip malformed line
        }
      }
      amllIndexCache = { byTitle, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
      return byTitle;
    } catch {
      return new Map();
    } finally {
      amllIndexPromise = null;
    }
  })();

  return amllIndexPromise;
}

export async function fetchAmllTtmlLyricsClient(
  title: string,
  artist: string,
  fetcher: typeof fetch = fetch
): Promise<LyricsResponse | null> {
  try {
    const cleanTitle = stripParentheticals(title) || cleanTrackTitle(title) || title;
    const index = await getClientAmllIndex(fetcher);
    const titleKey = normalizeForMatch(cleanTitle);
    const rawKey = normalizeForMatch(title);
    const candidates = index.get(titleKey) || index.get(rawKey) || [];
    if (!candidates.length) return null;

    const matched =
      candidates.find((c) => !artist || c.artists.some((a) => artistsShareIdentity(a, artist))) ||
      (candidates.length === 1 ? candidates[0] : undefined);
    if (!matched) return null;

    const res = await fetcher(`${AMLL_RAW_BASE_URL}${encodeURIComponent(matched.file)}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const xml = await res.text();
    if (!xml) return null;

    const lines = parseAppleTtmlClient(xml);
    if (!lines.length) return null;
    const hasWordTiming = lines.some((l) => !l.isInstrumental && l.words.length > 0);
    return {
      mode: hasWordTiming ? 'word' : 'line',
      source: 'Apple TTML',
      lines,
    };
  } catch {
    return null;
  }
}

export async function fetchLyricsPlusClient(
  title: string,
  artist: string,
  duration = 0,
  fetcher: typeof fetch = fetch
): Promise<LyricsResponse | null> {
  try {
    const cleanTitle = stripParentheticals(title) || cleanTrackTitle(title) || title;
    const cleanArtist = artist.split(',')[0].trim();
    const url = `${LYRICSPLUS_API}?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(
      cleanArtist
    )}${duration > 0 ? `&duration=${Math.round(duration)}` : ''}`;

    // Simple CORS GET (no custom User-Agent header so Browser/Electron/Capacitor never fails preflight)
    const res = await fetcher(url, { signal: AbortSignal.timeout(6500) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      metadata?: { source?: string; title?: string };
      lyrics?: Array<{
        time: number;
        duration: number;
        text: string;
        syllabus?: Array<{ time: number; duration: number; text: string; isBackground?: boolean }>;
      }>;
    };

    if (!data?.lyrics?.length) return null;
    const metaTitle = (data.metadata?.title || '').toLowerCase();
    const qLower = cleanTitle.toLowerCase();
    if (
      /\b(slowed|sped\s*up|nightcore|remix)\b/i.test(metaTitle) &&
      !/\b(slowed|sped\s*up|nightcore|remix)\b/i.test(qLower)
    ) {
      return null;
    }

    const lines: LyricLine[] = [];
    for (const rawLine of data.lyrics) {
      const start = (Number(rawLine.time) || 0) / 1000;
      let end = start + Math.max(0.4, (Number(rawLine.duration) || 1500) / 1000);
      const sylls = rawLine.syllabus || [];

      if (sylls.length > 0) {
        const mainWords: LyricWord[] = [];
        const bgWords: LyricWord[] = [];

        for (const s of sylls) {
          const rawS = s.text || '';
          const text = rawS.trim();
          if (!text) continue;
          const targetArr = s.isBackground ? bgWords : mainWords;
          if (/^\s/.test(rawS) && targetArr.length > 0) {
            targetArr[targetArr.length - 1].spaceAfter = true;
          }
          const sStart = (Number(s.time) || 0) / 1000;
          const sEnd = Math.max(sStart + 0.06, sStart + Math.max(80, Number(s.duration) || 150) / 1000);
          targetArr.push({
            text,
            start: sStart,
            end: sEnd,
            spaceAfter: /\s$/.test(rawS),
          });
        }

        const cleanBgWords = stripBackingParensWords(bgWords);
        if (cleanBgWords.length) {
          const maxBg = cleanBgWords[cleanBgWords.length - 1].end;
          if (maxBg > end) end = maxBg;
        }

        if (!mainWords.length && cleanBgWords.length) {
          lines.push({
            start,
            end,
            text: joinTokensToText(cleanBgWords),
            words: cleanBgWords,
            isBackingOnly: true,
          });
        } else if (mainWords.length) {
          lines.push({
            start,
            end,
            text: joinTokensToText(mainWords),
            words: mainWords,
            ...(cleanBgWords.length
              ? {
                  backingText: joinTokensToText(cleanBgWords),
                  backingWords: cleanBgWords,
                }
              : {}),
          });
        }
      } else if (rawLine.text?.trim()) {
        lines.push({
          start,
          end,
          text: rawLine.text.trim(),
          words: [],
        });
      }
    }

    if (!lines.length) return null;
    const processedLines = injectInstrumentalGaps(lines);
    const hasWordTiming = processedLines.some((l) => !l.isInstrumental && l.words.length > 0);
    return {
      mode: hasWordTiming ? 'word' : 'line',
      source: data.metadata?.source || 'Apple TTML / LyricsPlus',
      lines: processedLines,
    };
  } catch {
    return null;
  }
}

function parseLrcToLines(lrc: string): LyricLine[] {
  const rawLines = lrc.split(/\r?\n/);
  const parsed: Array<{ start: number; text: string }> = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/;

  for (const line of rawLines) {
    const m = line.match(regex);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
    const start = min * 60 + sec + Number(msStr) / 1000;
    const text = (m[4] || '').trim();
    if (text) parsed.push({ start, text });
  }

  const lines: LyricLine[] = parsed.map((entry, idx) => {
    const end =
      idx + 1 < parsed.length
        ? Math.max(entry.start + 0.5, parsed[idx + 1].start)
        : entry.start + 4;
    return {
      start: entry.start,
      end,
      text: entry.text,
      words: [],
    };
  });

  return injectInstrumentalGaps(lines);
}

export async function fetchLrclibClient(
  title: string,
  artist: string,
  fetcher: typeof fetch = fetch
): Promise<LyricsResponse | null> {
  try {
    const q = artist ? `${title} ${artist}` : title;
    const res = await fetcher(`${LRCLIB_API}?q=${encodeURIComponent(q)}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const list = (await res.json()) as Array<{
      syncedLyrics?: string;
      plainLyrics?: string;
    }>;
    const withSynced = list.find((item) => item.syncedLyrics?.trim());
    if (withSynced?.syncedLyrics) {
      return {
        mode: 'line',
        source: 'LRCLIB',
        lines: parseLrcToLines(withSynced.syncedLyrics),
        plainText: withSynced.plainLyrics || undefined,
      };
    }
    const withPlain = list.find((item) => item.plainLyrics?.trim());
    if (withPlain?.plainLyrics) {
      return {
        mode: 'plain',
        source: 'LRCLIB',
        lines: [],
        plainText: withPlain.plainLyrics,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Fetches word-by-word lyrics 100% client-side in strict priority order:
 * 1. Real Apple Music TTML (amll-ttml-db)
 * 2. LyricsPlus syllable/word-level API
 * 3. LRCLib line-by-line/plain fallback (only if no word-level timing exists)
 */
export async function fetchClientWordLyrics(
  title: string,
  artist: string,
  duration = 0,
  fetcher: typeof fetch = fetch,
  options?: { wordOnly?: boolean }
): Promise<LyricsResponse | null> {
  if (!title.trim()) return null;

  // Query Apple TTML & LyricsPlus in parallel for lowest latency and highest word-sync hit rate
  const [ttmlResult, lpResult] = await Promise.all([
    fetchAmllTtmlLyricsClient(title, artist, fetcher),
    fetchLyricsPlusClient(title, artist, duration, fetcher),
  ]);

  if (ttmlResult && ttmlResult.mode === 'word' && ttmlResult.lines.length > 0) {
    return ttmlResult;
  }
  if (lpResult && lpResult.mode === 'word' && lpResult.lines.length > 0) {
    return lpResult;
  }

  if (options?.wordOnly) return null;

  if (ttmlResult && ttmlResult.lines.length > 0) return ttmlResult;
  if (lpResult && lpResult.lines.length > 0) return lpResult;

  return fetchLrclibClient(title, artist, fetcher);
}
