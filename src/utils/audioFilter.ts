/**
 * Shared Audio Stream Resolver helpers:
 * - Cleans song titles (strips feat., Prod., official tags, brackets)
 * - Strictly hard-rejects cover/remix/sped up/slowed/nightcore/8d/live/karaoke/เวอร์ชัน
 *   unless present in the original track title
 * - Prioritizes official YouTube Music `- Topic` channels and artist-matched channels
 */

export const STREAM_FETCH_TIMEOUT_MS = 5000;
export const STREAM_ROUND_FALLBACK_MS = 4000;

interface RejectRule {
  id: string;
  originalPattern: RegExp;
  candidatePattern: RegExp;
}

const STRICT_REJECT_RULES: RejectRule[] = [
  { id: 'remix', originalPattern: /\bremix\b|รีมิกซ์/i, candidatePattern: /\bremix(?:ed|es)?\b|รีมิกซ์/i },
  { id: 'cover', originalPattern: /\bcovers?\b|โคฟเวอร์|คัฟเวอร์/i, candidatePattern: /\bcovers?\b|โคฟเวอร์|คัฟเวอร์/i },
  { id: 'sped_up', originalPattern: /sped[\s-]*up|speed[\s-]*up/i, candidatePattern: /sped[\s-]*up|speed[\s-]*up/i },
  { id: 'slowed', originalPattern: /\bslowed\b/i, candidatePattern: /\bslowed\b/i },
  { id: 'nightcore', originalPattern: /\bnightcore\b/i, candidatePattern: /\bnightcore\b/i },
  { id: '8d', originalPattern: /\b8d\b/i, candidatePattern: /\b8d(?:\s*audio)?\b/i },
  { id: 'live', originalPattern: /\blive\b|แสดงสด/i, candidatePattern: /\blive\b|แสดงสด/i },
  { id: 'karaoke', originalPattern: /\bkaraoke\b|คาราโอเกะ/i, candidatePattern: /\bkaraoke\b|คาราโอเกะ/i },
  { id: 'version_th', originalPattern: /เวอร์ชัน|เวอร์ชั่น/i, candidatePattern: /เวอร์ชัน|เวอร์ชั่น/i },
  { id: 'one_hour', originalPattern: /\b(?:1|one|2|3|10)\s*h(?:ou)?rs?\b|\b60\s*min/i, candidatePattern: /\b(?:1|one|2|3|10)\s*h(?:ou)?rs?\b|\b60\s*min|\b1\s*ชม\./i },
];

/**
 * Strips parenthetical/bracketed credits such as (feat. ...), (Prod. ...), (Official Audio), etc.
 * Preserves core stylized names like "P6ick" or "Suriya mqt".
 */
export function cleanAudioSearchTitle(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(
      /\s*[\(\[][^)\]]*(?:feat\.?|ft\.?|ร่วมกับ|prod\.?(?:\s*by)?|produced\s*by|official\s*(?:music\s*)?(?:video|audio|lyric|mv)|lyrics?|visualizer|hd|4k|hq|audio|remaster(?:ed)?|explicit|clean|deluxe|bonus\s*track|single|taylor'?s\s*version)[^)\]]*[\)\]]/gi,
      ''
    )
    .replace(/\s*[\(\[](?:prod|by)\b[^)\]]*[\)\]]/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+(?:feat\.?|ft\.?|prod\.?(?:\s*by)?)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Hard Reject filter: returns true if a candidate result contains remix/cover/sped up/slowed/
 * nightcore/8d/live/karaoke/เวอร์ชัน when the original track title did NOT contain that keyword.
 */
export function shouldHardRejectCandidate(
  candidateTitle: string,
  originalTitle: string,
  candidateChannel = ''
): boolean {
  const cTitle = (candidateTitle || '').trim();
  const cChan = (candidateChannel || '').trim();
  const oTitle = (originalTitle || '').trim();
  if (!cTitle) return true;

  for (const rule of STRICT_REJECT_RULES) {
    if (rule.originalPattern.test(oTitle)) continue;
    if (rule.candidatePattern.test(cTitle)) return true;
    // Also reject dedicated cover/karaoke/remix channels
    if (
      (rule.id === 'cover' || rule.id === 'karaoke' || rule.id === 'nightcore' || rule.id === '8d') &&
      rule.candidatePattern.test(cChan)
    ) {
      return true;
    }
  }
  return false;
}

export function isOfficialTopicChannel(rawChannel: string): boolean {
  return /\s*-\s*Topic\s*$/i.test((rawChannel || '').trim());
}

export function stripTopicSuffix(rawChannel: string): string {
  return (rawChannel || '').replace(/\s*-\s*Topic\s*$/i, '').trim();
}

function normChannelIdentity(s: string): string {
  return stripTopicSuffix(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Priority scoring for official `- Topic` channels and artist-matching channels.
 */
export function scoreOfficialChannelPriority(rawChannel: string, targetArtist: string): number {
  let score = 0;
  const isTopic = isOfficialTopicChannel(rawChannel);
  const chanNorm = normChannelIdentity(rawChannel);
  const artistNorm = normChannelIdentity(targetArtist);

  if (isTopic) {
    score += 140;
  }

  if (artistNorm && chanNorm) {
    if (chanNorm === artistNorm) {
      score += 120;
    } else if (chanNorm.includes(artistNorm) || artistNorm.includes(chanNorm)) {
      score += 95;
    } else {
      const aTokens = artistNorm.split(' ').filter((w) => w.length >= 2);
      const cTokens = new Set(chanNorm.split(' ').filter(Boolean));
      const overlap = aTokens.filter((w) => cTokens.has(w)).length;
      if (aTokens.length > 0 && overlap / aTokens.length >= 0.6) {
        score += 70;
      }
    }
  }

  return score;
}
