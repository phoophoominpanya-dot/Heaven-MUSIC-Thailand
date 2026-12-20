import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  FolderInput,
  Link2,
  Loader2,
  Music2,
  Play,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type { TrackItem } from '../types/music';
import { apiUrl, isLocalExpressOrigin } from '../utils/apiBase';
import { importPlaylistClient } from '../utils/clientPlaylistImport';
import { ArtworkImage } from './ArtworkImage';

interface ImportPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSavePlaylist: (name: string, tracks: TrackItem[], playImmediately?: boolean) => void;
}

type ImportMode = 'url' | 'text';

interface PreviewResult {
  name: string;
  sourceLabel: string;
  tracks: TrackItem[];
}

export const ImportPlaylistModal: React.FC<ImportPlaylistModalProps> = ({
  isOpen,
  onClose,
  onSavePlaylist,
}) => {
  const { lang } = useI18n();
  const [mode, setMode] = useState<ImportMode>('url');
  const [urlInput, setUrlInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [customName, setCustomName] = useState('');
  const [fileName, setFileName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const resetForm = () => {
    setUrlInput('');
    setTextInput('');
    setCustomName('');
    setFileName('');
    setErrorMsg('');
    setPreview(null);
  };

  const handleClose = () => {
    if (isLoading) return;
    resetForm();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setPreview(null);
    if (file.size > 1.5 * 1024 * 1024) {
      setErrorMsg(lang === 'en' ? 'File is too large (max 1.5 MB)' : 'ไฟล์มีขนาดใหญ่เกินไป (จำกัดไม่เกิน 1.5 MB)');
      return;
    }
    try {
      const content = await file.text();
      setTextInput(content);
      setFileName(file.name);
      if (!customName.trim()) {
        setCustomName(file.name.replace(/\.(txt|csv|m3u8?|json)$/i, ''));
      }
      setMode('text');
    } catch {
      setErrorMsg(lang === 'en' ? 'Unable to read the selected file' : 'ไม่สามารถอ่านไฟล์ที่เลือกได้');
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setPreview(null);

    if (mode === 'url' && !urlInput.trim()) {
      setErrorMsg(
        lang === 'en'
          ? 'Please paste a playlist or album link to import'
          : 'กรุณาวางลิงก์เพลย์ลิสต์หรืออัลบั้มที่ต้องการนำเข้า'
      );
      return;
    }
    if (mode === 'text' && !textInput.trim()) {
      setErrorMsg(
        lang === 'en'
          ? 'Please paste a track list or upload a playlist file'
          : 'กรุณาวางรายชื่อเพลง หรือเลือกอัปโหลดไฟล์เพลย์ลิสต์'
      );
      return;
    }

    setIsLoading(true);
    try {
      let backendOk = false;
      let serverErrorDetail = '';
      const hasElectronBridge =
        typeof window !== 'undefined' &&
        Boolean((window as Window & { heavenDesktop?: unknown }).heavenDesktop);

      if (isLocalExpressOrigin() || hasElectronBridge) {
        try {
          const res = await fetch(apiUrl('/api/import-playlist'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: mode === 'url' ? urlInput.trim() : undefined,
              text: mode === 'text' ? textInput : undefined,
              name: customName.trim() || undefined,
              lang,
            }),
            signal: AbortSignal.timeout(25000),
          });
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const data = (await res.json().catch(() => null)) as {
              name?: string;
              sourceLabel?: string;
              tracks?: TrackItem[];
              error?: string;
            } | null;
            if (res.ok && data?.tracks?.length) {
              backendOk = true;
              setPreview({
                name: data.name || (lang === 'en' ? 'Imported Playlist' : 'เพลย์ลิสต์นำเข้า'),
                sourceLabel: data.sourceLabel || 'Playlist',
                tracks: data.tracks,
              });
              setCustomName(data.name || customName);
            } else if (data?.error) {
              serverErrorDetail = String(data.error);
            }
          }
        } catch {
          // Fall back to client-side extractor & public CORS proxy
        }
      }

      if (!backendOk) {
        const parsed = await importPlaylistClient({
          url: mode === 'url' ? urlInput.trim() : undefined,
          text: mode === 'text' ? textInput : undefined,
          name: customName.trim() || undefined,
          lang,
        });
        if (parsed && parsed.tracks.length > 0) {
          setPreview(parsed);
          setCustomName(parsed.name);
          return;
        }
        setErrorMsg(
          serverErrorDetail ||
            (lang === 'en'
              ? 'No tracks found from this link. Make sure the playlist is public, or try pasting the track list text directly.'
              : 'ไม่พบรายชื่อเพลงจากลิงก์นี้ กรุณาตรวจสอบว่าเพลย์ลิสต์เป็นสาธารณะ หรือสลับไปวางข้อความรายชื่อเพลงแทนครับ')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmSave = (playImmediately: boolean) => {
    if (!preview || !preview.tracks.length) return;
    const finalName =
      customName.trim() || preview.name || (lang === 'en' ? 'Imported Playlist' : 'เพลย์ลิสต์นำเข้า');
    onSavePlaylist(finalName, preview.tracks, playImmediately);
    resetForm();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Import Playlist' : 'นำเข้าเพลย์ลิสต์'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121215] text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400">
              <FolderInput size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">
                {lang === 'en' ? 'Import Playlist from Anywhere' : 'นำเข้าเพลย์ลิสต์จากทุกแหล่ง'}
              </h2>
              <p className="text-[11px] text-white/55 truncate">
                YouTube · YT Music · Spotify · Apple Music · SoundCloud · Deezer · CSV · M3U · JSON · Text
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={lang === 'en' ? 'Close modal' : 'ปิดหน้าต่าง'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="no-scrollbar flex-1 overflow-y-auto p-5 space-y-4">
          {/* Source Switcher */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#0b0b10] border border-white/[0.07] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('url');
                setErrorMsg('');
              }}
              className={`flex h-10 items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
                mode === 'url' ? 'bg-rose-500 text-white' : 'text-white/65 hover:text-white'
              }`}
            >
              <Link2 size={15} />
              <span>{lang === 'en' ? 'Paste URL' : 'วางลิงก์ (URL)'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('text');
                setErrorMsg('');
              }}
              className={`flex h-10 items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
                mode === 'text' ? 'bg-rose-500 text-white' : 'text-white/65 hover:text-white'
              }`}
            >
              <FileText size={15} />
              <span>{lang === 'en' ? 'Text / Upload File' : 'ข้อความ / อัปโหลดไฟล์'}</span>
            </button>
          </div>

          <form onSubmit={handleAnalyze} className="space-y-3.5">
            {mode === 'url' ? (
              <div className="space-y-2">
                <label htmlFor="import-url" className="block text-xs font-medium text-white/70">
                  {lang === 'en' ? 'Public Playlist or Album Link' : 'ลิงก์เพลย์ลิสต์หรืออัลบั้ม (สาธารณะ)'}
                </label>
                <input
                  id="import-url"
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'https://open.spotify.com/playlist/... or YouTube / Apple Music / SoundCloud'
                      : 'https://open.spotify.com/playlist/... หรือ YouTube / Apple Music / SoundCloud'
                  }
                  className="h-11 w-full rounded-xl bg-[#0b0b10] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-rose-400"
                />
                <p className="text-[11px] text-white/45 leading-relaxed">
                  {lang === 'en'
                    ? 'Supports Spotify, YouTube / YouTube Music, Apple Music, SoundCloud, Deezer, Audius, JioSaavn, and .m3u / .csv / .json links'
                    : 'รองรับลิงก์ Spotify, YouTube / YouTube Music, Apple Music, SoundCloud, Deezer, Audius, JioSaavn และลิงก์ไฟล์ .m3u / .csv / .json'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="import-text" className="text-xs font-medium text-white/70">
                    {lang === 'en'
                      ? 'Paste track list or upload a playlist file'
                      : 'วางรายชื่อเพลง หรืออัปโหลดไฟล์เพลย์ลิสต์'}
                  </label>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 text-[11px] font-semibold text-white/85 hover:bg-white/10 transition-colors"
                  >
                    <Upload size={13} />
                    <span>
                      {fileName
                        ? fileName
                        : lang === 'en'
                        ? 'Choose file (.csv, .m3u, .json, .txt)'
                        : 'เลือกไฟล์ (.csv, .m3u, .json, .txt)'}
                    </span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.csv,.m3u,.m3u8,.json,text/plain,text/csv,application/json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>

                <textarea
                  id="import-text"
                  rows={5}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? `Example:\nBillie Eilish - BIRDS OF A FEATHER\nThe Weeknd - Blinding Lights\nTaylor Swift - Cruel Summer\nOr paste raw CSV / M3U / JSON content`
                      : `ตัวอย่าง:\nBillie Eilish - BIRDS OF A FEATHER\nThe Weeknd - Blinding Lights\nThree Man Down - ฝนตกไหม\nหรือวางเนื้อหา CSV / M3U / JSON ได้ทันที`
                  }
                  className="w-full rounded-xl bg-[#0b0b10] border border-white/[0.1] p-3 text-xs leading-relaxed text-white placeholder:text-white/30 focus:outline-none focus:border-rose-400"
                />
              </div>
            )}

            <div>
              <label htmlFor="import-pl-name" className="block text-xs font-medium text-white/70 mb-1.5">
                {lang === 'en'
                  ? 'Playlist Name (Optional — auto-named if left blank)'
                  : 'ชื่อเพลย์ลิสต์ (ไม่บังคับ — ระบบจะตั้งให้อัตโนมัติถ้าเว้นว่าง)'}
              </label>
              <input
                id="import-pl-name"
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={lang === 'en' ? 'e.g. My Favorite Mix' : 'เช่น My Favorite Mix'}
                className="h-10 w-full rounded-xl bg-[#0b0b10] border border-white/[0.1] px-3.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-rose-400"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5 text-xs text-white/75">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-500 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-60 transition-colors"
            >
              {isLoading ? (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  <span>
                    {lang === 'en' ? 'Analyzing & fetching tracks...' : 'กำลังวิเคราะห์และดึงรายชื่อเพลง...'}
                  </span>
                </>
              ) : (
                <>
                  <Music2 size={17} />
                  <span>
                    {preview
                      ? lang === 'en'
                        ? 'Analyze Again'
                        : 'วิเคราะห์ใหม่อีกครั้ง'
                      : lang === 'en'
                      ? 'Fetch Playlist'
                      : 'ดึงข้อมูลเพลย์ลิสต์'}
                  </span>
                </>
              )}
            </button>
          </form>

          {/* Parsed Preview */}
          {preview && (
            <div className="space-y-3 rounded-2xl border border-white/[0.1] bg-[#0d0d12] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  <span className="truncate text-sm font-semibold text-white">
                    {customName.trim() || preview.name}
                  </span>
                </div>
                <span className="shrink-0 text-[11px] font-mono-tabular text-rose-400">
                  {preview.sourceLabel} · {preview.tracks.length} {lang === 'en' ? 'tracks' : 'เพลง'}
                </span>
              </div>

              <div className="no-scrollbar max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {preview.tracks.map((track, idx) => (
                  <div
                    key={`${track.id}-${idx}`}
                    className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] px-2.5 py-1.5"
                  >
                    <span className="w-5 text-center font-mono-tabular text-[11px] text-white/40 shrink-0">
                      {idx + 1}
                    </span>
                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-[#1a1a22]">
                      <ArtworkImage src={track.artwork} alt={track.title} className="h-full w-full" iconSize={14} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-white">{track.title}</p>
                      <p className="truncate text-[11px] text-white/55">{track.artist}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleConfirmSave(false)}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] text-xs font-semibold text-white hover:bg-white/12 transition-colors"
                >
                  <FolderInput size={15} />
                  <span>{lang === 'en' ? 'Save to Library' : 'บันทึกลงคลังเพลง'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleConfirmSave(true)}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl bg-rose-500 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
                >
                  <Play size={14} className="fill-white" />
                  <span>{lang === 'en' ? 'Save & Play Now' : 'บันทึกและเล่นเลย'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
