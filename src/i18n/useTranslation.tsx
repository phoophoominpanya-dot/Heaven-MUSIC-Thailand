import React, { createContext, useContext } from 'react';

export type AppLanguage = 'th' | 'en';

const DICT = {
  th: {
    brand: 'Heaven Music',
    navHome: 'หน้าหลัก',
    navSearch: 'ค้นหา',
    navArtists: 'ศิลปิน',
    navLibrary: 'คลังเพลง',
    navSettings: 'ตั้งค่า',
    navAccount: 'บัญชี',
    offlineNotice: 'ออฟไลน์ — เล่นได้เฉพาะเพลงที่บันทึกไว้ในคลังเพลง → ฟัง Offline',
    homeTitle: 'หน้าหลัก',
    homeSubtitle: 'เพลย์ลิสต์คัดสรร ศิลปินตัวจริง และบรรยากาศเสียงเพลงที่เหมาะกับช่วงเวลานี้',
    featuredToday: 'แนะนำพิเศษวันนี้',
    popularToday: 'ยอดนิยมประจำวัน',
    curatedPlaylist: 'เพลย์ลิสต์คัดสรร',
    tracksUnit: 'เพลง',
    recentlyPlayed: 'เล่นล่าสุด',
    recentlyPlayedSub: 'เพลงที่คุณเปิดฟังเมื่อไม่นานมานี้',
    quickStart: 'เริ่มฟังได้ทันที',
    quickStartSub: 'เพลงฮิตจากศิลปินจริงสำหรับเริ่มต้นบรรยากาศวันนี้',
    genresTitle: 'แนวเพลงและอารมณ์',
    genresSub: 'เลือกโทนดนตรีที่ตรงกับจังหวะของคุณ',
    stationsTitle: 'สถานีวิทยุและมิกซ์สำหรับคุณ',
    stationsSub: 'ฟังต่อเนื่องตามสไตล์ที่คุณชื่นชอบ',
    artistsTitle: 'ศิลปินแนะนำ',
    artistsSub: 'ศิลปินตัวจริง — แตะเพื่อดูหน้าโปรไฟล์และคลังผลงานฉบับเต็ม',
    seeAll: 'ดูทั้งหมด',
    replayYear: 'ประจำปี 2025',
    playReplay: 'เล่น Replay Mix',
    curatedForYou: 'คัดสรรสำหรับคุณ',
    curatedForYouSub: 'แตะเพื่อเล่นทันทีหรือเพิ่มเข้าคิวผสมเพลงต่อเนื่อง',
    searchTitle: 'ค้นหา',
    searchSub: 'ค้นหาศิลปิน อัลบั้ม และเพลงออดิโอต้นฉบับ',
    searchPlaceholder: 'พิมพ์ชื่อเพลง ศิลปิน หรืออัลบั้ม...',
    artistsPageTitle: 'ศิลปิน',
    artistsPageSub: 'โปรไฟล์ศิลปินตัวจริง อัลบั้ม ซิงเกิล มิวสิกวิดีโอ และเพลงยอดนิยม',
    artistSearchPlaceholder: 'ค้นหาชื่อศิลปิน เช่น Taylor Swift, Three Man Down, NewJeans, Coldplay...',
    viewProfile: 'ดูโปรไฟล์',
    featuredArtistDay: 'ศิลปินแนะนำประจำวัน',
    openArtistPage: 'เปิดหน้าศิลปิน',
    playTopHits: 'เล่นเพลงฮิต',
    backToArtists: 'ศิลปินทั้งหมด',
    play: 'เล่น',
    playAll: 'เล่นทั้งหมด',
    shuffle: 'สุ่มเล่น',
    toolsTitle: 'เครื่องมือและรายละเอียด',
    favorite: 'ถูกใจ',
    saveOffline: 'บันทึก',
    savedOffline: 'ออฟไลน์',
    artist: 'ศิลปิน',
    addToPlaylist: 'เพิ่มเข้าเพลย์ลิสต์',
    volume: 'ระดับเสียง',
    autoMix: 'Auto-Mix Crossfade',
    batterySaver: 'ประหยัดแบตเตอรี่',
    lyricSize: 'ขนาดตัวอักษรเนื้อเพลง',
    sleepTimer: 'ตั้งเวลาหยุดเพลง',
    sleepTimerOff: 'ปิด',
    sleepTimer15: '15 นาที',
    sleepTimer30: '30 นาที',
    sleepTimer60: '60 นาที',
    sleepTimerEnd: 'จบเพลงนี้',
    themeDark: 'ธีมมืด',
    themeLight: 'ธีมสว่าง',
    settingsTitle: 'ตั้งค่า',
    settingsSub: 'ปรับแต่งระบบเสียง แอนิเมชั่น ธีม ภาษา ตัวตั้งเวลา และพื้นที่จัดเก็บข้อมูล',
    on: 'เปิด',
    off: 'ปิด',
    back: 'ย้อนกลับ',
    verifiedArtist: 'ศิลปินทางการ',
  },
  en: {
    brand: 'Heaven Music',
    navHome: 'Home',
    navSearch: 'Search',
    navArtists: 'Artists',
    navLibrary: 'Library',
    navSettings: 'Settings',
    navAccount: 'Account',
    offlineNotice: 'Offline — Only songs saved in Library → Offline are playable',
    homeTitle: 'Home',
    homeSubtitle: 'Curated playlists, authentic artists, and music matched to your moment',
    featuredToday: 'Featured Today',
    popularToday: 'Trending Now',
    curatedPlaylist: 'Curated Mix',
    tracksUnit: 'tracks',
    recentlyPlayed: 'Recently Played',
    recentlyPlayedSub: 'Songs you listened to recently',
    quickStart: 'Jump Back In',
    quickStartSub: 'Popular tracks from real artists to start your session',
    genresTitle: 'Genres & Moods',
    genresSub: 'Pick the sound that fits your rhythm',
    stationsTitle: 'Stations & Made For You',
    stationsSub: 'Continuous mixes tailored to your taste',
    artistsTitle: 'Featured Artists',
    artistsSub: 'Real artists — tap to explore full discography and profile',
    seeAll: 'See All',
    replayYear: 'Replay 2025',
    playReplay: 'Play Replay Mix',
    curatedForYou: 'Picked For You',
    curatedForYouSub: 'Tap to play right away or add to your mix queue',
    searchTitle: 'Search',
    searchSub: 'Search artists, albums, and original audio tracks',
    searchPlaceholder: 'Search songs, artists, or albums...',
    artistsPageTitle: 'Artists',
    artistsPageSub: 'Authentic artist profiles, albums, singles, music videos, and top songs',
    artistSearchPlaceholder: 'Search artists like Taylor Swift, Three Man Down, NewJeans, Coldplay...',
    viewProfile: 'View Profile',
    featuredArtistDay: 'Artist Spotlight',
    openArtistPage: 'Open Artist',
    playTopHits: 'Play Top Hits',
    backToArtists: 'All Artists',
    play: 'Play',
    playAll: 'Play All',
    shuffle: 'Shuffle',
    toolsTitle: 'Tools & Details',
    favorite: 'Favorite',
    saveOffline: 'Save',
    savedOffline: 'Offline',
    artist: 'Artist',
    addToPlaylist: 'Add to Playlist',
    volume: 'Volume',
    autoMix: 'Auto-Mix Crossfade',
    batterySaver: 'Battery Saver',
    lyricSize: 'Lyrics Text Size',
    sleepTimer: 'Sleep Timer',
    sleepTimerOff: 'Off',
    sleepTimer15: '15 min',
    sleepTimer30: '30 min',
    sleepTimer60: '60 min',
    sleepTimerEnd: 'End of track',
    themeDark: 'Dark',
    themeLight: 'Light',
    settingsTitle: 'Settings',
    settingsSub: 'Customize audio, animations, theme, language, sleep timer, and storage',
    on: 'On',
    off: 'Off',
    back: 'Back',
    verifiedArtist: 'Verified Artist',
  },
} as const;

export type TranslationKey = keyof typeof DICT.th;

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'th',
  setLang: () => {},
  t: (key) => DICT.th[key],
});

export const LanguageProvider: React.FC<{
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  children: React.ReactNode;
}> = ({ lang, onChangeLang, children }) => {
  const t = (key: TranslationKey): string => DICT[lang][key] ?? DICT.th[key];
  return (
    <LanguageContext.Provider value={{ lang, setLang: onChangeLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useI18n(): LanguageContextValue {
  return useContext(LanguageContext);
}
