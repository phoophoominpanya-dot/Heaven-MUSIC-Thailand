import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudCog,
  Disc3,
  Heart,
  Laptop,
  ListMusic,
  Mail,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type { CloudUserInfo } from '../../hooks/useLibrary';
import { useI18n } from '../../i18n/useTranslation';
import type { CloudDeviceSession, FirebaseAppletConfig } from '../../lib/firebase';
import type { UserAccountProfile } from '../../types/music';
import { apiUrl } from '../../utils/apiBase';
import {
  detectAuthPlatform,
  isPackagedAuthRuntime,
  loadLocalDiscordAccount,
  openAuthInExternalBrowser,
  saveLocalDiscordAccount,
  subscribeAuthDeepLinks,
  type LocalDiscordAccount,
} from '../../utils/authPlatform';

interface AccountViewProps {
  account: UserAccountProfile;
  onUpdateAccount: (patch: Partial<UserAccountProfile>) => void;
  totalPlays: number;
  favoritesCount: number;
  playlistsCount: number;
  libraryCount?: number;
  offlineCount: number;
  cloudUser: CloudUserInfo | null;
  cloudLoading: boolean;
  cloudSyncing: boolean;
  cloudLastSyncedAt: number | null;
  cloudError: string | null;
  cloudDevices: CloudDeviceSession[];
  cloudConfigInfo: {
    config: FirebaseAppletConfig;
    isCustom: boolean;
    isConfigured: boolean;
  };
  onSignInGoogle: () => Promise<void>;
  onSignInWithEmail: (
    email: string,
    password: string,
    mode: 'signin' | 'signup',
    displayName?: string
  ) => Promise<void>;
  onSignOutCloud: () => Promise<void>;
  onForceCloudSync: () => Promise<void>;
  onRevokeCloudDevice: (deviceId: string) => Promise<void>;
  onSaveCustomCloudConfig: (config: FirebaseAppletConfig) => void;
  onResetCustomCloudConfig: () => void;
}

const ACCENT_SWATCHES = [
  { label: 'Rose', value: '#f43f5e' },
  { label: 'Violet', value: '#8b5cf6' },
  { label: 'Blue', value: '#3b82f6' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
];

function formatFirebaseAuthError(err: unknown, lang: 'th' | 'en'): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('auth/popup-blocked')) {
    return lang === 'en'
      ? 'Browser blocked the sign-in popup. Please allow popups and try again.'
      : 'เบราว์เซอร์บล็อกหน้าต่างป็อปอัป กรุณาอนุญาตป็อปอัปแล้วลองอีกครั้ง';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return lang === 'en' ? 'Sign-in popup was closed before finishing.' : 'หน้าต่างเข้าสู่ระบบถูกปิดก่อนเสร็จสิ้น';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return lang === 'en'
      ? 'This sign-in provider is not enabled yet in Firebase Console Authentication.'
      : 'ผู้ให้บริการนี้ยังไม่ได้เปิดใช้งานใน Firebase Console (Authentication -> Sign-in method)';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return lang === 'en' ? 'Incorrect email or password.' : 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return lang === 'en' ? 'This email is already registered. Try signing in instead.' : 'อีเมลนี้ถูกใช้งานแล้ว กรุณาเลือกเข้าสู่ระบบ';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return lang === 'en'
      ? `Domain "${host}" is not authorized in Firebase Console → Authentication → Settings → Authorized domains.`
      : `โดเมน "${host}" ยังไม่ได้เพิ่มใน Firebase Console → Authentication → Settings → Authorized domains`;
  }
  if (raw.includes('auth/unsupported-origin') || raw.includes('auth/operation-not-supported-in-this-environment')) {
    return lang === 'en'
      ? 'Google Sign-In popup is restricted in this packaged app environment. Please use Email & Password Cloud Account below (syncs across Web, Windows, and Android).'
      : 'หน้าต่าง Google Sign-In ถูกจำกัดในแอปเวอร์ชันแพ็กเกจ กรุณาใช้บัญชีอีเมลและรหัสผ่านด้านล่างแทน (ซิงก์ข้ามเครื่องได้ครบทั้งเว็บ Windows และ Android)';
  }
  if (/invalid.?request|disallowed_useragent|this request is invalid/i.test(raw)) {
    return lang === 'en'
      ? 'Google rejected the embedded OAuth request from this WebView. Please use Email & Password Cloud Account below or open over HTTPS.'
      : 'Google ปฏิเสธคำขอเข้าสู่ระบบจาก WebView นี้ กรุณาใช้บัญชีอีเมลและรหัสผ่านด้านล่าง (ซิงก์ข้ามอุปกรณ์ได้เหมือนกันทุกอย่าง)';
  }
  if (raw.includes('auth/external-browser-opened')) {
    return lang === 'en'
      ? 'Opened sign-in in your system browser. You can also continue with Email/Password or Local Account immediately.'
      : 'เปิดหน้าเข้าสู่ระบบในเบราว์เซอร์หลักของเครื่องแล้ว (หรือใช้งานต่อด้วยอีเมล/รหัสผ่าน หรือบัญชีในเครื่องได้ทันที)';
  }
  if (raw.includes('auth/weak-password')) {
    return lang === 'en' ? 'Password must be at least 6 characters.' : 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร';
  }
  return raw || (lang === 'en' ? 'Authentication failed' : 'เข้าสู่ระบบไม่สำเร็จ');
}

export const AccountView: React.FC<AccountViewProps> = ({
  account,
  onUpdateAccount,
  totalPlays,
  favoritesCount,
  playlistsCount,
  libraryCount = 0,
  offlineCount,
  cloudUser,
  cloudLoading,
  cloudSyncing,
  cloudLastSyncedAt,
  cloudError,
  cloudDevices,
  cloudConfigInfo,
  onSignInGoogle,
  onSignInWithEmail,
  onSignOutCloud,
  onForceCloudSync,
  onRevokeCloudDevice,
  onSaveCustomCloudConfig,
  onResetCustomCloudConfig,
}) => {
  const { t, lang } = useI18n();
  const effectiveMoodNote =
    lang === 'en' && account.moodNote === 'พร้อมฟังเพลงคุณภาพสูงตลอดวัน'
      ? 'Ready for high-fidelity music all day'
      : lang === 'th' && account.moodNote === 'Ready for high-fidelity music all day'
      ? 'พร้อมฟังเพลงคุณภาพสูงตลอดวัน'
      : account.moodNote;

  const [displayName, setDisplayName] = useState(account.displayName);
  const [handle, setHandle] = useState(account.handle);
  const [moodNote, setMoodNote] = useState(effectiveMoodNote);
  const [savedToast, setSavedToast] = useState(false);

  // Keep form inputs synced when Cloud Profile hydrates or language switches
  useEffect(() => {
    setDisplayName(account.displayName);
    setHandle(account.handle);
    setMoodNote(effectiveMoodNote);
  }, [account.displayName, account.handle, effectiveMoodNote]);

  // Email Auth states
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authLocalError, setAuthLocalError] = useState<string | null>(null);

  // Custom Cloud Config panel states
  const [showCloudConfig, setShowCloudConfig] = useState(false);
  const [cfgProjectId, setCfgProjectId] = useState(cloudConfigInfo.config.projectId || '');
  const [cfgApiKey, setCfgApiKey] = useState(cloudConfigInfo.config.apiKey || '');
  const [cfgAuthDomain, setCfgAuthDomain] = useState(cloudConfigInfo.config.authDomain || '');
  const [cfgAppId, setCfgAppId] = useState(cloudConfigInfo.config.appId || '');
  const [cfgDatabaseId, setCfgDatabaseId] = useState(cloudConfigInfo.config.firestoreDatabaseId || '(default)');
  const [cfgSavedNotice, setCfgSavedNotice] = useState(false);

  // Discord OAuth states + packaged app quick-connect fallback
  const authPlatform = detectAuthPlatform();
  const isPackaged = isPackagedAuthRuntime();
  const [discordConnected, setDiscordConnected] = useState(false);
  const [discordOAuthConfigured, setDiscordOAuthConfigured] = useState<boolean | null>(null);
  const [localDiscord, setLocalDiscord] = useState<LocalDiscordAccount | null>(() => loadLocalDiscordAccount());
  const [connectingDiscord, setConnectingDiscord] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [authInfoNotice, setAuthInfoNotice] = useState<string | null>(null);
  const [showQuickConnect, setShowQuickConnect] = useState(() => isPackagedAuthRuntime());
  const [quickDiscordId, setQuickDiscordId] = useState('');
  const [quickDiscordName, setQuickDiscordName] = useState('');
  const [copiedDomain, setCopiedDomain] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    setCfgProjectId(cloudConfigInfo.config.projectId || '');
    setCfgApiKey(cloudConfigInfo.config.apiKey || '');
    setCfgAuthDomain(cloudConfigInfo.config.authDomain || '');
    setCfgAppId(cloudConfigInfo.config.appId || '');
    setCfgDatabaseId(cloudConfigInfo.config.firestoreDatabaseId || '(default)');
  }, [cloudConfigInfo]);

  useEffect(() => {
    const persisted = loadLocalDiscordAccount();
    if (persisted) {
      setLocalDiscord(persisted);
      setDiscordConnected(true);
    }

    fetch(apiUrl('/api/auth/status'), { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (typeof data?.configured === 'boolean') {
          setDiscordOAuthConfigured(data.configured);
        }
        if (data?.connected) setDiscordConnected(true);
      })
      .catch(() => {});

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnectingDiscord(false);
        setDiscordConnected(true);
        setOauthError(null);
        setAuthInfoNotice(null);
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingDiscord(false);
        setOauthError(event.data.error || 'Authentication failed');
      }
    };

    const unsubDeepLinks = subscribeAuthDeepLinks((link) => {
      if (link.kind === 'discord') {
        setConnectingDiscord(false);
        if (link.status === 'ok') {
          const acc: LocalDiscordAccount = {
            id: link.userId || 'discord-oauth',
            username: link.user || 'Discord Listener',
            mode: 'oauth',
            connectedAt: Date.now(),
          };
          saveLocalDiscordAccount(acc);
          setLocalDiscord(acc);
          setDiscordConnected(true);
          setOauthError(null);
          setAuthInfoNotice(
            lang === 'en'
              ? `Connected Discord account: ${acc.username}`
              : `เชื่อมต่อบัญชี Discord (${acc.username}) เรียบร้อยแล้ว`
          );
        } else {
          setOauthError(link.error || (lang === 'en' ? 'Discord sign-in failed' : 'เชื่อมต่อ Discord ไม่สำเร็จ'));
        }
      } else if (link.kind === 'google') {
        if (link.status === 'ok') {
          setAuthLocalError(null);
          setAuthInfoNotice(
            lang === 'en'
              ? 'Returned from browser sign-in. Refreshing session...'
              : 'กลับจากเบราว์เซอร์หลักแล้ว กำลังตรวจสอบสถานะบัญชี...'
          );
        } else if (link.error) {
          setAuthLocalError(link.error);
        }
      }
    });

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      unsubDeepLinks();
      stopPolling();
    };
  }, [lang]);

  const handleConnectDiscord = async () => {
    setOauthError(null);
    setAuthInfoNotice(null);
    setConnectingDiscord(true);
    try {
      const endpoint = isPackaged ? apiUrl('/api/auth/url?client=app') : apiUrl('/api/auth/url');
      const res = await fetch(endpoint, { credentials: 'include' });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string; missingConfig?: boolean } | null;
        if (errBody?.missingConfig) {
          setDiscordOAuthConfigured(false);
          throw new Error(
            lang === 'en'
              ? 'Discord OAuth is not configured yet (DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET missing in server secrets). You can use Quick Connect / Local Account below right now.'
              : 'ยังไม่ได้ตั้งค่า Discord OAuth (DISCORD_CLIENT_ID และ DISCORD_CLIENT_SECRET) ในระบบหลังบ้าน — ใช้งานเชื่อมต่อด่วน / บัญชีในเครื่องด้านล่างได้ทันที'
          );
        }
        throw new Error(errBody?.error || `Discord OAuth request failed (HTTP ${res.status})`);
      }
      const { url } = (await res.json()) as { url: string };

      if (isPackaged) {
        const opened = await openAuthInExternalBrowser(url);
        setConnectingDiscord(false);
        if (opened) {
          setAuthInfoNotice(
            lang === 'en'
              ? 'Opened Discord authorization in your system browser. After approving, you will return via heavenmusic:// — or use Quick Connect below.'
              : 'เปิดหน้าขอสิทธิ์ Discord ในเบราว์เซอร์หลักแล้ว หลังยืนยันระบบจะพากลับแอปผ่าน heavenmusic:// หรือใช้การเชื่อมต่อด่วนด้านล่างได้ทันที'
          );
        } else {
          setShowQuickConnect(true);
          setOauthError(
            lang === 'en'
              ? 'Could not launch external browser. Use Quick Connect User ID below instead.'
              : 'ไม่สามารถเปิดเบราว์เซอร์ภายนอกได้ กรุณาใช้เชื่อมต่อด่วนด้านล่างแทน'
          );
        }
        return;
      }

      const popup = window.open(url, 'discord_oauth_popup', 'width=600,height=700');
      if (!popup) {
        setConnectingDiscord(false);
        setOauthError(
          lang === 'en'
            ? 'Please allow popups for this site.'
            : 'กรุณาอนุญาตป็อปอัป (Popups) ในเบราว์เซอร์เพื่อเชื่อมต่อ'
        );
        return;
      }
      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnectingDiscord(false);
        try {
          const statusRes = await fetch(apiUrl('/api/auth/status'), { credentials: 'include' });
          if (statusRes.ok) {
            const data = (await statusRes.json()) as { connected: boolean; configured?: boolean };
            if (typeof data.configured === 'boolean') setDiscordOAuthConfigured(data.configured);
            if (data.connected) setDiscordConnected(true);
          }
        } catch {
          // ignore
        }
      }, 500);
    } catch (err) {
      setConnectingDiscord(false);
      setShowQuickConnect(true);
      setOauthError(err instanceof Error ? err.message : 'Discord OAuth error');
    }
  };

  const handleDisconnectDiscord = async () => {
    saveLocalDiscordAccount(null);
    setLocalDiscord(null);
    setAuthInfoNotice(null);
    try {
      await fetch(apiUrl('/api/auth/logout'), { method: 'POST', credentials: 'include' });
    } catch {
      // ignore
    }
    setDiscordConnected(false);
  };

  const handleQuickConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedId = quickDiscordId.trim().replace(/[^\w.-]/g, '').slice(0, 40);
    const cleanedName = quickDiscordName.trim().slice(0, 60);
    if (!cleanedId && !cleanedName) {
      setOauthError(
        lang === 'en'
          ? 'Please enter a Discord User ID or display name.'
          : 'กรุณากรอก Discord User ID หรือชื่อผู้ใช้'
      );
      return;
    }
    const acc: LocalDiscordAccount = {
      id: cleanedId || `local_${Date.now().toString(36)}`,
      username: cleanedName || cleanedId,
      mode: cleanedId ? 'quick-id' : 'local',
      connectedAt: Date.now(),
    };
    saveLocalDiscordAccount(acc);
    setLocalDiscord(acc);
    setDiscordConnected(true);
    setOauthError(null);
    setAuthInfoNotice(
      lang === 'en'
        ? `Connected "${acc.username}" locally.`
        : `เชื่อมต่อบัญชี "${acc.username}" ในเครื่องเรียบร้อยแล้ว`
    );
    setQuickDiscordId('');
    setQuickDiscordName('');
  };

  const handleUseLocalAccount = () => {
    const fallbackName = account.displayName?.trim() || 'Heaven Listener';
    const acc: LocalDiscordAccount = {
      id: `local_${Date.now().toString(36)}`,
      username: fallbackName,
      mode: 'local',
      connectedAt: Date.now(),
    };
    saveLocalDiscordAccount(acc);
    setLocalDiscord(acc);
    setDiscordConnected(true);
    setOauthError(null);
    setAuthInfoNotice(
      lang === 'en'
        ? `Using local account "${fallbackName}".`
        : `ใช้งานบัญชีในเครื่อง "${fallbackName}" เรียบร้อยแล้ว`
    );
  };

  const handleConnectGoogle = async () => {
    setAuthLocalError(null);
    setAuthInfoNotice(null);
    try {
      await onSignInGoogle();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err || '');
      if (raw.includes('auth/external-browser-opened')) {
        setAuthInfoNotice(formatFirebaseAuthError(err, lang));
      } else {
        setAuthLocalError(formatFirebaseAuthError(err, lang));
      }
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.includes('@') || passwordInput.length < 6) {
      setAuthLocalError(
        lang === 'en'
          ? 'Please enter a valid email and a password of at least 6 characters.'
          : 'กรุณากรอกอีเมลให้ถูกต้องและรหัสผ่านอย่างน้อย 6 ตัวอักษร'
      );
      return;
    }
    setAuthLocalError(null);
    try {
      await onSignInWithEmail(emailInput, passwordInput, emailMode, displayName);
      setPasswordInput('');
    } catch (err) {
      setAuthLocalError(formatFirebaseAuthError(err, lang));
    }
  };

  const handleSaveCloudConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgProjectId.trim() || !cfgApiKey.trim() || !cfgAuthDomain.trim() || !cfgAppId.trim()) {
      setAuthLocalError(
        lang === 'en'
          ? 'Please provide projectId, apiKey, authDomain, and appId.'
          : 'กรุณากรอก projectId, apiKey, authDomain และ appId ให้ครบถ้วน'
      );
      return;
    }
    onSaveCustomCloudConfig({
      projectId: cfgProjectId.trim(),
      apiKey: cfgApiKey.trim(),
      authDomain: cfgAuthDomain.trim(),
      appId: cfgAppId.trim(),
      firestoreDatabaseId: cfgDatabaseId.trim() || '(default)',
    });
    setCfgSavedNotice(true);
    window.setTimeout(() => setCfgSavedNotice(false), 2000);
  };

  const initials = (displayName || 'H')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const handleSubmitProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateAccount({
      displayName: displayName.trim() || 'Heaven Listener',
      handle: handle.trim() || '@listener',
      moodNote: moodNote.trim(),
    });
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  const combinedAuthError = authLocalError || oauthError || cloudError;
  const lastSyncLabel = cloudLastSyncedAt
    ? new Date(cloudLastSyncedAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'th-TH', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="space-y-6 pb-24 md:pb-16 max-w-3xl mx-auto">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
          {t('navAccount')}
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-white/55">
          {lang === 'en'
            ? 'Google Cloud cross-device sync, connected accounts, playback stats, and profile'
            : 'เชื่อมต่อ Google Cloud เพื่อซิงก์เพลย์ลิสต์ข้ามอุปกรณ์ สถิติการฟัง และโปรไฟล์ผู้ฟัง'}
        </p>
      </div>

      {/* Profile Header Card */}
      <div className="flex items-center gap-4 rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 shadow-sm dark:shadow-none">
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full overflow-hidden text-xl font-bold text-white border-2 bg-zinc-900 dark:bg-[#1b1b23]"
          style={{ borderColor: account.accentColor }}
        >
          {cloudUser?.photoURL ? (
            <img
              src={cloudUser.photoURL}
              alt={account.displayName}
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            initials || 'H'
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white truncate">
              {account.displayName}
            </h2>
            {cloudUser && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                <Cloud size={12} />
                {lang === 'en' ? 'Cloud Synced' : 'ซิงก์คลาวด์แล้ว'}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500 dark:text-white/55 truncate">
            {cloudUser?.email || account.handle}
          </p>
          {effectiveMoodNote && (
            <p className="mt-1 text-xs text-zinc-700 dark:text-white/75 line-clamp-1">{effectiveMoodNote}</p>
          )}
        </div>
      </div>

      {/* Real Listening Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-4 shadow-sm dark:shadow-none">
          <div className="flex items-center gap-2 text-zinc-500 dark:text-white/50 text-xs">
            <Play size={14} /> <span>{lang === 'en' ? 'Plays' : 'เล่นแล้ว'}</span>
          </div>
          <p className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-900 dark:text-white">{totalPlays}</p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-4 shadow-sm dark:shadow-none">
          <div className="flex items-center gap-2 text-zinc-500 dark:text-white/50 text-xs">
            <Heart size={14} /> <span>{t('favorite')}</span>
          </div>
          <p className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-900 dark:text-white">{favoritesCount}</p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-4 shadow-sm dark:shadow-none">
          <div className="flex items-center gap-2 text-zinc-500 dark:text-white/50 text-xs">
            <ListMusic size={14} /> <span>{lang === 'en' ? 'Playlists' : 'เพลย์ลิสต์'}</span>
          </div>
          <p className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-900 dark:text-white">{playlistsCount}</p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-4 shadow-sm dark:shadow-none">
          <div className="flex items-center gap-2 text-zinc-500 dark:text-white/50 text-xs">
            <WifiOff size={14} /> <span>{t('savedOffline')}</span>
          </div>
          <p className="mt-2 font-mono-tabular text-2xl font-bold text-zinc-900 dark:text-white">{offlineCount}</p>
        </div>
      </div>

      {/* Google Cloud Sync & Connected Accounts */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-5 shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
              <Shield size={18} style={{ color: account.accentColor }} />
              <span>{lang === 'en' ? 'Google Cloud Sync & Accounts' : 'เชื่อมต่อ Google Cloud และบัญชีผู้ใช้'}</span>
            </h2>
            <p className="text-xs text-zinc-500 dark:text-white/55 mt-0.5">
              {lang === 'en'
                ? `Real-time sync for playlists, saved library (${libraryCount}), favorites, search history, and preferences across devices via Firebase Auth & Firestore`
                : `ซิงก์แบบเรียลไทม์ข้ามทุกอุปกรณ์ทั้งเพลย์ลิสต์ เพลงในคลัง (${libraryCount}) เพลงโปรด ประวัติค้นหา และการตั้งค่าผ่าน Firebase Auth & Firestore`}
            </p>
          </div>

          {cloudUser && (
            <button
              type="button"
              onClick={() => void onForceCloudSync()}
              disabled={cloudSyncing}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-zinc-300 dark:border-white/15 px-3.5 text-xs font-semibold text-zinc-800 dark:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
            >
              <RefreshCw size={13} className={cloudSyncing ? 'animate-spin' : ''} />
              <span>{cloudSyncing ? (lang === 'en' ? 'Syncing...' : 'กำลังซิงก์...') : lang === 'en' ? 'Sync Now' : 'ซิงก์ทันที'}</span>
            </button>
          )}
        </div>

        {authInfoNotice && (
          <div className="rounded-2xl bg-sky-500/10 border border-sky-500/30 p-3 text-xs text-sky-700 dark:text-sky-300">
            {authInfoNotice}
          </div>
        )}

        {combinedAuthError && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-600 dark:text-rose-300 space-y-2">
            <p>{combinedAuthError}</p>
            {/authorized domains|auth\/unauthorized-domain/i.test(combinedAuthError) && typeof window !== 'undefined' && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(window.location.hostname).catch(() => {});
                    setCopiedDomain(true);
                    window.setTimeout(() => setCopiedDomain(false), 1800);
                  }}
                  className="inline-flex h-7 items-center rounded-full border border-rose-400/40 bg-rose-500/10 px-3 text-[11px] font-semibold hover:bg-rose-500/20 transition-colors"
                >
                  {copiedDomain
                    ? lang === 'en'
                      ? 'Copied!'
                      : 'คัดลอกแล้ว'
                    : lang === 'en'
                    ? `Copy "${window.location.hostname}"`
                    : `คัดลอก "${window.location.hostname}"`}
                </button>
                {cloudConfigInfo.config.projectId && (
                  <button
                    type="button"
                    onClick={() => {
                      const pid = encodeURIComponent(cloudConfigInfo.config.projectId);
                      void openAuthInExternalBrowser(
                        `https://console.firebase.google.com/project/${pid}/authentication/settings`
                      );
                    }}
                    className="inline-flex h-7 items-center rounded-full border border-rose-400/40 bg-rose-500/10 px-3 text-[11px] font-semibold hover:bg-rose-500/20 transition-colors"
                  >
                    {lang === 'en' ? 'Open Firebase Console →' : 'เปิด Firebase Console →'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Google Cloud & Discord Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Google Cloud / Firebase Sign-In */}
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm border border-zinc-200 font-bold text-red-500">
                G
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">Google Cloud Sync</p>
                <p className="text-xs text-zinc-500 dark:text-white/50 truncate">
                  {cloudUser
                    ? cloudUser.email || cloudUser.displayName || (lang === 'en' ? 'Connected' : 'เชื่อมต่อแล้ว')
                    : lang === 'en'
                    ? 'Sign in with Google'
                    : 'ลงชื่อเข้าใช้ด้วย Google'}
                </p>
              </div>
            </div>

            {cloudUser ? (
              <button
                type="button"
                onClick={() => void onSignOutCloud()}
                disabled={cloudLoading}
                className="inline-flex h-9 items-center gap-1 rounded-full border border-zinc-300 dark:border-white/20 px-3 text-xs font-semibold text-zinc-700 dark:text-white/80 hover:bg-zinc-200 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <Check size={14} className="text-emerald-500" />
                <span>{lang === 'en' ? 'Sign out' : 'ออก'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectGoogle()}
                disabled={cloudLoading || !cloudConfigInfo.isConfigured}
                className="inline-flex h-9 items-center justify-center rounded-full bg-zinc-900 text-white dark:bg-white dark:text-black px-4 text-xs font-semibold hover:opacity-90 transition-opacity shrink-0 disabled:opacity-50"
              >
                {cloudLoading ? '...' : lang === 'en' ? 'Connect Google' : 'เชื่อมต่อ Google'}
              </button>
            )}
          </div>

          {/* Discord Connect */}
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#5865F2] text-white font-bold">
                D
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">Discord Rich Presence</p>
                <p className="text-xs text-zinc-500 dark:text-white/50 truncate">
                  {discordConnected
                    ? localDiscord
                      ? `${localDiscord.username}${localDiscord.mode === 'quick-id' ? ' · Quick ID' : localDiscord.mode === 'local' ? ' · Local' : ''}`
                      : lang === 'en'
                      ? 'Active & Synced'
                      : 'เชื่อมต่อสถานะเรียบร้อย'
                    : discordOAuthConfigured === false
                    ? lang === 'en'
                      ? 'OAuth keys missing · Use Quick Connect'
                      : 'ยังไม่ได้ตั้งค่าคีย์ · ใช้เชื่อมต่อด่วน'
                    : isPackaged
                    ? `${authPlatform === 'electron' ? 'Desktop' : 'Android'} · Browser / Quick Connect`
                    : 'Discord OAuth'}
                </p>
              </div>
            </div>

            {discordConnected ? (
              <button
                type="button"
                onClick={handleDisconnectDiscord}
                className="inline-flex h-9 items-center gap-1 rounded-full border border-zinc-300 dark:border-white/20 px-3 text-xs font-semibold text-zinc-700 dark:text-white/80 hover:bg-zinc-200 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <Check size={14} className="text-emerald-500" />
                <span>{lang === 'en' ? 'Disconnect' : 'ยกเลิกเชื่อมต่อ'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConnectDiscord}
                disabled={connectingDiscord}
                className="inline-flex h-9 items-center justify-center rounded-full bg-[#5865F2] text-white px-4 text-xs font-semibold hover:bg-[#4752C4] transition-colors shrink-0"
              >
                {connectingDiscord ? '...' : lang === 'en' ? 'Connect Discord' : 'เชื่อมต่อ Discord'}
              </button>
            )}
          </div>
        </div>

        {/* Inline Quick Connect User ID / Local Account Fallback (Electron / Android & OAuth fallback) */}
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                {lang === 'en' ? 'Quick Connect User ID / Local Account' : 'เชื่อมต่อด่วน (User ID / บัญชีในเครื่อง)'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-white/50">
                {lang === 'en'
                  ? `Fallback for ${authPlatform === 'web' ? 'browsers' : `${authPlatform === 'electron' ? 'Windows Desktop' : 'Android APK'} builds`} when deep links are not yet configured`
                  : 'ทางเลือกสำรองสำหรับ Windows / Android เมื่อยังไม่ได้ตั้งค่า Redirect URI หรือ Deep Link'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQuickConnect((v) => !v)}
              className="text-xs font-semibold text-[#5865F2] hover:underline shrink-0"
            >
              {showQuickConnect ? (lang === 'en' ? 'Hide' : 'ซ่อน') : lang === 'en' ? 'Open' : 'ตั้งค่าด่วน'}
            </button>
          </div>

          {showQuickConnect && (
            <form onSubmit={handleQuickConnectSubmit} className="space-y-2.5 pt-2 border-t border-zinc-200/70 dark:border-white/[0.07]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={quickDiscordId}
                  onChange={(e) => setQuickDiscordId(e.target.value)}
                  placeholder={lang === 'en' ? 'Discord User ID (optional)' : 'Discord User ID (ไม่บังคับ)'}
                  aria-label="Discord User ID"
                  className="h-9 rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs text-zinc-900 dark:text-white focus:outline-none"
                />
                <input
                  type="text"
                  value={quickDiscordName}
                  onChange={(e) => setQuickDiscordName(e.target.value)}
                  placeholder={lang === 'en' ? 'Display Name / Handle' : 'ชื่อที่แสดง / Handle'}
                  aria-label="Quick Connect Display Name"
                  className="h-9 rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs text-zinc-900 dark:text-white focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="h-9 rounded-full bg-[#5865F2] text-white px-4 text-xs font-semibold hover:bg-[#4752C4] transition-colors"
                >
                  {lang === 'en' ? 'Save Quick Connect' : 'บันทึกเชื่อมต่อด่วน'}
                </button>
                <button
                  type="button"
                  onClick={handleUseLocalAccount}
                  className="h-9 rounded-full border border-zinc-300 dark:border-white/15 px-4 text-xs font-semibold text-zinc-700 dark:text-white/85 hover:bg-zinc-200/70 dark:hover:bg-white/10 transition-colors"
                >
                  {lang === 'en' ? 'Use Local Account Now' : 'ใช้บัญชีในเครื่องทันที'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Email & Password Cloud Sign-In / Register */}
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
              <Mail size={16} className="text-zinc-500 dark:text-white/60" />
              <span>{lang === 'en' ? 'Email & Password Cloud Account' : 'บัญชีอีเมลและรหัสผ่าน (Cloud Sync)'}</span>
            </div>
            {!cloudUser && (
              <div className="inline-flex rounded-full bg-zinc-200/70 dark:bg-white/[0.06] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setEmailMode('signin')}
                  className={`rounded-full px-3 py-1 transition-colors ${
                    emailMode === 'signin'
                      ? 'bg-white dark:bg-[#1c1c24] text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-white/60'
                  }`}
                >
                  {lang === 'en' ? 'Sign In' : 'เข้าสู่ระบบ'}
                </button>
                <button
                  type="button"
                  onClick={() => setEmailMode('signup')}
                  className={`rounded-full px-3 py-1 transition-colors ${
                    emailMode === 'signup'
                      ? 'bg-white dark:bg-[#1c1c24] text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-white/60'
                  }`}
                >
                  {lang === 'en' ? 'Create Account' : 'สมัครใหม่'}
                </button>
              </div>
            )}
          </div>

          {cloudUser ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 rounded-xl p-3">
              <span>
                {lang === 'en'
                  ? `Signed in as ${cloudUser.email || cloudUser.displayName}${lastSyncLabel ? ` · Last synced ${lastSyncLabel}` : ''}`
                  : `เชื่อมต่อบัญชี ${cloudUser.email || cloudUser.displayName} แล้ว${lastSyncLabel ? ` · ซิงก์ล่าสุด ${lastSyncLabel}` : ''}`}
              </span>
              <button
                type="button"
                onClick={() => void onSignOutCloud()}
                className="underline font-semibold hover:opacity-80"
              >
                {lang === 'en' ? 'Sign out' : 'ออกจากระบบ'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleEmailAuth} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="email"
                  required
                  placeholder={lang === 'en' ? 'name@example.com' : 'อีเมลของคุณ'}
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="h-10 w-full rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs text-zinc-900 dark:text-white focus:outline-none"
                />
                <input
                  type="password"
                  required
                  placeholder={lang === 'en' ? 'Password (6+ chars)' : 'รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="h-10 w-full rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs text-zinc-900 dark:text-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={cloudLoading}
                className="h-10 w-full rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-black text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {cloudLoading
                  ? '...'
                  : emailMode === 'signup'
                  ? lang === 'en'
                    ? 'Create Cloud Account'
                    : 'สมัครสมาชิกและเปิดซิงก์คลาวด์'
                  : lang === 'en'
                  ? 'Sign In to Cloud'
                  : 'เข้าสู่ระบบเพื่อซิงก์ข้อมูล'}
              </button>
            </form>
          )}
        </div>

        {/* Cloud Sync Configuration (Google Cloud / Firebase Project Override) */}
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CloudCog size={16} className="shrink-0 text-zinc-500 dark:text-white/60" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                  {lang === 'en' ? 'Cloud Sync Config (Firebase)' : 'ตั้งค่าการเชื่อมต่อ Google Cloud (Firebase)'}
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-white/50 truncate font-mono-tabular">
                  Project: {cloudConfigInfo.config.projectId} · {cloudConfigInfo.isCustom ? 'Custom' : 'Default'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCloudConfig((v) => !v)}
              className="text-xs font-semibold text-rose-500 hover:underline shrink-0"
            >
              {showCloudConfig
                ? lang === 'en'
                  ? 'Hide'
                  : 'ซ่อน'
                : lang === 'en'
                ? 'Configure'
                : 'ดู / ตั้งค่า'}
            </button>
          </div>

          {showCloudConfig && (
            <form onSubmit={handleSaveCloudConfig} className="space-y-2.5 pt-2 border-t border-zinc-200/70 dark:border-white/[0.07]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={cfgProjectId}
                  onChange={(e) => setCfgProjectId(e.target.value)}
                  placeholder="projectId"
                  aria-label="Firebase Project ID"
                  className="h-9 rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs font-mono-tabular text-zinc-900 dark:text-white"
                />
                <input
                  type="text"
                  value={cfgAuthDomain}
                  onChange={(e) => setCfgAuthDomain(e.target.value)}
                  placeholder="authDomain"
                  aria-label="Firebase Auth Domain"
                  className="h-9 rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs font-mono-tabular text-zinc-900 dark:text-white"
                />
                <input
                  type="text"
                  value={cfgApiKey}
                  onChange={(e) => setCfgApiKey(e.target.value)}
                  placeholder="apiKey"
                  aria-label="Firebase API Key"
                  className="h-9 rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs font-mono-tabular text-zinc-900 dark:text-white"
                />
                <input
                  type="text"
                  value={cfgAppId}
                  onChange={(e) => setCfgAppId(e.target.value)}
                  placeholder="appId"
                  aria-label="Firebase App ID"
                  className="h-9 rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs font-mono-tabular text-zinc-900 dark:text-white"
                />
              </div>
              <input
                type="text"
                value={cfgDatabaseId}
                onChange={(e) => setCfgDatabaseId(e.target.value)}
                placeholder="firestoreDatabaseId (or (default))"
                aria-label="Firestore Database ID"
                className="h-9 w-full rounded-xl bg-white dark:bg-[#16161e] border border-zinc-200 dark:border-white/[0.1] px-3 text-xs font-mono-tabular text-zinc-900 dark:text-white"
              />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="h-9 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-black px-4 text-xs font-semibold hover:opacity-90"
                >
                  {lang === 'en' ? 'Save Cloud Config' : 'บันทึกการตั้งค่า Cloud'}
                </button>
                {cloudConfigInfo.isCustom && (
                  <button
                    type="button"
                    onClick={onResetCustomCloudConfig}
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-zinc-300 dark:border-white/15 px-3.5 text-xs font-semibold text-zinc-700 dark:text-white/80"
                  >
                    <RotateCcw size={12} />
                    <span>{lang === 'en' ? 'Reset Default' : 'คืนค่าเริ่มต้น'}</span>
                  </button>
                )}
                {cfgSavedNotice && (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {lang === 'en' ? 'Applied!' : 'อัปเดตแล้ว'}
                  </span>
                )}
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Connected Devices */}
      <section className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none">
        <div className="flex items-center gap-2 text-zinc-900 dark:text-white font-display font-semibold text-base">
          <Laptop size={18} style={{ color: account.accentColor }} />
          <span>{lang === 'en' ? 'Connected Devices' : 'อุปกรณ์ที่เชื่อมต่ออยู่'}</span>
        </div>
        <p className="text-xs text-zinc-500 dark:text-white/55">
          {cloudUser
            ? lang === 'en'
              ? 'Active devices synced with your Google Cloud account'
              : 'อุปกรณ์ทั้งหมดที่เชื่อมต่อและซิงก์เพลย์ลิสต์กับบัญชีคลาวด์ของคุณ'
            : lang === 'en'
            ? 'Sign in above to sync playlists and track connected devices across browsers'
            : 'เข้าสู่ระบบด้านบนเพื่อดูอุปกรณ์ที่ซิงก์เพลย์ลิสต์และประวัติค้นหาร่วมกัน'}
        </p>

        <div className="space-y-2.5">
          {cloudUser && cloudDevices.length > 0 ? (
            cloudDevices.map((dev) => {
              const isMobile = /iOS|Android/i.test(dev.platform);
              return (
                <div
                  key={dev.deviceId}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200 dark:bg-white/10 text-zinc-700 dark:text-white">
                      {isMobile ? <Smartphone size={18} /> : <Laptop size={18} />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{dev.name}</p>
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono-tabular truncate">
                        {dev.isCurrent
                          ? lang === 'en'
                            ? 'Active now · Cloud Sync Enabled'
                            : 'ใช้งานอยู่ตอนนี้ · เปิดซิงก์คลาวด์แล้ว'
                          : `${dev.platform} · ${new Date(dev.lastActiveAtMs).toLocaleString(
                              lang === 'en' ? 'en-US' : 'th-TH'
                            )}`}
                      </p>
                    </div>
                  </div>
                  {dev.isCurrent ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 dark:text-white/50 px-2.5 py-1 rounded-full bg-zinc-200/60 dark:bg-white/5 shrink-0">
                      {lang === 'en' ? 'This Device' : 'อุปกรณ์นี้'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onRevokeCloudDevice(dev.deviceId)}
                      className="text-xs font-medium text-rose-500 hover:underline shrink-0"
                    >
                      {lang === 'en' ? 'Revoke' : 'ตัดการเชื่อมต่อ'}
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <div className="flex items-center justify-between rounded-2xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200/80 dark:border-white/[0.08] p-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200 dark:bg-white/10 text-zinc-700 dark:text-white">
                  <Laptop size={18} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                    {lang === 'en' ? 'Current Browser Session' : 'เซสชันเบราว์เซอร์ปัจจุบัน'}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-white/55 font-mono-tabular">
                    {cloudUser
                      ? lang === 'en'
                        ? 'Registering session on Firestore...'
                        : 'กำลังลงทะเบียนอุปกรณ์กับคลาวด์...'
                      : lang === 'en'
                      ? 'Local storage mode (Offline-ready)'
                      : 'บันทึกข้อมูลบนอุปกรณ์นี้ (พร้อมใช้งานออฟไลน์)'}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 dark:text-white/50 px-2.5 py-1 rounded-full bg-zinc-200/60 dark:bg-white/5">
                {lang === 'en' ? 'This Device' : 'อุปกรณ์นี้'}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Edit Profile & Accent Color */}
      <form
        onSubmit={handleSubmitProfile}
        className="rounded-3xl bg-white dark:bg-[#141419] border border-zinc-200/80 dark:border-white/[0.08] p-5 space-y-4 shadow-sm dark:shadow-none"
      >
        <div className="flex items-center gap-2 text-zinc-900 dark:text-white font-display font-semibold text-base">
          <Disc3 size={18} style={{ color: account.accentColor }} />
          <span>{lang === 'en' ? 'Edit Profile' : 'ปรับแต่งโปรไฟล์'}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="acc-name" className="block text-xs font-medium text-zinc-600 dark:text-white/60 mb-1.5">
              {lang === 'en' ? 'Display Name' : 'ชื่อที่แสดง'}
            </label>
            <input
              id="acc-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="h-11 w-full rounded-xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200 dark:border-white/[0.1] px-3.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 dark:focus:border-white/30"
            />
          </div>

          <div>
            <label htmlFor="acc-handle" className="block text-xs font-medium text-zinc-600 dark:text-white/60 mb-1.5">
              {lang === 'en' ? 'Handle' : 'ชื่อผู้ใช้'}
            </label>
            <input
              id="acc-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className="h-11 w-full rounded-xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200 dark:border-white/[0.1] px-3.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 dark:focus:border-white/30"
            />
          </div>
        </div>

        <div>
          <label htmlFor="acc-mood" className="block text-xs font-medium text-zinc-600 dark:text-white/60 mb-1.5">
            {lang === 'en' ? 'Listening Note' : 'ข้อความสเตตัสการฟังเพลง'}
          </label>
          <input
            id="acc-mood"
            type="text"
            value={moodNote}
            onChange={(e) => setMoodNote(e.target.value)}
            className="h-11 w-full rounded-xl bg-zinc-50 dark:bg-[#101015] border border-zinc-200 dark:border-white/[0.1] px-3.5 text-sm text-zinc-900 dark:text-white focus:outline-none focus:border-zinc-400 dark:focus:border-white/30"
          />
        </div>

        <div>
          <p className="text-xs font-medium text-zinc-600 dark:text-white/60 mb-2">
            {lang === 'en' ? 'Accent Color' : 'สีเน้นแอป (Accent Color)'}
          </p>
          <div className="flex flex-wrap gap-2.5">
            {ACCENT_SWATCHES.map((swatch) => {
              const selected = account.accentColor === swatch.value;
              return (
                <button
                  key={swatch.value}
                  type="button"
                  onClick={() => onUpdateAccount({ accentColor: swatch.value })}
                  aria-label={`Select ${swatch.label}`}
                  className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-transform ${
                    selected
                      ? 'scale-110 border-zinc-900 dark:border-white'
                      : 'border-transparent opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: swatch.value }}
                >
                  {selected && <Check size={16} className="text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-2 flex items-center gap-3">
          <button
            type="submit"
            className="h-11 rounded-full px-6 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: account.accentColor }}
          >
            {lang === 'en' ? 'Save Profile' : 'บันทึกโปรไฟล์'}
          </button>
          {savedToast && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check size={15} /> {lang === 'en' ? 'Saved' : 'บันทึกแล้ว'}
            </span>
          )}
        </div>
      </form>
    </div>
  );
};
