import type { AppLanguage } from '../i18n/useTranslation';
import type { TrackItem } from '../types/music';

export interface HomeHighlightCard {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  artwork: string;
  accentFrom: string;
  accentTo: string;
  tracks: TrackItem[];
}

export interface GenreMoodCard {
  id: string;
  playlistId: string;
  title: string;
  subtitle: string;
  subtitleEn?: string;
  accentFrom: string;
  accentTo: string;
  artwork: string;
  tracks: TrackItem[];
}

export interface StationCard {
  id: string;
  playlistId?: string;
  artistName?: string;
  title: string;
  subtitle: string;
  subtitleEn?: string;
  tag: string;
  artwork: string;
  tracks: TrackItem[];
}

const makeHomeTrack = (
  id: string,
  title: string,
  artist: string,
  album: string,
  duration: number,
  fallbackQuery: string,
  explicit = false
): TrackItem => ({
  id,
  title,
  artist,
  album,
  duration,
  artwork: '',
  source: 'resolve',
  fallbackQuery,
  ...(explicit ? { explicit: true } : {}),
});

export const SLEEP_CALM_TRACKS: TrackItem[] = [
  makeHomeTrack('home-calm-1', 'Glimpse of Us', 'Joji', 'SMITHEREENS', 233, 'Joji Glimpse of Us'),
  makeHomeTrack('home-calm-2', 'From The Start', 'Laufey', 'Bewitched', 169, 'Laufey From The Start'),
  makeHomeTrack('home-calm-3', 'Birds of a Feather', 'Billie Eilish', 'HIT ME HARD AND SOFT', 210, 'Billie Eilish Birds of a Feather'),
  makeHomeTrack('home-calm-4', 'Pink + White', 'Frank Ocean', 'Blonde', 184, 'Frank Ocean Pink + White', true),
  makeHomeTrack('home-calm-5', 'Snooze', 'SZA', 'SOS', 202, 'SZA Snooze', true),
];

export const HOME_GENRE_MOODS: GenreMoodCard[] = [
  {
    id: 'genre-pop',
    playlistId: 'energy',
    title: 'Pop',
    subtitle: 'ฮิตติดชาร์ตและจังหวะฟังสบายตลอดวัน',
    subtitleEn: 'Chart-topping hits and upbeat rhythms all day',
    accentFrom: '#be123c',
    accentTo: '#280814',
    artwork: '',
    tracks: [
      makeHomeTrack('hm-pop-1', 'Espresso', 'Sabrina Carpenter', 'Short n Sweet', 175, 'Sabrina Carpenter Espresso', true),
      makeHomeTrack('hm-pop-2', 'Cruel Summer', 'Taylor Swift', 'Lover', 178, 'Taylor Swift Cruel Summer'),
      makeHomeTrack('hm-pop-3', 'Blinding Lights', 'The Weeknd', 'After Hours', 200, 'The Weeknd Blinding Lights'),
    ],
  },
  {
    id: 'genre-tpop',
    playlistId: 'tpop',
    title: 'Thai Pop',
    subtitle: 'ทีป๊อปยอดนิยมและซาวด์ละมุนจากศิลปินไทย',
    subtitleEn: 'Popular Thai pop and smooth melodies from top Thai artists',
    accentFrom: '#9f1239',
    accentTo: '#1c1022',
    artwork: '',
    tracks: [
      makeHomeTrack('hm-tp-1', 'ฝนตกไหม', 'Three Man Down', 'This City Wont Be Lonely Anymore', 258, 'Three Man Down ฝนตกไหม'),
      makeHomeTrack('hm-tp-2', 'วาดไว้', 'Bowkylion', 'Lionheart', 241, 'Bowkylion วาดไว้'),
      makeHomeTrack('hm-tp-3', 'ข้างกัน (City)', 'Three Man Down', 'Single', 274, 'Three Man Down ข้างกัน'),
    ],
  },
  {
    id: 'genre-kpop',
    playlistId: 'kpop',
    title: 'K-Pop',
    subtitle: 'เพลงป๊อปเกาหลีจังหวะสดใสและโปรดักชันจัดเต็ม',
    subtitleEn: 'Vibrant Korean pop with crisp production and hooks',
    accentFrom: '#6d28d9',
    accentTo: '#150d26',
    artwork: '',
    tracks: [
      makeHomeTrack('hm-kp-1', 'Super Shy', 'NewJeans', 'Get Up', 155, 'NewJeans Super Shy'),
      makeHomeTrack('hm-kp-2', 'Magnetic', 'ILLIT', 'SUPER REAL ME', 161, 'ILLIT Magnetic'),
      makeHomeTrack('hm-kp-3', 'APT.', 'ROSE & Bruno Mars', 'Single', 170, 'ROSE Bruno Mars APT'),
    ],
  },
  {
    id: 'genre-chill',
    playlistId: 'latenight',
    title: 'Chill',
    subtitle: 'โทนอบอุ่นผ่อนคลาย สำหรับพักผ่อนและทำงาน',
    subtitleEn: 'Warm, laid-back tones for unwinding and focus',
    accentFrom: '#0f766e',
    accentTo: '#0c1820',
    artwork: '',
    tracks: SLEEP_CALM_TRACKS,
  },
  {
    id: 'genre-rnb',
    playlistId: 'rnb',
    title: 'R&B / Soul',
    subtitle: 'กรูฟนุ่มลึกและเสียงร้องละเมียดยามค่ำคืน',
    subtitleEn: 'Smooth late-night grooves and soulful vocals',
    accentFrom: '#b45309',
    accentTo: '#1e1209',
    artwork: '',
    tracks: [
      makeHomeTrack('hm-rnb-1', 'Snooze', 'SZA', 'SOS', 202, 'SZA Snooze', true),
      makeHomeTrack('hm-rnb-2', 'Best Part', 'Daniel Caesar', 'Freudian', 210, 'Daniel Caesar Best Part'),
      makeHomeTrack('hm-rnb-3', 'Die For You', 'The Weeknd', 'Starboy', 260, 'The Weeknd Die For You'),
    ],
  },
  {
    id: 'genre-phonk',
    playlistId: 'phonk',
    title: 'Phonk',
    subtitle: 'บีทเบสหนักสไตล์ไนต์ไดรฟ์และดริฟต์',
    subtitleEn: 'Heavy basslines for late-night drives and drift sessions',
    accentFrom: '#334155',
    accentTo: '#090b10',
    artwork: '',
    tracks: [
      makeHomeTrack('hm-ph-1', 'METAMORPHOSIS', 'INTERWORLD', 'Single', 143, 'INTERWORLD METAMORPHOSIS', true),
      makeHomeTrack('hm-ph-2', 'Murder In My Mind', 'Kordhell', 'Single', 145, 'Kordhell Murder In My Mind', true),
      makeHomeTrack('hm-ph-3', 'NEON BLADE', 'MoonDeity', 'Single', 265, 'MoonDeity NEON BLADE'),
    ],
  },
];

export const HOME_STATIONS: StationCard[] = [
  {
    id: 'st-latenight',
    playlistId: 'latenight',
    artistName: 'Laufey',
    title: 'Late Night Chill Radio',
    subtitle: 'แจ๊สสมัยใหม่และเพลงฟังสบายต่อเนื่องตลอดคืน',
    subtitleEn: 'Modern jazz and soothing melodies all night long',
    tag: 'Live Mix',
    artwork: '',
    tracks: SLEEP_CALM_TRACKS,
  },
  {
    id: 'st-tpop',
    playlistId: 'tpop',
    artistName: 'Three Man Down',
    title: 'T-Pop Hits Station',
    subtitle: 'เพลงไทยยอดนิยมและศิลปินแถวหน้าของไทย',
    subtitleEn: 'Top Thai hits and leading contemporary artists',
    tag: 'Station',
    artwork: '',
    tracks: HOME_GENRE_MOODS[1].tracks,
  },
  {
    id: 'st-kpop',
    playlistId: 'kpop',
    artistName: 'NewJeans',
    title: 'K-Pop Wave FM',
    subtitle: 'รวมเพลงเคป๊อปยอดฮิตฟังต่อเนื่องไม่มีสะดุด',
    subtitleEn: 'Non-stop K-Pop hits and chart favorites',
    tag: 'Top Wave',
    artwork: '',
    tracks: HOME_GENRE_MOODS[2].tracks,
  },
  {
    id: 'st-global',
    playlistId: 'energy',
    artistName: 'Sabrina Carpenter',
    title: 'Pop Replay Station',
    subtitle: 'รวมเพลงฮิตสากลที่เปิดซ้ำมากที่สุด',
    subtitleEn: 'Most replayed global pop essentials',
    tag: 'Top Mix',
    artwork: '',
    tracks: HOME_GENRE_MOODS[0].tracks,
  },
  {
    id: 'st-weeknd',
    playlistId: 'rnb',
    artistName: 'The Weeknd',
    title: 'The Weeknd & R&B Radio',
    subtitle: 'ซินธ์ป๊อปและอาร์แอนด์บียามค่ำคืน',
    subtitleEn: 'After-hours synth-pop and R&B essentials',
    tag: 'Artist Radio',
    artwork: '',
    tracks: HOME_GENRE_MOODS[4].tracks,
  },
];

export function getHomeGenreMoods(lang: AppLanguage): GenreMoodCard[] {
  return HOME_GENRE_MOODS.map((g) => ({
    ...g,
    subtitle: lang === 'en' ? g.subtitleEn || g.subtitle : g.subtitle,
  }));
}

export function getHomeStations(lang: AppLanguage): StationCard[] {
  return HOME_STATIONS.map((s) => ({
    ...s,
    subtitle: lang === 'en' ? s.subtitleEn || s.subtitle : s.subtitle,
  }));
}

export function getHomeReplaySummary(lang: AppLanguage) {
  return lang === 'en'
    ? {
        title: 'Replay 2025 · Year Highlights',
        subtitle: 'Your most-played tracks and handpicked essentials from authentic artists all year long',
      }
    : {
        title: 'Replay 2025 · ไฮไลต์ประจำปี',
        subtitle: 'รวมบทเพลงยอดนิยมที่คุณเปิดฟังบ่อยและคัดสรรพิเศษจากศิลปินตัวจริงตลอดปี',
      };
}

export const HOME_REPLAY_SUMMARY = getHomeReplaySummary('th');
