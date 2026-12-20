import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import { isPackagedAuthRuntime, openAuthInExternalBrowser } from '../utils/authPlatform';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  deleteDoc,
  collection,
  serverTimestamp,
  onSnapshot,
  writeBatch,
  query,
  limit,
  type Firestore,
  type QuerySnapshot,
  type DocumentData,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
import type {
  SearchHistoryEntry,
  SuggestLessEntry,
  TrackItem,
  UserAccountProfile,
  UserPlaylist,
} from '../types/music';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export const CUSTOM_FIREBASE_CONFIG_KEY = 'heaven_custom_firebase_config_v1';
const DEVICE_ID_STORAGE_KEY = 'heaven_device_id_v1';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export interface CloudDeviceSession {
  deviceId: string;
  name: string;
  platform: string;
  browser: string;
  lastActiveAtMs: number;
  isCurrent: boolean;
}

export interface CloudLibrarySnapshot {
  profile: Partial<UserAccountProfile> | null;
  playlists: UserPlaylist[];
  favorites: TrackItem[];
  libraryTracks: TrackItem[];
  suggestLess: SuggestLessEntry[];
  searchHistory: SearchHistoryEntry[];
}

export function getCustomFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    const raw = localStorage.getItem(CUSTOM_FIREBASE_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    if (!parsed.apiKey || !parsed.projectId || !parsed.appId || !parsed.authDomain) {
      return null;
    }
    return {
      projectId: String(parsed.projectId).trim(),
      appId: String(parsed.appId).trim(),
      apiKey: String(parsed.apiKey).trim(),
      authDomain: String(parsed.authDomain).trim(),
      firestoreDatabaseId: parsed.firestoreDatabaseId ? String(parsed.firestoreDatabaseId).trim() : '(default)',
      storageBucket: parsed.storageBucket ? String(parsed.storageBucket).trim() : undefined,
      messagingSenderId: parsed.messagingSenderId ? String(parsed.messagingSenderId).trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function getActiveFirebaseConfig(): {
  config: FirebaseAppletConfig;
  isCustom: boolean;
  isConfigured: boolean;
} {
  const custom = typeof window !== 'undefined' ? getCustomFirebaseConfig() : null;
  const config = custom || (defaultFirebaseConfig as FirebaseAppletConfig);
  const isConfigured = Boolean(
    config &&
      config.apiKey &&
      config.projectId &&
      config.appId &&
      !config.apiKey.includes('TODO')
  );
  return {
    config,
    isCustom: Boolean(custom),
    isConfigured,
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedConfigSignature = '';
let connectionTested = false;

function getConfigSignature(cfg: FirebaseAppletConfig): string {
  return `${cfg.projectId}::${cfg.appId}::${cfg.firestoreDatabaseId || '(default)'}`;
}

export function getFirebaseServices(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  config: FirebaseAppletConfig;
  isCustom: boolean;
} | null {
  const { config, isCustom, isConfigured } = getActiveFirebaseConfig();
  if (!isConfigured) return null;

  const sig = getConfigSignature(config);
  if (cachedApp && cachedAuth && cachedDb && cachedConfigSignature === sig) {
    return { app: cachedApp, auth: cachedAuth, db: cachedDb, config, isCustom };
  }

  try {
    const existing = getApps().find((a) => a.name === '[DEFAULT]');
    if (existing && cachedConfigSignature && cachedConfigSignature !== sig) {
      // Best-effort cleanup when user swaps custom cloud config
      void deleteApp(existing).catch(() => {});
    }
    const app = existing && cachedConfigSignature === sig ? existing : initializeApp(config);
    const auth = getAuth(app);
    const databaseId =
      config.firestoreDatabaseId && config.firestoreDatabaseId !== '(default)'
        ? config.firestoreDatabaseId
        : undefined;
    const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);

    cachedApp = app;
    cachedAuth = auth;
    cachedDb = db;
    cachedConfigSignature = sig;

    if (!connectionTested && typeof window !== 'undefined') {
      connectionTested = true;
      void testFirestoreConnection(db);
    }

    return { app, auth, db, config, isCustom };
  } catch (err) {
    console.error('[Firebase] Initialization failed:', err);
    return null;
  }
}

export function saveCustomFirebaseConfig(config: FirebaseAppletConfig): void {
  localStorage.setItem(CUSTOM_FIREBASE_CONFIG_KEY, JSON.stringify(config));
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
  cachedConfigSignature = '';
  connectionTested = false;
}

export function resetCustomFirebaseConfig(): void {
  localStorage.removeItem(CUSTOM_FIREBASE_CONFIG_KEY);
  cachedApp = null;
  cachedAuth = null;
  cachedDb = null;
  cachedConfigSignature = '';
  connectionTested = false;
}

async function testFirestoreConnection(db: Firestore): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('[Firebase] Firestore offline or unreachable; falling back to local cache.');
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const services = getFirebaseServices();
  const user = services?.auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid,
      email: user?.email,
      emailVerified: user?.emailVerified,
      isAnonymous: user?.isAnonymous,
      tenantId: user?.tenantId,
      providerInfo:
        user?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function toFirestoreSlug(raw: string, prefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 88);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(36);
  const slug = `${cleaned || prefix}_${suffix}`.replace(/^_+|_+$/g, '').slice(0, 118);
  return /^[a-zA-Z0-9_-]+$/.test(slug) ? slug : `${prefix}_${suffix}`;
}

function isValidSlug(id: string): boolean {
  return id.length >= 1 && id.length <= 120 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function sanitizeHexColor(color?: string): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return '#f43f5e';
}

function sanitizePlaylistTracks(tracks: TrackItem[]): TrackItem[] {
  const compact: TrackItem[] = [];
  for (const t of tracks.slice(0, 500)) {
    compact.push({
      id: String(t.id || '').slice(0, 300),
      title: String(t.title || 'Untitled').slice(0, 200),
      artist: String(t.artist || 'Unknown Artist').slice(0, 160),
      album: String(t.album || '').slice(0, 160),
      duration: Number.isFinite(t.duration) ? Math.max(0, Math.min(86400, Number(t.duration))) : 0,
      artwork: String(t.artwork || '').slice(0, 600),
      source: t.source || 'resolve',
      fallbackQuery: String(t.fallbackQuery || `${t.artist || ''} ${t.title || ''}`).slice(0, 300),
      ...(typeof t.explicit === 'boolean' ? { explicit: t.explicit } : {}),
      ...(typeof t.trackNumber === 'number' ? { trackNumber: t.trackNumber } : {}),
    });
  }
  // Respect 150,000 byte tracksJson security rule limit
  while (compact.length > 0 && JSON.stringify(compact).length > 145000) {
    compact.pop();
  }
  return compact;
}

export function getOrCreateLocalDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && isValidSlug(existing)) return existing;
    const generated = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function detectDeviceMetadata(): { name: string; platform: string; browser: string } {
  if (typeof navigator === 'undefined') {
    return { name: 'Heaven Web Client', platform: 'Web', browser: 'Browser' };
  }
  const ua = navigator.userAgent || '';
  let platform = 'Web Desktop';
  if (/iPhone|iPad|iPod/i.test(ua)) platform = 'iOS / iPadOS';
  else if (/Android/i.test(ua)) platform = 'Android';
  else if (/Mac/i.test(ua)) platform = 'macOS';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  return {
    name: `${isStandalone ? 'Heaven PWA' : browser} on ${platform}`.slice(0, 100),
    platform: platform.slice(0, 40),
    browser: (isStandalone ? `${browser} PWA` : browser).slice(0, 60),
  };
}

export function onFirebaseAuthChanged(callback: (user: User | null) => void): Unsubscribe {
  const services = getFirebaseServices();
  if (!services) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(services.auth, callback);
}

export async function completeGoogleRedirectResult(): Promise<User | null> {
  const services = getFirebaseServices();
  if (!services) return null;
  try {
    const res = await getRedirectResult(services.auth);
    return res?.user || null;
  } catch {
    return null;
  }
}

export async function signInWithGooglePopup(): Promise<User> {
  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase is not configured yet. Please check Cloud Sync settings.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const proto = typeof window !== 'undefined' ? window.location.protocol : 'https:';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const isCapacitorWebView =
    proto === 'capacitor:' ||
    proto === 'ionic:' ||
    (typeof window !== 'undefined' &&
      Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()));

  // Web & Electron embedded HTTP server (`http://localhost:17841`):
  // Electron strips `Electron/` from UA across popups so standard signInWithPopup works directly.
  if (!isCapacitorWebView && (proto === 'https:' || (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1')))) {
    try {
      const cred = await signInWithPopup(services.auth, provider);
      return cred.user;
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(services.auth, provider);
        return new Promise<User>(() => {});
      }
      throw err;
    }
  }

  // Capacitor Android WebView or custom file:// origin:
  // Google blocks OAuth inside Android WebViews ("disallowed_useragent" / "This request is invalid").
  const envPublicUrl = String(
    (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL || ''
  ).trim();
  const safeExternalUrl = /^https:\/\//i.test(envPublicUrl)
    ? `${envPublicUrl.replace(/\/+$/, '')}/#/account`
    : '';

  if (safeExternalUrl) {
    const opened = await openAuthInExternalBrowser(safeExternalUrl).catch(() => false);
    if (opened) {
      throw new Error(
        'auth/external-browser-opened: Opened sign-in in your system browser. You can also continue with Email/Password or Local Account immediately.'
      );
    }
  }

  throw new Error(
    isPackagedAuthRuntime()
      ? 'auth/unsupported-origin: Google Sign-In in packaged Android/desktop WebView requires Email & Password Cloud Account below (works across all devices with zero domain restrictions).'
      : 'auth/unsupported-origin: Sign-In is unavailable on this origin.'
  );
}

export async function signInWithEmail(
  email: string,
  password: string,
  mode: 'signin' | 'signup',
  displayName?: string
): Promise<User> {
  const services = getFirebaseServices();
  if (!services) {
    throw new Error('Firebase is not configured yet. Please check Cloud Sync settings.');
  }
  if (mode === 'signup') {
    const cred = await createUserWithEmailAndPassword(services.auth, email.trim(), password);
    if (displayName?.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
    }
    return cred.user;
  }
  const cred = await signInWithEmailAndPassword(services.auth, email.trim(), password);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  const services = getFirebaseServices();
  if (!services) return;
  await signOut(services.auth);
}

export async function syncUserProfileToCloud(
  uid: string,
  profile: UserAccountProfile,
  extra?: {
    themeMode?: 'dark' | 'light';
    language?: 'th' | 'en';
    audioQuality?: 'auto' | 'high' | 'lossless';
  }
): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      uid,
      displayName: (profile.displayName || 'Heaven Listener').trim().slice(0, 80) || 'Heaven Listener',
      handle: (profile.handle || '@listener').trim().slice(0, 40),
      moodNote: (profile.moodNote || '').trim().slice(0, 200),
      accentColor: sanitizeHexColor(profile.accentColor),
      updatedAt: serverTimestamp(),
    };
    if (extra?.themeMode) payload.themeMode = extra.themeMode;
    if (extra?.language) payload.language = extra.language;
    if (extra?.audioQuality) payload.audioQuality = extra.audioQuality;
    await setDoc(doc(services.db, 'users', uid), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncPlaylistToCloud(uid: string, playlist: UserPlaylist): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const docId = isValidSlug(playlist.id) ? playlist.id : toFirestoreSlug(playlist.id, 'pl');
  const path = `users/${uid}/playlists/${docId}`;
  try {
    const compactTracks = sanitizePlaylistTracks(playlist.tracks || []);
    const ref = doc(services.db, 'users', uid, 'playlists', docId);
    let createdAt =
      Number.isInteger(playlist.createdAt) && playlist.createdAt > 0
        ? playlist.createdAt
        : Date.now();
    // Preserve immutable createdAt if document already exists remotely
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const existingCreated = existing.data()?.createdAt;
      if (typeof existingCreated === 'number' && existingCreated > 0) {
        createdAt = existingCreated;
      }
    }
    const cleanDescription = (playlist.description || '').trim().slice(0, 300);
    const updatedAtMs = Math.max(1, Math.round(playlist.updatedAt || Date.now()));
    const payload: Record<string, unknown> = {
      id: docId,
      name: (playlist.name || 'Playlist').trim().slice(0, 120) || 'Playlist',
      isPinned: Boolean(playlist.isPinned),
      trackCount: compactTracks.length,
      tracksJson: JSON.stringify(compactTracks),
      createdAt,
      updatedAtMs,
      updatedAt: serverTimestamp(),
    };
    if (cleanDescription) {
      payload.description = cleanDescription;
    } else {
      payload.description = '';
    }
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePlaylistFromCloud(uid: string, playlistId: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const docId = isValidSlug(playlistId) ? playlistId : toFirestoreSlug(playlistId, 'pl');
  const path = `users/${uid}/playlists/${docId}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'playlists', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function buildTrackDocPayload(track: TrackItem, trackKey: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: String(track.id || trackKey).slice(0, 300),
    title: String(track.title || 'Untitled').slice(0, 200),
    artist: String(track.artist || 'Unknown Artist').slice(0, 160),
    source: String(track.source || 'resolve').slice(0, 24),
    fallbackQuery: String(track.fallbackQuery || `${track.artist} ${track.title}`).slice(0, 300),
    updatedAt: serverTimestamp(),
  };
  if (track.album) payload.album = String(track.album).slice(0, 160);
  if (typeof track.duration === 'number' && Number.isFinite(track.duration)) {
    payload.duration = Math.max(0, Math.min(86400, track.duration));
  }
  if (track.artwork) payload.artwork = String(track.artwork).slice(0, 600);
  if (typeof track.explicit === 'boolean') payload.explicit = track.explicit;
  return payload;
}

export async function syncFavoriteToCloud(uid: string, track: TrackItem): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const trackKey = toFirestoreSlug(track.id, 'trk');
  const path = `users/${uid}/favorites/${trackKey}`;
  try {
    await setDoc(doc(services.db, 'users', uid, 'favorites', trackKey), buildTrackDocPayload(track, trackKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteFavoriteFromCloud(uid: string, trackId: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const trackKey = toFirestoreSlug(trackId, 'trk');
  const path = `users/${uid}/favorites/${trackKey}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'favorites', trackKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncLibraryTrackToCloud(uid: string, track: TrackItem): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const trackKey = toFirestoreSlug(track.id, 'lib');
  const path = `users/${uid}/libraryTracks/${trackKey}`;
  try {
    await setDoc(doc(services.db, 'users', uid, 'libraryTracks', trackKey), buildTrackDocPayload(track, trackKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteLibraryTrackFromCloud(uid: string, trackId: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const trackKey = toFirestoreSlug(trackId, 'lib');
  const path = `users/${uid}/libraryTracks/${trackKey}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'libraryTracks', trackKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncSuggestLessToCloud(uid: string, entry: SuggestLessEntry): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const itemKey = isValidSlug(entry.id) ? entry.id : toFirestoreSlug(entry.trackId, 'sl');
  const path = `users/${uid}/suggestLess/${itemKey}`;
  try {
    await setDoc(doc(services.db, 'users', uid, 'suggestLess', itemKey), {
      id: itemKey,
      trackId: String(entry.trackId || itemKey).slice(0, 300),
      title: String(entry.title || 'Untitled').slice(0, 200),
      artist: String(entry.artist || 'Unknown Artist').slice(0, 160),
      updatedAtMs: Math.max(1, Math.round(entry.updatedAt || Date.now())),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSuggestLessFromCloud(uid: string, idOrTrackId: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const itemKey = isValidSlug(idOrTrackId) ? idOrTrackId : toFirestoreSlug(idOrTrackId, 'sl');
  const path = `users/${uid}/suggestLess/${itemKey}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'suggestLess', itemKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncSearchHistoryEntryToCloud(
  uid: string,
  entry: SearchHistoryEntry
): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const entryId = isValidSlug(entry.id) ? entry.id : toFirestoreSlug(entry.id, 'sh');
  const path = `users/${uid}/searchHistory/${entryId}`;
  try {
    await setDoc(doc(services.db, 'users', uid, 'searchHistory', entryId), {
      id: entryId,
      query: entry.query.trim().slice(0, 120),
      updatedAtMs: Math.max(1, Math.round(entry.updatedAt || Date.now())),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSearchHistoryEntryFromCloud(
  uid: string,
  entryId: string
): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const slug = isValidSlug(entryId) ? entryId : toFirestoreSlug(entryId, 'sh');
  const path = `users/${uid}/searchHistory/${slug}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'searchHistory', slug));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function clearSearchHistoryInCloud(uid: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const path = `users/${uid}/searchHistory`;
  try {
    const snap = await getDocs(collection(services.db, 'users', uid, 'searchHistory'));
    if (snap.empty) return;
    const batch = writeBatch(services.db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function registerCurrentDevice(uid: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const deviceId = getOrCreateLocalDeviceId();
  const meta = detectDeviceMetadata();
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await setDoc(doc(services.db, 'users', uid, 'devices', deviceId), {
      deviceId,
      name: meta.name,
      platform: meta.platform,
      browser: meta.browser,
      lastActiveAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function revokeDeviceFromCloud(uid: string, deviceId: string): Promise<void> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) return;
  const path = `users/${uid}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(services.db, 'users', uid, 'devices', deviceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeToCloudDevices(
  uid: string,
  onChange: (devices: CloudDeviceSession[]) => void
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) {
    return () => {};
  }
  const currentId = getOrCreateLocalDeviceId();
  const path = `users/${uid}/devices`;
  return onSnapshot(
    collection(services.db, 'users', uid, 'devices'),
    (snap) => {
      const list: CloudDeviceSession[] = snap.docs
        .map((d) => {
          const data = d.data();
          const ts = data.lastActiveAt as Timestamp | undefined;
          const lastActiveAtMs = ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();
          return {
            deviceId: String(data.deviceId || d.id),
            name: String(data.name || 'Heaven Device'),
            platform: String(data.platform || 'Web'),
            browser: String(data.browser || 'Browser'),
            lastActiveAtMs,
            isCurrent: String(data.deviceId || d.id) === currentId,
          };
        })
        .sort((a, b) => b.lastActiveAtMs - a.lastActiveAtMs);
      onChange(list);
    },
    (err) => {
      console.warn(`[Firebase] Device listener warning at ${path}:`, err.message);
    }
  );
}

function parsePlaylistSnap(snap: QuerySnapshot<DocumentData>): UserPlaylist[] {
  return snap.docs.map((d) => {
    const data = d.data();
    let tracks: TrackItem[] = [];
    try {
      const parsed = JSON.parse(String(data.tracksJson || '[]'));
      if (Array.isArray(parsed)) tracks = parsed;
    } catch {
      tracks = [];
    }
    const ts = data.updatedAt as Timestamp | undefined;
    const updatedAt =
      typeof data.updatedAtMs === 'number' && data.updatedAtMs > 0
        ? data.updatedAtMs
        : ts && typeof ts.toMillis === 'function'
        ? ts.toMillis()
        : typeof data.createdAt === 'number'
        ? data.createdAt
        : Date.now();
    return {
      id: String(data.id || d.id),
      name: String(data.name || 'Playlist'),
      description: typeof data.description === 'string' ? data.description : '',
      tracks,
      createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
      updatedAt,
      isPinned: Boolean(data.isPinned),
    };
  });
}

function parseTrackDocsSnap(snap: QuerySnapshot<DocumentData>): TrackItem[] {
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      title: String(data.title || 'Untitled'),
      artist: String(data.artist || 'Unknown Artist'),
      album: typeof data.album === 'string' ? data.album : '',
      duration: typeof data.duration === 'number' ? data.duration : 0,
      artwork: typeof data.artwork === 'string' ? data.artwork : '',
      source: (data.source || 'resolve') as TrackItem['source'],
      fallbackQuery: String(data.fallbackQuery || `${data.artist || ''} ${data.title || ''}`),
      ...(typeof data.explicit === 'boolean' ? { explicit: data.explicit } : {}),
    };
  });
}

function parseSuggestLessSnap(snap: QuerySnapshot<DocumentData>): SuggestLessEntry[] {
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      trackId: String(data.trackId || d.id),
      title: String(data.title || 'Untitled'),
      artist: String(data.artist || 'Unknown Artist'),
      updatedAt: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : Date.now(),
    };
  });
}

function parseSearchHistorySnap(snap: QuerySnapshot<DocumentData>): SearchHistoryEntry[] {
  const list: SearchHistoryEntry[] = [];
  snap.docs.forEach((d) => {
    const data = d.data();
    if (typeof data.query === 'string' && data.query.trim()) {
      list.push({
        id: String(data.id || d.id),
        query: data.query.trim(),
        updatedAt: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : Date.now(),
      });
    }
  });
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadCloudLibrarySnapshot(uid: string): Promise<CloudLibrarySnapshot> {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) {
    return { profile: null, playlists: [], favorites: [], libraryTracks: [], suggestLess: [], searchHistory: [] };
  }

  let profile: Partial<UserAccountProfile> | null = null;
  let playlists: UserPlaylist[] = [];
  let favorites: TrackItem[] = [];
  let libraryTracks: TrackItem[] = [];
  let suggestLess: SuggestLessEntry[] = [];
  let searchHistory: SearchHistoryEntry[] = [];

  try {
    const profileSnap = await getDoc(doc(services.db, 'users', uid));
    if (profileSnap.exists()) {
      const data = profileSnap.data();
      profile = {
        displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
        handle: typeof data.handle === 'string' ? data.handle : undefined,
        moodNote: typeof data.moodNote === 'string' ? data.moodNote : undefined,
        accentColor: typeof data.accentColor === 'string' ? data.accentColor : undefined,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  try {
    const plSnap = await getDocs(query(collection(services.db, 'users', uid, 'playlists'), limit(100)));
    playlists = parsePlaylistSnap(plSnap);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/playlists`);
  }

  try {
    const favSnap = await getDocs(query(collection(services.db, 'users', uid, 'favorites'), limit(300)));
    favorites = parseTrackDocsSnap(favSnap);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/favorites`);
  }

  try {
    const libSnap = await getDocs(query(collection(services.db, 'users', uid, 'libraryTracks'), limit(300)));
    libraryTracks = parseTrackDocsSnap(libSnap);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/libraryTracks`);
  }

  try {
    const slSnap = await getDocs(query(collection(services.db, 'users', uid, 'suggestLess'), limit(200)));
    suggestLess = parseSuggestLessSnap(slSnap);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/suggestLess`);
  }

  try {
    const shSnap = await getDocs(query(collection(services.db, 'users', uid, 'searchHistory'), limit(50)));
    searchHistory = parseSearchHistorySnap(shSnap);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/searchHistory`);
  }

  return { profile, playlists, favorites, libraryTracks, suggestLess, searchHistory };
}

export interface CloudLibraryLiveCallbacks {
  onProfile?: (profile: Partial<UserAccountProfile>) => void;
  onPlaylists?: (playlists: UserPlaylist[]) => void;
  onFavorites?: (favorites: TrackItem[]) => void;
  onLibraryTracks?: (tracks: TrackItem[]) => void;
  onSuggestLess?: (entries: SuggestLessEntry[]) => void;
  onSearchHistory?: (entries: SearchHistoryEntry[]) => void;
  onError?: (err: Error) => void;
}

export function subscribeToCloudLibrary(
  uid: string,
  callbacks: CloudLibraryLiveCallbacks
): Unsubscribe {
  const services = getFirebaseServices();
  if (!services || !services.auth.currentUser || services.auth.currentUser.uid !== uid) {
    return () => {};
  }

  let initialProfileSkipped = false;
  let initialPlaylistsSkipped = false;
  let initialFavoritesSkipped = false;
  let initialLibrarySkipped = false;
  let initialSuggestLessSkipped = false;
  let initialHistorySkipped = false;

  const reportErr = (err: unknown, op: OperationType, path: string) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      if (wrapped instanceof Error) callbacks.onError?.(wrapped);
    }
  };

  const unsubProfile = onSnapshot(
    doc(services.db, 'users', uid),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!initialProfileSkipped) {
        initialProfileSkipped = true;
        return;
      }
      if (!snap.exists()) return;
      const data = snap.data();
      callbacks.onProfile?.({
        displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
        handle: typeof data.handle === 'string' ? data.handle : undefined,
        moodNote: typeof data.moodNote === 'string' ? data.moodNote : undefined,
        accentColor: typeof data.accentColor === 'string' ? data.accentColor : undefined,
      });
    },
    (err) => reportErr(err, OperationType.GET, `users/${uid}`)
  );

  const unsubPlaylists = onSnapshot(
    query(collection(services.db, 'users', uid, 'playlists'), limit(100)),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!initialPlaylistsSkipped) {
        initialPlaylistsSkipped = true;
        return;
      }
      callbacks.onPlaylists?.(parsePlaylistSnap(snap));
    },
    (err) => reportErr(err, OperationType.LIST, `users/${uid}/playlists`)
  );

  const unsubFavorites = onSnapshot(
    query(collection(services.db, 'users', uid, 'favorites'), limit(300)),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!initialFavoritesSkipped) {
        initialFavoritesSkipped = true;
        return;
      }
      callbacks.onFavorites?.(parseTrackDocsSnap(snap));
    },
    (err) => reportErr(err, OperationType.LIST, `users/${uid}/favorites`)
  );

  const unsubLibraryTracks = onSnapshot(
    query(collection(services.db, 'users', uid, 'libraryTracks'), limit(300)),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!initialLibrarySkipped) {
        initialLibrarySkipped = true;
        return;
      }
      callbacks.onLibraryTracks?.(parseTrackDocsSnap(snap));
    },
    (err) => reportErr(err, OperationType.LIST, `users/${uid}/libraryTracks`)
  );

  const unsubSuggestLess = onSnapshot(
    query(collection(services.db, 'users', uid, 'suggestLess'), limit(200)),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!initialSuggestLessSkipped) {
        initialSuggestLessSkipped = true;
        return;
      }
      callbacks.onSuggestLess?.(parseSuggestLessSnap(snap));
    },
    (err) => reportErr(err, OperationType.LIST, `users/${uid}/suggestLess`)
  );

  const unsubHistory = onSnapshot(
    query(collection(services.db, 'users', uid, 'searchHistory'), limit(50)),
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      if (!initialHistorySkipped) {
        initialHistorySkipped = true;
        return;
      }
      callbacks.onSearchHistory?.(parseSearchHistorySnap(snap));
    },
    (err) => reportErr(err, OperationType.LIST, `users/${uid}/searchHistory`)
  );

  return () => {
    unsubProfile();
    unsubPlaylists();
    unsubFavorites();
    unsubLibraryTracks();
    unsubSuggestLess();
    unsubHistory();
  };
}
