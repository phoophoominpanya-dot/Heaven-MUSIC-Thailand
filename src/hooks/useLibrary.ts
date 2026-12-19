import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, getApiBaseUrl, isStaticPackagedOrigin, resolveArtworkSrc } from '../utils/apiBase';
import {
  clearSearchHistoryInCloud,
  completeGoogleRedirectResult,
  deleteFavoriteFromCloud,
  deleteLibraryTrackFromCloud,
  deletePlaylistFromCloud,
  deleteSearchHistoryEntryFromCloud,
  deleteSuggestLessFromCloud,
  getActiveFirebaseConfig,
  loadCloudLibrarySnapshot,
  onFirebaseAuthChanged,
  registerCurrentDevice,
  resetCustomFirebaseConfig,
  revokeDeviceFromCloud,
  saveCustomFirebaseConfig,
  signInWithEmail,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeToCloudDevices,
  subscribeToCloudLibrary,
  syncFavoriteToCloud,
  syncLibraryTrackToCloud,
  syncPlaylistToCloud,
  syncSearchHistoryEntryToCloud,
  syncSuggestLessToCloud,
  syncUserProfileToCloud,
  toFirestoreSlug,
  type CloudDeviceSession,
  type FirebaseAppletConfig,
} from '../lib/firebase';
import type {
  SearchHistoryEntry,
  SuggestLessEntry,
  TrackItem,
  UserAccountProfile,
  UserPlaylist,
} from '../types/music';
import {
  addSearchQuery,
  mergeSearchHistories,
  removeSearchQuery,
} from '../utils/searchHistory';

const LIBRARY_STORAGE_KEY = 'cadence_library_v3';
const SEARCH_HISTORY_KEY = 'heaven_search_history_v1';
export const OFFLINE_CACHE_NAME = 'cadence-offline-audio-v1';

interface LibraryStorageState {
  favorites: TrackItem[];
  libraryTracks: TrackItem[];
  recentlyPlayed: TrackItem[];
  playlists: UserPlaylist[];
  offlineTracks: TrackItem[];
  suggestLess: SuggestLessEntry[];
  totalPlays: number;
  account: UserAccountProfile;
}

export interface CloudUserInfo {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  provider: 'google' | 'password';
}

function getStoredLang(): 'th' | 'en' {
  try {
    return localStorage.getItem('heaven_language_v1') === 'en' ? 'en' : 'th';
  } catch {
    return 'th';
  }
}

const DEFAULT_ACCOUNT: UserAccountProfile = {
  displayName: 'Heaven Listener',
  handle: '@listener',
  moodNote: getStoredLang() === 'en' ? 'Ready for high-fidelity music all day' : 'พร้อมฟังเพลงคุณภาพสูงตลอดวัน',
  accentColor: '#f43f5e',
};

function makeSearchEntryId(query: string): string {
  return toFirestoreSlug(query.trim().toLowerCase(), 'sh');
}

function loadSearchHistory(): SearchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) {
      return [
        { id: makeSearchEntryId('Taylor Swift'), query: 'Taylor Swift', updatedAt: Date.now() - 3000 },
        { id: makeSearchEntryId('Three Man Down'), query: 'Three Man Down', updatedAt: Date.now() - 2000 },
        { id: makeSearchEntryId('The Weeknd'), query: 'The Weeknd', updatedAt: Date.now() - 1000 },
      ];
    }
    const parsed = JSON.parse(raw) as Array<string | Partial<SearchHistoryEntry>>;
    if (!Array.isArray(parsed)) return [];
    const normalized: SearchHistoryEntry[] = [];
    const seen = new Set<string>();
    parsed.forEach((item, idx) => {
      const q = typeof item === 'string' ? item.trim() : String(item?.query || '').trim();
      if (!q) return;
      const lower = q.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      normalized.push({
        id: typeof item === 'object' && item?.id ? String(item.id) : makeSearchEntryId(q),
        query: q,
        updatedAt:
          typeof item === 'object' && typeof item?.updatedAt === 'number'
            ? item.updatedAt
            : Date.now() - idx * 1000,
      });
    });
    return normalized.slice(0, 20);
  } catch {
    return [];
  }
}

function loadLibraryState(): LibraryStorageState {
  try {
    const raw = localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LibraryStorageState>;
      const mergedAccount = { ...DEFAULT_ACCOUNT, ...(parsed.account || {}) };
      if (mergedAccount.displayName === 'Cadence Listener') {
        mergedAccount.displayName = 'Heaven Listener';
      }
      return {
        favorites: parsed.favorites || [],
        libraryTracks: parsed.libraryTracks || [],
        recentlyPlayed: parsed.recentlyPlayed || [],
        playlists: parsed.playlists || [],
        offlineTracks: parsed.offlineTracks || [],
        suggestLess: parsed.suggestLess || [],
        totalPlays: parsed.totalPlays || 0,
        account: mergedAccount,
      };
    }
  } catch {
    // ignore
  }
  return {
    favorites: [],
    libraryTracks: [],
    recentlyPlayed: [],
    playlists: [
      {
        id: 'pl-favorites-mix',
        name: getStoredLang() === 'en' ? 'My Favorite Mix' : 'เพลย์ลิสต์โปรดของฉัน',
        description:
          getStoredLang() === 'en'
            ? 'Your handpicked tracks ready for any mood.'
            : 'รวมเพลงโปรดที่คุณคัดเลือกไว้ฟังได้ทุกช่วงเวลา',
        tracks: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
    offlineTracks: [],
    suggestLess: [],
    totalPlays: 0,
    account: DEFAULT_ACCOUNT,
  };
}

function mergePlaylists(localList: UserPlaylist[], remoteList: UserPlaylist[]): {
  merged: UserPlaylist[];
  localOnlyToPush: UserPlaylist[];
} {
  const byId = new Map<string, UserPlaylist>();
  const remoteIds = new Set(remoteList.map((p) => p.id));
  for (const p of remoteList) {
    byId.set(p.id, p);
  }
  const localOnlyToPush: UserPlaylist[] = [];
  for (const p of localList) {
    const existing = byId.get(p.id);
    if (!existing) {
      byId.set(p.id, p);
      if (p.tracks.length > 0 || p.id !== 'pl-favorites-mix') {
        localOnlyToPush.push(p);
      }
    } else {
      const localUpdated = p.updatedAt || p.createdAt || 0;
      const remoteUpdated = existing.updatedAt || existing.createdAt || 0;
      if (localUpdated > remoteUpdated) {
        byId.set(p.id, p);
        localOnlyToPush.push(p);
      } else if (p.tracks.length > existing.tracks.length && remoteUpdated === existing.createdAt) {
        const seenTrack = new Set(existing.tracks.map((t) => t.id));
        const combinedTracks = [...existing.tracks];
        for (const t of p.tracks) {
          if (!seenTrack.has(t.id)) {
            seenTrack.add(t.id);
            combinedTracks.push(t);
          }
        }
        const updated = {
          ...existing,
          description: existing.description || p.description || '',
          tracks: combinedTracks,
          updatedAt: Date.now(),
        };
        byId.set(p.id, updated);
        localOnlyToPush.push(updated);
      }
    }
  }
  const merged = Array.from(byId.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (merged.length === 0 && remoteIds.size === 0) {
    return { merged: localList, localOnlyToPush: [] };
  }
  return { merged, localOnlyToPush };
}

function mergeTrackLists(localList: TrackItem[], remoteList: TrackItem[]): {
  merged: TrackItem[];
  localOnlyToPush: TrackItem[];
} {
  const byId = new Map<string, TrackItem>();
  for (const t of remoteList) byId.set(t.id, t);
  const localOnlyToPush: TrackItem[] = [];
  for (const t of localList) {
    if (!byId.has(t.id)) {
      byId.set(t.id, t);
      localOnlyToPush.push(t);
    }
  }
  return { merged: Array.from(byId.values()), localOnlyToPush };
}

function mergeSuggestLess(localList: SuggestLessEntry[], remoteList: SuggestLessEntry[]): {
  merged: SuggestLessEntry[];
  localOnlyToPush: SuggestLessEntry[];
} {
  const byId = new Map<string, SuggestLessEntry>();
  for (const s of remoteList) byId.set(s.trackId, s);
  const localOnlyToPush: SuggestLessEntry[] = [];
  for (const s of localList) {
    if (!byId.has(s.trackId)) {
      byId.set(s.trackId, s);
      localOnlyToPush.push(s);
    }
  }
  return {
    merged: Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt),
    localOnlyToPush,
  };
}

export function buildAudioProxyUrl(track: TrackItem): string {
  if (isStaticPackagedOrigin() && !getApiBaseUrl()) {
    const win = typeof window !== 'undefined' ? (window as Window & { heavenDesktop?: unknown }) : null;
    if (!win?.heavenDesktop && track.streamUrl && /^https:\/\//i.test(track.streamUrl)) {
      return track.streamUrl;
    }
  }
  return apiUrl(
    `/api/audio-proxy?id=${encodeURIComponent(track.id)}&q=${encodeURIComponent(
      track.fallbackQuery || `${track.artist} ${track.title}`
    )}`
  );
}

export function useLibrary() {
  const [state, setState] = useState<LibraryStorageState>(() => loadLibraryState());
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>(() => loadSearchHistory());
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());

  // Firebase Cloud Sync State
  const [cloudUser, setCloudUser] = useState<CloudUserInfo | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<number | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudDevices, setCloudDevices] = useState<CloudDeviceSession[]>([]);
  const [cloudConfigInfo, setCloudConfigInfo] = useState(() => getActiveFirebaseConfig());

  const stateRef = useRef(state);
  stateRef.current = state;
  const searchHistoryRef = useRef(searchHistory);
  searchHistoryRef.current = searchHistory;
  const cloudUserRef = useRef(cloudUser);
  cloudUserRef.current = cloudUser;

  useEffect(() => {
    try {
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota
    }
  }, [state]);

  useEffect(() => {
    try {
      localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(searchHistory));
    } catch {
      // ignore storage quota
    }
  }, [searchHistory]);

  const hydrateFromCloud = useCallback(async (uid: string, fallbackDisplayName?: string | null) => {
    setCloudSyncing(true);
    setCloudError(null);
    try {
      await registerCurrentDevice(uid).catch(() => {});
      const remote = await loadCloudLibrarySnapshot(uid);

      const localSnap = stateRef.current;
      const localHistory = searchHistoryRef.current;

      const { merged: mergedPlaylists, localOnlyToPush: pushPlaylists } = mergePlaylists(
        localSnap.playlists,
        remote.playlists
      );
      const { merged: mergedFavorites, localOnlyToPush: pushFavorites } = mergeTrackLists(
        localSnap.favorites,
        remote.favorites
      );
      const { merged: mergedLibrary, localOnlyToPush: pushLibrary } = mergeTrackLists(
        localSnap.libraryTracks,
        remote.libraryTracks
      );
      const { merged: mergedSuggestLess, localOnlyToPush: pushSuggestLess } = mergeSuggestLess(
        localSnap.suggestLess,
        remote.suggestLess
      );

      const mergedHistoryRaw = mergeSearchHistories(localHistory, remote.searchHistory);
      const mergedHistory: SearchHistoryEntry[] = mergedHistoryRaw.map((h) => {
        const matched =
          remote.searchHistory.find((r) => r.query.toLowerCase() === h.query.toLowerCase()) ||
          localHistory.find((l) => l.query.toLowerCase() === h.query.toLowerCase());
        return {
          id: matched?.id || makeSearchEntryId(h.query),
          query: h.query,
          updatedAt: h.updatedAt,
        };
      });

      const mergedAccount: UserAccountProfile = {
        ...localSnap.account,
        ...(remote.profile || {}),
        displayName:
          remote.profile?.displayName ||
          (localSnap.account.displayName === 'Heaven Listener' && fallbackDisplayName
            ? fallbackDisplayName
            : localSnap.account.displayName),
      };

      setState((prev) => ({
        ...prev,
        playlists: mergedPlaylists,
        favorites: mergedFavorites,
        libraryTracks: mergedLibrary,
        suggestLess: mergedSuggestLess,
        account: mergedAccount,
      }));
      setSearchHistory(mergedHistory);

      // Push local-only data up so devices match
      await Promise.all([
        !remote.profile ? syncUserProfileToCloud(uid, mergedAccount).catch(() => {}) : Promise.resolve(),
        ...pushPlaylists.map((pl) => syncPlaylistToCloud(uid, pl).catch(() => {})),
        ...pushFavorites.map((fav) => syncFavoriteToCloud(uid, fav).catch(() => {})),
        ...pushLibrary.map((lib) => syncLibraryTrackToCloud(uid, lib).catch(() => {})),
        ...pushSuggestLess.map((sl) => syncSuggestLessToCloud(uid, sl).catch(() => {})),
        ...mergedHistory
          .filter(
            (item) =>
              !remote.searchHistory.some(
                (r) => r.query.toLowerCase() === item.query.toLowerCase()
              )
          )
          .slice(0, 10)
          .map((item) => syncSearchHistoryEntryToCloud(uid, item).catch(() => {})),
      ]);

      setCloudLastSyncedAt(Date.now());
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : getStoredLang() === 'en'
          ? 'Unable to sync cloud data'
          : 'ไม่สามารถซิงก์ข้อมูลคลาวด์ได้';
      setCloudError(msg);
    } finally {
      setCloudSyncing(false);
    }
  }, []);

  const authSubTriggerRef = useRef(0);
  const [authListenerNonce, setAuthListenerNonce] = useState(0);

  // Listen to Firebase Auth state, connected devices, AND real-time cloud library sync across devices
  useEffect(() => {
    let unsubDevices: (() => void) | null = null;
    let unsubLiveLibrary: (() => void) | null = null;

    const unsubAuth = onFirebaseAuthChanged((fbUser) => {
      if (unsubDevices) {
        unsubDevices();
        unsubDevices = null;
      }
      if (unsubLiveLibrary) {
        unsubLiveLibrary();
        unsubLiveLibrary = null;
      }

      if (!fbUser) {
        setCloudUser(null);
        setCloudDevices([]);
        return;
      }

      const isGoogle = fbUser.providerData.some((p) => p.providerId === 'google.com');
      setCloudUser({
        uid: fbUser.uid,
        email: fbUser.email,
        displayName: fbUser.displayName,
        photoURL: fbUser.photoURL,
        provider: isGoogle ? 'google' : 'password',
      });

      unsubDevices = subscribeToCloudDevices(fbUser.uid, (devices) => {
        setCloudDevices(devices);
      });

      void hydrateFromCloud(fbUser.uid, fbUser.displayName || fbUser.email?.split('@')[0]).then(() => {
        if (cloudUserRef.current?.uid !== fbUser.uid) return;
        unsubLiveLibrary = subscribeToCloudLibrary(fbUser.uid, {
          onProfile: (remoteProfile) => {
            setState((prev) => ({
              ...prev,
              account: { ...prev.account, ...remoteProfile },
            }));
            setCloudLastSyncedAt(Date.now());
          },
          onPlaylists: (remotePlaylists) => {
            setState((prev) => ({
              ...prev,
              playlists: [...remotePlaylists].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            }));
            setCloudLastSyncedAt(Date.now());
          },
          onFavorites: (remoteFavs) => {
            setState((prev) => ({
              ...prev,
              favorites: remoteFavs,
            }));
            setCloudLastSyncedAt(Date.now());
          },
          onLibraryTracks: (remoteLibTracks) => {
            setState((prev) => ({
              ...prev,
              libraryTracks: remoteLibTracks,
            }));
            setCloudLastSyncedAt(Date.now());
          },
          onSuggestLess: (remoteSuggestLess) => {
            setState((prev) => ({
              ...prev,
              suggestLess: [...remoteSuggestLess].sort((a, b) => b.updatedAt - a.updatedAt),
            }));
            setCloudLastSyncedAt(Date.now());
          },
          onSearchHistory: (remoteHistory) => {
            setSearchHistory(remoteHistory);
            setCloudLastSyncedAt(Date.now());
          },
        });
      });
    });

    return () => {
      unsubAuth();
      if (unsubDevices) unsubDevices();
      if (unsubLiveLibrary) unsubLiveLibrary();
    };
  }, [hydrateFromCloud, authListenerNonce]);

  useEffect(() => {
    void completeGoogleRedirectResult().catch(() => {});
  }, []);

  const signInGoogle = useCallback(async () => {
    setCloudLoading(true);
    setCloudError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed';
      setCloudError(msg);
      throw err;
    } finally {
      setCloudLoading(false);
    }
  }, []);

  const signInWithEmailCloud = useCallback(
    async (email: string, password: string, mode: 'signin' | 'signup', displayName?: string) => {
      setCloudLoading(true);
      setCloudError(null);
      try {
        await signInWithEmail(email, password, mode, displayName);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Email authentication failed';
        setCloudError(msg);
        throw err;
      } finally {
        setCloudLoading(false);
      }
    },
    []
  );

  const signOutCloud = useCallback(async () => {
    setCloudLoading(true);
    setCloudError(null);
    try {
      await signOutFirebase();
    } finally {
      setCloudLoading(false);
    }
  }, []);

  const forceCloudSync = useCallback(async () => {
    const user = cloudUserRef.current;
    if (!user) return;
    await hydrateFromCloud(user.uid, user.displayName);
    setCloudSyncing(true);
    try {
      const snap = stateRef.current;
      await Promise.all([
        syncUserProfileToCloud(user.uid, snap.account).catch(() => {}),
        ...snap.playlists.map((pl) => syncPlaylistToCloud(user.uid, pl).catch(() => {})),
        ...snap.libraryTracks.map((tr) => syncLibraryTrackToCloud(user.uid, tr).catch(() => {})),
        ...snap.suggestLess.map((sl) => syncSuggestLessToCloud(user.uid, sl).catch(() => {})),
      ]);
      setCloudLastSyncedAt(Date.now());
    } finally {
      setCloudSyncing(false);
    }
  }, [hydrateFromCloud]);

  const revokeCloudDevice = useCallback(async (deviceId: string) => {
    const user = cloudUserRef.current;
    if (!user) return;
    setCloudDevices((prev) => prev.filter((d) => d.deviceId !== deviceId));
    await revokeDeviceFromCloud(user.uid, deviceId).catch(() => {});
  }, []);

  const saveCustomCloudConfig = useCallback((config: FirebaseAppletConfig) => {
    saveCustomFirebaseConfig(config);
    setCloudConfigInfo(getActiveFirebaseConfig());
    authSubTriggerRef.current += 1;
    setAuthListenerNonce(authSubTriggerRef.current);
  }, []);

  const resetCloudConfig = useCallback(() => {
    resetCustomFirebaseConfig();
    setCloudConfigInfo(getActiveFirebaseConfig());
    authSubTriggerRef.current += 1;
    setAuthListenerNonce(authSubTriggerRef.current);
  }, []);

  const isFavorite = useCallback(
    (trackId: string) => state.favorites.some((t) => t.id === trackId),
    [state.favorites]
  );

  const isInLibrary = useCallback(
    (trackId: string) => state.libraryTracks.some((t) => t.id === trackId),
    [state.libraryTracks]
  );

  const isOfflineSaved = useCallback(
    (trackId: string) => state.offlineTracks.some((t) => t.id === trackId),
    [state.offlineTracks]
  );

  const isSuggestedLess = useCallback(
    (track: TrackItem) => {
      const targetId = track.id;
      const artistNorm = (track.artist || '').trim().toLowerCase();
      return state.suggestLess.some(
        (entry) =>
          entry.trackId === targetId ||
          (artistNorm && entry.artist.trim().toLowerCase() === artistNorm)
      );
    },
    [state.suggestLess]
  );

  const toggleFavorite = useCallback((track: TrackItem) => {
    const exists = stateRef.current.favorites.some((t) => t.id === track.id);
    setState((prev) => {
      const already = prev.favorites.some((t) => t.id === track.id);
      const favorites = already
        ? prev.favorites.filter((t) => t.id !== track.id)
        : [track, ...prev.favorites];
      return { ...prev, favorites };
    });

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      if (exists) {
        void deleteFavoriteFromCloud(uid, track.id).catch(() => {});
      } else {
        void syncFavoriteToCloud(uid, track).catch(() => {});
      }
    }
    return !exists;
  }, []);

  const toggleLibraryTrack = useCallback((track: TrackItem) => {
    const exists = stateRef.current.libraryTracks.some((t) => t.id === track.id);
    setState((prev) => {
      const already = prev.libraryTracks.some((t) => t.id === track.id);
      const libraryTracks = already
        ? prev.libraryTracks.filter((t) => t.id !== track.id)
        : [track, ...prev.libraryTracks];
      return { ...prev, libraryTracks };
    });

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      if (exists) {
        void deleteLibraryTrackFromCloud(uid, track.id).catch(() => {});
      } else {
        void syncLibraryTrackToCloud(uid, track).catch(() => {});
      }
    }
    return !exists;
  }, []);

  const toggleSuggestLess = useCallback((track: TrackItem) => {
    const existing = stateRef.current.suggestLess.find((s) => s.trackId === track.id);
    const now = Date.now();
    const newEntry: SuggestLessEntry = {
      id: toFirestoreSlug(track.id, 'sl'),
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      updatedAt: now,
    };

    setState((prev) => ({
      ...prev,
      suggestLess: existing
        ? prev.suggestLess.filter((s) => s.trackId !== track.id)
        : [newEntry, ...prev.suggestLess.filter((s) => s.trackId !== track.id)],
    }));

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      if (existing) {
        void deleteSuggestLessFromCloud(uid, existing.id || track.id).catch(() => {});
      } else {
        void syncSuggestLessToCloud(uid, newEntry).catch(() => {});
      }
    }
    return !existing;
  }, []);

  const removeSuggestLess = useCallback((idOrTrackId: string) => {
    const target = stateRef.current.suggestLess.find(
      (s) => s.id === idOrTrackId || s.trackId === idOrTrackId
    );
    setState((prev) => ({
      ...prev,
      suggestLess: prev.suggestLess.filter(
        (s) => s.id !== idOrTrackId && s.trackId !== idOrTrackId
      ),
    }));
    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void deleteSuggestLessFromCloud(uid, target?.id || idOrTrackId).catch(() => {});
    }
  }, []);

  const recordRecentlyPlayed = useCallback((track: TrackItem) => {
    setState((prev) => {
      const filtered = prev.recentlyPlayed.filter((t) => t.id !== track.id);
      return {
        ...prev,
        recentlyPlayed: [track, ...filtered].slice(0, 20),
        totalPlays: prev.totalPlays + 1,
      };
    });
  }, []);

  const clearRecentlyPlayed = useCallback(() => {
    setState((prev) => ({
      ...prev,
      recentlyPlayed: [],
    }));
  }, []);

  const updateAccount = useCallback((patch: Partial<UserAccountProfile>) => {
    let nextProfile: UserAccountProfile = { ...stateRef.current.account, ...patch };
    setState((prev) => {
      nextProfile = { ...prev.account, ...patch };
      return {
        ...prev,
        account: nextProfile,
      };
    });

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void syncUserProfileToCloud(uid, nextProfile).catch(() => {});
    }
  }, []);

  const createPlaylist = useCallback(
    (name: string, initialTrack?: TrackItem, description?: string): UserPlaylist | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const now = Date.now();
      const newPl: UserPlaylist = {
        id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed.slice(0, 120),
        description: (description || '').trim().slice(0, 300),
        tracks: initialTrack ? [initialTrack] : [],
        createdAt: now,
        updatedAt: now,
      };
      setState((prev) => ({
        ...prev,
        playlists: [newPl, ...prev.playlists],
      }));

      const uid = cloudUserRef.current?.uid;
      if (uid) {
        void syncPlaylistToCloud(uid, newPl).catch(() => {});
      }
      return newPl;
    },
    []
  );

  const updatePlaylist = useCallback(
    (playlistId: string, patch: { name?: string; description?: string; isPinned?: boolean }) => {
      const target = stateRef.current.playlists.find((pl) => pl.id === playlistId);
      if (!target) return;

      const updated: UserPlaylist = {
        ...target,
        ...(typeof patch.name === 'string' && patch.name.trim()
          ? { name: patch.name.trim().slice(0, 120) }
          : {}),
        ...(typeof patch.description === 'string'
          ? { description: patch.description.trim().slice(0, 300) }
          : {}),
        ...(typeof patch.isPinned === 'boolean' ? { isPinned: patch.isPinned } : {}),
        updatedAt: Date.now(),
      };

      setState((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => (pl.id === playlistId ? updated : pl)),
      }));

      const uid = cloudUserRef.current?.uid;
      if (uid) {
        void syncPlaylistToCloud(uid, updated).catch(() => {});
      }
    },
    []
  );

  const importPlaylist = useCallback((name: string, tracks: TrackItem[]): UserPlaylist | null => {
    const trimmed = name.trim() || (getStoredLang() === 'en' ? 'Imported Playlist' : 'เพลย์ลิสต์นำเข้า');
    if (!tracks.length) return null;
    const seen = new Set<string>();
    const uniqueTracks: TrackItem[] = [];
    for (const t of tracks) {
      const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueTracks.push(t);
    }
    const now = Date.now();
    const newPl: UserPlaylist = {
      id: `pl-import-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed.slice(0, 120),
      description: '',
      tracks: uniqueTracks,
      createdAt: now,
      updatedAt: now,
    };
    setState((prev) => ({
      ...prev,
      playlists: [newPl, ...prev.playlists],
    }));

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void syncPlaylistToCloud(uid, newPl).catch(() => {});
    }
    return newPl;
  }, []);

  const deletePlaylist = useCallback((playlistId: string) => {
    setState((prev) => ({
      ...prev,
      playlists: prev.playlists.filter((p) => p.id !== playlistId),
    }));

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void deletePlaylistFromCloud(uid, playlistId).catch(() => {});
    }
  }, []);

  const addTrackToPlaylist = useCallback((playlistId: string, track: TrackItem): boolean => {
    const target = stateRef.current.playlists.find((pl) => pl.id === playlistId);
    if (!target || target.tracks.some((t) => t.id === track.id)) return false;

    const updatedPlaylist: UserPlaylist = {
      ...target,
      tracks: [...target.tracks, track],
      updatedAt: Date.now(),
    };

    setState((prev) => ({
      ...prev,
      playlists: prev.playlists.map((pl) => (pl.id === playlistId ? updatedPlaylist : pl)),
    }));

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void syncPlaylistToCloud(uid, updatedPlaylist).catch(() => {});
    }
    return true;
  }, []);

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    const target = stateRef.current.playlists.find((pl) => pl.id === playlistId);
    if (!target) return;

    const updatedPlaylist: UserPlaylist = {
      ...target,
      tracks: target.tracks.filter((t) => t.id !== trackId),
      updatedAt: Date.now(),
    };

    setState((prev) => ({
      ...prev,
      playlists: prev.playlists.map((pl) => (pl.id === playlistId ? updatedPlaylist : pl)),
    }));

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void syncPlaylistToCloud(uid, updatedPlaylist).catch(() => {});
    }
  }, []);

  const reorderPlaylistTracks = useCallback(
    (playlistId: string, fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      const target = stateRef.current.playlists.find((pl) => pl.id === playlistId);
      if (!target) return;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= target.tracks.length ||
        toIndex >= target.tracks.length
      ) {
        return;
      }
      const nextTracks = [...target.tracks];
      const [moved] = nextTracks.splice(fromIndex, 1);
      nextTracks.splice(toIndex, 0, moved);

      const updatedPlaylist: UserPlaylist = {
        ...target,
        tracks: nextTracks,
        updatedAt: Date.now(),
      };

      setState((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => (pl.id === playlistId ? updatedPlaylist : pl)),
      }));

      const uid = cloudUserRef.current?.uid;
      if (uid) {
        void syncPlaylistToCloud(uid, updatedPlaylist).catch(() => {});
      }
    },
    []
  );

  const addSearchHistory = useCallback((query: string) => {
    const clean = query.trim();
    if (!clean) return;
    const now = Date.now();
    const id = makeSearchEntryId(clean);

    setSearchHistory((prev) => {
      const updated = addSearchQuery(prev, clean, now, 20);
      return updated.map((item) => {
        const existing = prev.find((p) => p.query.toLowerCase() === item.query.toLowerCase());
        return {
          id: existing?.id || makeSearchEntryId(item.query),
          query: item.query,
          updatedAt: item.updatedAt,
        };
      });
    });

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void syncSearchHistoryEntryToCloud(uid, { id, query: clean, updatedAt: now }).catch(() => {});
    }
  }, []);

  const removeSearchHistoryItem = useCallback((idOrQuery: string) => {
    const target = searchHistoryRef.current.find(
      (item) => item.id === idOrQuery || item.query.toLowerCase() === idOrQuery.toLowerCase()
    );
    const queryToRemove = target?.query || idOrQuery;
    const entryId = target?.id || makeSearchEntryId(queryToRemove);

    setSearchHistory((prev) => {
      const filtered = removeSearchQuery(prev, queryToRemove);
      return filtered.map((item) => {
        const existing = prev.find((p) => p.query.toLowerCase() === item.query.toLowerCase());
        return {
          id: existing?.id || makeSearchEntryId(item.query),
          query: item.query,
          updatedAt: item.updatedAt,
        };
      });
    });

    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void deleteSearchHistoryEntryFromCloud(uid, entryId).catch(() => {});
    }
  }, []);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    const uid = cloudUserRef.current?.uid;
    if (uid) {
      void clearSearchHistoryInCloud(uid).catch(() => {});
    }
  }, []);

  const toggleOfflineSave = useCallback(
    async (track: TrackItem) => {
      const alreadySaved = state.offlineTracks.some((t) => t.id === track.id);
      const audioUrl = buildAudioProxyUrl(track);
      const artUrl = track.artwork ? resolveArtworkSrc(track.artwork) : '';

      if (alreadySaved) {
        if ('caches' in window) {
          try {
            const cache = await caches.open(OFFLINE_CACHE_NAME);
            await cache.delete(audioUrl);
            if (artUrl) await cache.delete(artUrl);
          } catch {
            // ignore
          }
        }
        setState((prev) => ({
          ...prev,
          offlineTracks: prev.offlineTracks.filter((t) => t.id !== track.id),
        }));
        return;
      }

      if (downloadingIds.has(track.id)) return;
      setDownloadingIds((prev) => new Set(prev).add(track.id));

      try {
        if ('caches' in window) {
          const cache = await caches.open(OFFLINE_CACHE_NAME);
          const audioRes = await fetch(audioUrl);
          if (!audioRes.ok) throw new Error('Failed');
          await cache.put(audioUrl, audioRes.clone());

          if (artUrl) {
            fetch(artUrl)
              .then((r) => (r.ok ? cache.put(artUrl, r) : undefined))
              .catch(() => {});
          }
        }
        setState((prev) => ({
          ...prev,
          offlineTracks: [track, ...prev.offlineTracks.filter((t) => t.id !== track.id)],
        }));
      } catch {
        // silent fail
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.id);
          return next;
        });
      }
    },
    [state.offlineTracks, downloadingIds]
  );

  const clearAllOfflineCache = useCallback(async () => {
    if ('caches' in window) {
      try {
        await caches.delete(OFFLINE_CACHE_NAME);
      } catch {
        // ignore
      }
    }
    setState((prev) => ({ ...prev, offlineTracks: [] }));
  }, []);

  return {
    favorites: state.favorites,
    libraryTracks: state.libraryTracks,
    recentlyPlayed: state.recentlyPlayed,
    playlists: state.playlists,
    offlineTracks: state.offlineTracks,
    suggestLess: state.suggestLess,
    totalPlays: state.totalPlays,
    account: state.account,
    searchHistory,
    downloadingIds,
    isFavorite,
    isInLibrary,
    isOfflineSaved,
    isSuggestedLess,
    toggleFavorite,
    toggleLibraryTrack,
    toggleSuggestLess,
    removeSuggestLess,
    recordRecentlyPlayed,
    clearRecentlyPlayed,
    updateAccount,
    createPlaylist,
    updatePlaylist,
    importPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    addSearchHistory,
    removeSearchHistoryItem,
    clearSearchHistory,
    toggleOfflineSave,
    clearAllOfflineCache,
    // Cloud Sync API
    cloudUser,
    cloudLoading,
    cloudSyncing,
    cloudLastSyncedAt,
    cloudError,
    cloudDevices,
    cloudConfigInfo,
    signInGoogle,
    signInWithEmailCloud,
    signOutCloud,
    forceCloudSync,
    revokeCloudDevice,
    saveCustomCloudConfig,
    resetCloudConfig,
  };
}
