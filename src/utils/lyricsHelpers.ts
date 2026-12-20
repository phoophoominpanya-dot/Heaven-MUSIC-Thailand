export type DetectedLyricLang = 'en' | 'ko' | 'ja' | 'th' | 'other';
export type KaraokeScript = 'romaji' | 'thai';
export type TranslationTarget = 'off' | 'th' | 'en' | 'both';

const CHOSEONG_ROMAN = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h',
];
const JUNGSEONG_ROMAN = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i',
];
const JONGSEONG_ROMAN = [
  '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'l', 'l', 'l', 'l', 'l', 'l', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't',
];

const CHOSEONG_THAI = [
  'ก', 'ก', 'น', 'ด', 'ต', 'ร', 'ม', 'บ', 'ป', 'ซ', 'ซ', '', 'จ', 'จ', 'ช', 'ค', 'ท', 'พ', 'ฮ',
];
const JUNGSEONG_THAI = [
  'า', 'แอ', 'ยา', 'แย', 'ออ', 'เอ', 'ยอ', 'เย', 'โอ', 'วา', 'แว', 'เว', 'โย', 'อู', 'วอ', 'เว', 'วี', 'ยู', 'อือ', 'อึย', 'อี',
];
const JONGSEONG_THAI = [
  '', 'ก', 'ก', 'ก', 'น', 'น', 'น', 'ด', 'ล', 'ล', 'ล', 'ล', 'ล', 'ล', 'ล', 'ล', 'ม', 'บ', 'บ', 'ด', 'ด', 'ง', 'ด', 'ด', 'ก', 'ด', 'บ', 'ด',
];

export function detectLyricLanguage(
  lines: Array<string | { text?: string; isInstrumental?: boolean }>
): DetectedLyricLang {
  let ko = 0;
  let ja = 0;
  let th = 0;
  let en = 0;

  for (const line of lines) {
    const text = typeof line === 'string' ? line : line.isInstrumental ? '' : line.text || '';
    if (!text) continue;
    for (const ch of text) {
      const code = ch.charCodeAt(0);
      if ((code >= 0xac00 && code <= 0xd7a3) || (code >= 0x3130 && code <= 0x318f)) ko++;
      else if ((code >= 0x3040 && code <= 0x309f) || (code >= 0x30a0 && code <= 0x30ff)) ja += 2;
      else if (code >= 0x4e00 && code <= 0x9fff) ja++;
      else if (code >= 0x0e00 && code <= 0x0e7f) th++;
      else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) en++;
    }
  }

  if (ko >= 4 && ko >= ja) return 'ko';
  if (ja >= 4 && ja > ko) return 'ja';
  if (th >= 6 && th >= en * 0.4) return 'th';
  if (en >= 6) return 'en';
  return 'other';
}

export function hasCJKOrHangul(text: string): boolean {
  return /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(text);
}

export function romanizeKorean(text: string): string {
  const words = text.split(/(\s+)/);
  return words
    .map((segment) => {
      if (!/[\uac00-\ud7a3]/.test(segment)) return segment;
      const syllables: string[] = [];
      for (const ch of segment) {
        const code = ch.charCodeAt(0);
        if (code >= 0xac00 && code <= 0xd7a3) {
          const offset = code - 0xac00;
          const cho = Math.floor(offset / 588);
          const jung = Math.floor((offset % 588) / 28);
          const jong = offset % 28;
          syllables.push(`${CHOSEONG_ROMAN[cho]}${JUNGSEONG_ROMAN[jung]}${JONGSEONG_ROMAN[jong]}`);
        } else {
          syllables.push(ch);
        }
      }
      return syllables.join('-').replace(/-([^a-z0-9])/gi, '$1').replace(/([^a-z0-9])-/gi, '$1');
    })
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildThaiHangulSyllable(choIdx: number, jungIdx: number, jongIdx: number): string {
  const rawInit = CHOSEONG_THAI[choIdx] || '';
  const init = rawInit || 'อ';
  const isSilentInit = rawInit === '';
  const fin = JONGSEONG_THAI[jongIdx] || '';

  switch (jungIdx) {
    case 0: // a
      return fin ? `${init}ั${fin}` : `${init}า`;
    case 1: // ae
      return `แ${init}${fin}`;
    case 2: // ya
      return isSilentInit ? (fin ? `ยั${fin}` : `ยา`) : fin ? `${init}ยั${fin}` : `${init}ยา`;
    case 3: // yae
      return isSilentInit ? `แย${fin}` : `แ${init}ย${fin}`;
    case 4: // eo
      return `${init}${fin ? 'อ' : 'ออ'}${fin}`;
    case 5: // e
      return `เ${init}${fin}`;
    case 6: // yeo
      return isSilentInit ? `ยอ${fin}` : `${init}ยอ${fin}`;
    case 7: // ye
      return isSilentInit ? `เย${fin}` : `เ${init}ย${fin}`;
    case 8: // o
      return `โ${init}${fin}`;
    case 9: // wa
      return isSilentInit ? (fin ? `วั${fin}` : `วา`) : `${init}วา${fin}`;
    case 10: // wae
      return isSilentInit ? `แว${fin}` : `แ${init}ว${fin}`;
    case 11: // oe
      return `เ${init}ว${fin}`;
    case 12: // yo
      return isSilentInit ? `โย${fin}` : `โ${init}ย${fin}`;
    case 13: // u
      return `${init}ู${fin}`;
    case 14: // wo
      return isSilentInit ? `วอ${fin}` : `${init}วอ${fin}`;
    case 15: // we
      return isSilentInit ? `เว${fin}` : `เ${init}ว${fin}`;
    case 16: // wi
      return isSilentInit ? `วี${fin}` : `${init}วี${fin}`;
    case 17: // yu
      return isSilentInit ? `ยู${fin}` : `${init}ยู${fin}`;
    case 18: // eu
      return `${init}ือ${fin}`;
    case 19: // ui
      return `${init}ึย${fin}`;
    case 20: // i
      return `${init}ี${fin}`;
    default:
      return `${init}${JUNGSEONG_THAI[jungIdx] || ''}${fin}`;
  }
}

export function koreanToThaiPhonetic(text: string): string {
  const parts = text.split(/(\s+)/);
  return parts
    .map((segment) => {
      if (!/[\uac00-\ud7a3]/.test(segment)) return segment;
      const out: string[] = [];
      for (const ch of segment) {
        const code = ch.charCodeAt(0);
        if (code >= 0xac00 && code <= 0xd7a3) {
          const offset = code - 0xac00;
          const cho = Math.floor(offset / 588);
          const jung = Math.floor((offset % 588) / 28);
          const jong = offset % 28;
          out.push(buildThaiHangulSyllable(cho, jung, jong));
        } else {
          out.push(ch);
        }
      }
      return out.join('-');
    })
    .join('')
    .trim();
}

const KANA_DIGRAPHS: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', じぇ: 'je', ちぇ: 'che', しぇ: 'she',
};

const KANA_SINGLE: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', を: 'wo', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo',
  ヴ: 'vu',
};

const COMMON_KANJI_ROMAJI: Array<[string, string]> = [
  ['世界', 'sekai'], ['未来', 'mirai'], ['笑顔', 'egao'], ['明日', 'ashita'],
  ['昨日', 'kinou'], ['今日', 'kyou'], ['時間', 'jikan'], ['気持ち', 'kimochi'],
  ['言葉', 'kotoba'], ['夜空', 'yozora'], ['星空', 'hoshizora'], ['青空', 'aozora'],
  ['約束', 'yakusoku'], ['運命', 'unmei'], ['記憶', 'kioku'], ['瞬間', 'shunkan'],
  ['永遠', 'eien'], ['愛してる', 'aishiteru'], ['大好き', 'daisuki'], ['好き', 'suki'],
  ['愛', 'ai'], ['恋', 'koi'], ['夢', 'yume'], ['心', 'kokoro'],
  ['涙', 'namida'], ['空', 'sora'], ['星', 'hoshi'], ['夜', 'yoru'],
  ['光', 'hikari'], ['風', 'kaze'], ['雨', 'ame'], ['雪', 'yuki'],
  ['花', 'hana'], ['海', 'umi'], ['君', 'kimi'], ['僕', 'boku'],
  ['私', 'watashi'], ['今', 'ima'], ['時', 'toki'], ['声', 'koe'],
  ['手', 'te'], ['目', 'me'], ['月', 'tsuki'], ['太陽', 'taiyou'],
  ['歌', 'uta'], ['夏', 'natsu'], ['冬', 'fuyu'], ['春', 'haru'], ['秋', 'aki'],
];

function katakanaToHiragana(input: string): string {
  return input.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

export function romanizeJapanese(text: string): string {
  let working = text;
  for (const [kanji, reading] of COMMON_KANJI_ROMAJI) {
    if (working.includes(kanji)) {
      working = working.split(kanji).join(` ${reading} `);
    }
  }
  const hira = katakanaToHiragana(working);
  let out = '';
  let i = 0;

  while (i < hira.length) {
    const ch = hira[i];
    if (ch === 'っ' && i + 1 < hira.length) {
      const pair = hira.slice(i + 1, i + 3);
      const nextRomaji = KANA_DIGRAPHS[pair] || KANA_SINGLE[hira[i + 1]] || '';
      if (nextRomaji) {
        out += nextRomaji[0];
        i++;
        continue;
      }
    }

    if (ch === 'ー' && out.length > 0) {
      const lastChar = out[out.length - 1];
      if (/[aeiou]/.test(lastChar)) out += lastChar;
      i++;
      continue;
    }

    const pair = hira.slice(i, i + 2);
    if (KANA_DIGRAPHS[pair]) {
      out += `${KANA_DIGRAPHS[pair]} `;
      i += 2;
      continue;
    }

    if (KANA_SINGLE[ch]) {
      out += `${KANA_SINGLE[ch]} `;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out.replace(/\s+/g, ' ').trim();
}

const ROMAJI_SYLLABLE_TO_THAI: Array<[RegExp, string]> = [
  [/shya|sha/g, 'ชา'], [/shyu|shu/g, 'ชู'], [/shyo|sho/g, 'โช'], [/shi/g, 'ชิ'],
  [/cha/g, 'ชา'], [/chu/g, 'ชู'], [/cho/g, 'โช'], [/chi/g, 'จิ'],
  [/tsu/g, 'สึ'], [/kya/g, 'คยา'], [/kyu/g, 'คยู'], [/kyo/g, 'คโย'],
  [/nya/g, 'นยา'], [/nyu/g, 'นยู'], [/nyo/g, 'นโย'],
  [/hya/g, 'ฮยา'], [/hyu/g, 'ฮยู'], [/hyo/g, 'ฮโย'],
  [/mya/g, 'มยา'], [/myu/g, 'มยู'], [/myo/g, 'มโย'],
  [/rya/g, 'รยา'], [/ryu/g, 'รยู'], [/ryo/g, 'รโย'],
  [/gya/g, 'กยา'], [/gyu/g, 'กยู'], [/gyo/g, 'กโย'],
  [/ja/g, 'จา'], [/ju/g, 'จู'], [/jo/g, 'โจ'], [/ji/g, 'จิ'],
  [/ka/g, 'คา'], [/ki/g, 'คิ'], [/ku/g, 'คุ'], [/ke/g, 'เคะ'], [/ko/g, 'โคะ'],
  [/sa/g, 'ซา'], [/su/g, 'ซุ'], [/se/g, 'เซะ'], [/so/g, 'โซะ'],
  [/ta/g, 'ทา'], [/te/g, 'เทะ'], [/to/g, 'โทะ'],
  [/na/g, 'นา'], [/ni/g, 'นิ'], [/nu/g, 'นุ'], [/ne/g, 'เนะ'], [/no/g, 'โนะ'],
  [/ha/g, 'ฮา'], [/hi/g, 'ฮิ'], [/fu/g, 'ฟุ'], [/he/g, 'เฮะ'], [/ho/g, 'โฮะ'],
  [/ma/g, 'มา'], [/mi/g, 'มิ'], [/mu/g, 'มุ'], [/me/g, 'เมะ'], [/mo/g, 'โมะ'],
  [/ya/g, 'ยา'], [/yu/g, 'ยุ'], [/yo/g, 'โย'],
  [/ra/g, 'รา'], [/ri/g, 'ริ'], [/ru/g, 'รุ'], [/re/g, 'เระ'], [/ro/g, 'โระ'],
  [/wa/g, 'วา'], [/wo/g, 'โวะ'],
  [/ga/g, 'กา'], [/gi/g, 'กิ'], [/gu/g, 'กุ'], [/ge/g, 'เกะ'], [/go/g, 'โกะ'],
  [/za/g, 'ซา'], [/zu/g, 'ซุ'], [/ze/g, 'เซะ'], [/zo/g, 'โซะ'],
  [/da/g, 'ดา'], [/de/g, 'เดะ'], [/do/g, 'โดะ'],
  [/ba/g, 'บา'], [/bi/g, 'บิ'], [/bu/g, 'บุ'], [/be/g, 'เบะ'], [/bo/g, 'โบะ'],
  [/pa/g, 'พา'], [/pi/g, 'พิ'], [/pu/g, 'พุ'], [/pe/g, 'เพะ'], [/po/g, 'โพะ'],
  [/\bn\b/g, 'อึน'], [/n/g, 'น'],
  [/a/g, 'อา'], [/i/g, 'อิ'], [/u/g, 'อุ'], [/e/g, 'เอะ'], [/o/g, 'โอะ'],
];

export function japaneseToThaiPhonetic(text: string): string {
  const romaji = romanizeJapanese(text).toLowerCase();
  if (!romaji) return '';
  let thai = romaji;
  for (const [pattern, replacement] of ROMAJI_SYLLABLE_TO_THAI) {
    thai = thai.replace(pattern, replacement);
  }
  return thai.replace(/\s+/g, ' ').trim();
}

export function getKaraokeReading(
  text: string,
  lang: DetectedLyricLang,
  script: KaraokeScript = 'romaji'
): string {
  const clean = text.trim();
  if (!clean) return '';
  if (lang === 'ko' || /[\uac00-\ud7a3]/.test(clean)) {
    return script === 'thai' ? koreanToThaiPhonetic(clean) : romanizeKorean(clean);
  }
  if (lang === 'ja' || /[\u3040-\u30ff]/.test(clean)) {
    return script === 'thai' ? japaneseToThaiPhonetic(clean) : romanizeJapanese(clean);
  }
  return '';
}

const SAMPLE_TRANSLATIONS_TH: Record<string, string> = {
  "i want you to stay": 'ฉันอยากให้เธออยู่ต่อ',
  "til i'm in the grave": 'จนกว่าฉันจะจากโลกนี้ไป',
  "til i rot away, dead and buried": 'จนกว่าฉันจะสลายหายไป',
  "til i'm in the casket you carry": 'จนถึงวันที่เธอต้องแบกโลงของฉัน',
  "birds of a feather, we should stick together, i know": 'เราต่างเป็นเหมือนนกปีกเดียวกัน ควรอยู่เคียงข้างกันไว้',
  "now he's thinkin' 'bout me every night, oh": 'ตอนนี้เขากำลังคิดถึงฉันอยู่ทุกคืนเลย',
  "is it that sweet? i guess so": 'มันช่างหวานละมุนขนาดนั้นเลยเหรอ คงใช่แหละ',
  "say you can't sleep, baby, i know": 'บอกว่านอนไม่หลับใช่ไหม ที่รัก ฉันรู้ดี',
  "that's that me espresso": 'นั่นแหละตัวฉัน เอสเปรสโซที่ทำให้เธอตาสว่าง',
  "i'm super shy, super shy": 'ฉันเขินสุดๆ เลย เขินจะแย่อยู่แล้ว',
  "but wait a minute while i make you mine, make you mine": 'แต่รอสักครู่นะ ระหว่างที่ฉันกำลังทำให้เธอเป็นของฉัน',
  "you don't even know my name, do you?": 'เธอยังไม่รู้จักชื่อฉันเลยใช่ไหมล่ะ',
  "this time i want you, you, you, you": 'ครั้งนี้ฉันต้องการแค่เธอ เธอเท่านั้น',
  "like it's magnetic": 'เหมือนแรงดึงดูดแม่เหล็กเลย',
  "baby, i'm not even here": 'ที่รัก ฉันแทบไม่อยู่ตรงนี้แล้วด้วยซ้ำ',
  "아무 말도 없이 내 맘에 들어와": 'เข้ามาในใจฉันโดยไม่พูดอะไรสักคำ',
  "사랑이란 건 참 어렵지만": 'แม้ความรักจะเป็นเรื่องที่ยากเหลือเกิน',
  "너의 눈빛에 난 또 흔들려": 'เพียงสบตาเธอ ใจฉันก็หวั่นไหวอีกแล้ว',
  "오늘 밤도 네 생각뿐이야": 'คืนนี้ก็ยังมีแต่เรื่องของเธอในหัว',
};

const SAMPLE_TRANSLATIONS_EN: Record<string, string> = {
  "아무 말도 없이 내 맘에 들어와": 'Walking into my heart without a single word',
  "사랑이란 건 참 어렵지만": 'Love can be so hard to understand',
  "너의 눈빛에 난 또 흔들려": 'Your gaze makes my heart waver all over again',
  "오늘 밤도 네 생각뿐이야": 'Even tonight, all I can think about is you',
  "지금 내 기분은": 'Right now, this feeling inside me',
  "떨리는 이 순간": 'This fluttering moment between us',
  "너에게 가고 있어": 'I am making my way to you',
};

const PHRASE_GLOSSARY_EN_TH: Array<[RegExp, string]> = [
  [/\bi love you\b/gi, 'ฉันรักเธอ'],
  [/\bi miss you\b/gi, 'ฉันคิดถึงเธอ'],
  [/\bhold me close\b/gi, 'กอดฉันไว้แน่นๆ'],
  [/\bdon't let go\b/gi, 'อย่าปล่อยมือกันเลย'],
  [/\ball night\b/gi, 'ตลอดทั้งคืน'],
  [/\bevery night\b/gi, 'ทุกค่ำคืน'],
  [/\bmy heart\b/gi, 'หัวใจของฉัน'],
  [/\bin my mind\b/gi, 'ในความคิดของฉัน'],
  [/\bbaby\b/gi, 'ที่รัก'],
  [/\bforever\b/gi, 'ตลอดไป'],
];

export function fallbackTranslateLines(
  lines: string[],
  sourceLang: DetectedLyricLang,
  targetLang: 'th' | 'en'
): string[] {
  return lines.map((line) => {
    const clean = line.trim();
    if (!clean) return '';
    const key = clean.toLowerCase();

    if (targetLang === 'th') {
      if (SAMPLE_TRANSLATIONS_TH[key]) return SAMPLE_TRANSLATIONS_TH[key];
      if (sourceLang === 'en') {
        for (const [regex, th] of PHRASE_GLOSSARY_EN_TH) {
          if (regex.test(clean)) return th;
        }
      }
      return '';
    }

    if (targetLang === 'en') {
      if (SAMPLE_TRANSLATIONS_EN[clean]) return SAMPLE_TRANSLATIONS_EN[clean];
    }
    return '';
  });
}

export type LyricFontMode = 'auto' | 'modern' | 'bold' | 'serif';
export type LyricFontPreset = 'modern' | 'bold' | 'serif';

/**
 * Resolves the Apple TTML lyrics typography preset from song genre & manual override.
 * - Pop / Dance / Default -> Modern (Plus Jakarta Sans + Anuphan)
 * - Hip-Hop / Rap / Rock / Trap -> Bold (Space Grotesk + Kanit)
 * - R&B / Indie / Acoustic / Ballad -> Serif (Instrument Serif + Noto Serif Thai)
 */
export function resolveLyricFontPreset(
  genre?: string,
  mode: LyricFontMode = 'auto'
): LyricFontPreset {
  if (mode === 'modern' || mode === 'bold' || mode === 'serif') {
    return mode;
  }
  const g = (genre || '').toLowerCase();
  if (
    /\b(hip[- ]?hop|rap|trap|drill|grime|rock|metal|punk|hardcore|emo|phonk|boom\s?bap|grunge)\b/i.test(
      g
    ) ||
    /แร็พ|แร็ป|ฮิปฮอป|ร็อก|ร็อค|เมทัล/i.test(g)
  ) {
    return 'bold';
  }
  if (
    /\b(r&b|rnb|soul|indie|acoustic|ballad|folk|jazz|blues|singer[- ]?songwriter|slow|chill|ambient|lo[- ]?fi|neo[- ]?soul|alternative)\b/i.test(
      g
    ) ||
    /อาร์แอนด์บี|อินดี้|อะคูสติก|บัลลาด|โฟล์ก|แจ๊ส/i.test(g)
  ) {
    return 'serif';
  }
  return 'modern';
}

function normalizeForHeaderMatch(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\u0e00-\u0e7f\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigrams.get(bg) || 0;
    if (count > 0) {
      matches++;
      bigrams.set(bg, count - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

const CREDIT_LINE_PREFIX_RE =
  /^\s*(?:\[(?:ti|ar|al|by|au|length|offset|re|ve)\s*:[^\]]*\]|(?:by|produced\s+by|written\s+by|lyrics\s+by|composed\s+by|arranged\s+by|vocal(?:s)?\s+by|mixed\s+by|mastered\s+by|performed\s+by|music\s+by|artist|title|album)\s*[:\-]?\s+|作詞|作曲|編曲|作词|编曲|演唱|คำร้อง|ทำนอง|เรียบเรียง|ศิลปิน)/i;

/**
 * Strips leading title / artist / credit header lines from the first 1-3 lines
 * when they appear within the first 0-10 seconds of the track.
 */
export function stripLyricsMetadataHeader<
  T extends { text: string; start: number; isInstrumental?: boolean }
>(lines: T[], title?: string, artist?: string): T[] {
  if (!Array.isArray(lines) || lines.length === 0) return lines;

  const normTitle = normalizeForHeaderMatch(title || '');
  const normArtist = normalizeForHeaderMatch(artist || '');
  const artistParts = (artist || '')
    .split(/[,&x×]|\b(?:feat\.?|ft\.?|with)\b/i)
    .map((p) => normalizeForHeaderMatch(p))
    .filter((p) => p.length >= 2);
  const combinedTA = normTitle && normArtist ? `${normTitle} ${normArtist}` : '';
  const combinedAT = normTitle && normArtist ? `${normArtist} ${normTitle}` : '';

  const isMetadataLine = (text: string): boolean => {
    const raw = (text || '').trim();
    if (!raw) return false;
    if (CREDIT_LINE_PREFIX_RE.test(raw)) return true;

    const norm = normalizeForHeaderMatch(raw);
    if (!norm) return false;

    // Exact or near-match to title, artist, or "title - artist" / "artist - title"
    if (normTitle && (norm === normTitle || diceSimilarity(norm, normTitle) >= 0.84)) {
      return true;
    }
    if (normArtist && (norm === normArtist || diceSimilarity(norm, normArtist) >= 0.84)) {
      return true;
    }
    for (const part of artistParts) {
      if (norm === part || (part.length >= 4 && diceSimilarity(norm, part) >= 0.88)) {
        return true;
      }
    }
    if (
      combinedTA &&
      (norm === combinedTA ||
        norm === combinedAT ||
        diceSimilarity(norm, combinedTA) >= 0.78 ||
        diceSimilarity(norm, combinedAT) >= 0.78)
    ) {
      return true;
    }

    // Pattern like "Title - Artist" where both normalized title & primary artist appear
    if (
      raw.includes('-') ||
      raw.includes('–') ||
      raw.includes('—') ||
      raw.includes('|') ||
      raw.includes('·')
    ) {
      const hasTitle = Boolean(normTitle && norm.includes(normTitle));
      const hasArtist = Boolean(
        (normArtist && norm.includes(normArtist)) ||
          artistParts.some((p) => p.length >= 3 && norm.includes(p))
      );
      if (hasTitle && hasArtist) return true;
    }

    return false;
  };

  let inspected = 0;
  let dropCount = 0;
  for (let i = 0; i < lines.length && inspected < 3; i++) {
    const line = lines[i];
    if (line.isInstrumental) continue;
    inspected++;
    const startSec = Number.isFinite(line.start) ? line.start : 0;
    if (startSec > 10) break;
    if (isMetadataLine(line.text)) {
      dropCount = i + 1;
    } else {
      break;
    }
  }

  return dropCount > 0 ? lines.slice(dropCount) : lines;
}

