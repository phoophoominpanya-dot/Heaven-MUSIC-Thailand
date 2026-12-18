import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  LifeBuoy,
  Mail,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import type { HelpCenterIssue } from '../types/music';

interface HelpCenterModalProps {
  issue: HelpCenterIssue | null;
  isRetrying?: boolean;
  onClose: () => void;
  onRetryPlayback: (track: HelpCenterIssue['track']) => void;
  onSkipTrack?: () => void;
  onNotify?: (msg: string) => void;
}

const SUPPORT_EMAIL = 'phoopeach456@gmail.com';

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({
  issue,
  isRetrying = false,
  onClose,
  onRetryPlayback,
  onSkipTrack,
  onNotify,
}) => {
  const { lang } = useI18n();
  const [copied, setCopied] = useState(false);

  const reportPayload = useMemo(() => {
    if (!issue) return '';
    const checkSummary = issue.checks
      .map((c) => `- [${c.status.toUpperCase()}] ${c.label}: ${c.detail}`)
      .join('\n');

    return [
      'Heaven Music - Issue Diagnostic Report',
      '--------------------------------------',
      `Track Title : ${issue.track.title}`,
      `Artist      : ${issue.track.artist}`,
      `Track ID    : ${issue.track.id} (${issue.track.source})`,
      `Page / View : ${issue.pageContext}`,
      `Error Detail: ${issue.errorMessage}`,
      `Device / OS : ${issue.deviceInfo}`,
      `Timestamp   : ${issue.timestamp}`,
      '',
      'Pre-Play Health Check Results:',
      checkSummary,
    ].join('\n');
  }, [issue]);

  if (!issue) return null;

  const subject = `[Heaven Music Support] Playback Issue: ${issue.track.title} - ${issue.track.artist}`;
  const mailtoHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(reportPayload)}`;

  const handleCopyReport = async () => {
    try {
      await navigator.clipboard.writeText(reportPayload);
      setCopied(true);
      onNotify?.(
        lang === 'en'
          ? 'Diagnostic report copied to clipboard'
          : 'คัดลอกรายละเอียดรายงานปัญหาแล้ว'
      );
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify?.(
        lang === 'en'
          ? `Please email ${SUPPORT_EMAIL}`
          : `กรุณาส่งอีเมลไปยัง ${SUPPORT_EMAIL}`
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'en' ? 'Help Center' : 'ศูนย์ช่วยเหลือ Heaven Music'}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-3xl bg-white dark:bg-[#14141c] text-zinc-900 dark:text-white border border-zinc-200 dark:border-white/12 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 border-b border-zinc-200/80 dark:border-white/[0.08]">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-500">
              <LifeBuoy size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight">
                {lang === 'en' ? 'Playback Help Center' : 'ศูนย์ช่วยเหลือ & ตรวจสอบระบบ'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-white/60 mt-0.5">
                {lang === 'en'
                  ? 'Auto-recovery tried alternate sources but could not resolve this issue.'
                  : 'ระบบตรวจสอบและพยายามสลับแหล่งเล่นสำรองอัตโนมัติแล้ว แต่ยังไม่สามารถแก้ไขได้'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close Help Center' : 'ปิดหน้าต่างช่วยเหลือ'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-600 dark:text-white/75 hover:bg-zinc-200 dark:hover:bg-white/15 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[65vh] overflow-y-auto px-5 py-4 space-y-4">
          {/* Affected Track & Context */}
          <div className="rounded-2xl bg-zinc-100/85 dark:bg-white/[0.05] border border-zinc-200/70 dark:border-white/[0.07] p-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-500 dark:text-white/55">
                {lang === 'en' ? 'Track' : 'เพลงที่พบปัญหา'}
              </span>
              <span className="font-semibold text-zinc-900 dark:text-white truncate max-w-[70%] text-right">
                {issue.track.title} — {issue.track.artist}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-500 dark:text-white/55">
                {lang === 'en' ? 'Page / Feature' : 'หน้า / ฟีเจอร์'}
              </span>
              <span className="text-zinc-800 dark:text-white/85 truncate max-w-[70%] text-right">
                {issue.pageContext}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-zinc-500 dark:text-white/55">
                {lang === 'en' ? 'Device & Time' : 'อุปกรณ์ & เวลา'}
              </span>
              <span className="text-zinc-700 dark:text-white/75 truncate max-w-[70%] text-right">
                {issue.deviceInfo}
              </span>
            </div>
            <div className="pt-1 border-t border-zinc-200/70 dark:border-white/[0.06] text-rose-600 dark:text-rose-300 font-medium break-words">
              {issue.errorMessage}
            </div>
          </div>

          {/* Pre-Play Health Check Breakdown */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-white/50">
              {lang === 'en' ? 'Diagnostic Checks' : 'ผลการตรวจสอบก่อนเล่น'}
            </p>
            <div className="space-y-1.5">
              {issue.checks.map((chk) => {
                const Icon =
                  chk.status === 'ok'
                    ? CheckCircle2
                    : chk.status === 'degraded'
                    ? AlertTriangle
                    : XCircle;
                const colorCls =
                  chk.status === 'ok'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : chk.status === 'degraded'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400';

                return (
                  <div
                    key={chk.key}
                    className="flex items-start gap-2.5 rounded-xl bg-zinc-50 dark:bg-white/[0.03] border border-zinc-200/60 dark:border-white/[0.05] px-3 py-2 text-xs"
                  >
                    <Icon size={15} className={`mt-0.5 shrink-0 ${colorCls}`} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-zinc-900 dark:text-white">{chk.label}</p>
                      <p className="text-zinc-500 dark:text-white/60 break-words">{chk.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Email Notice */}
          <p className="text-[11.5px] leading-relaxed text-zinc-500 dark:text-white/55">
            {lang === 'en'
              ? `Send this diagnostic report directly to ${SUPPORT_EMAIL} so we can fix broken links or API issues right away.`
              : `กดปุ่มส่งรายงานเพื่อแจ้งรายละเอียดครบถ้วนไปยัง ${SUPPORT_EMAIL} ให้ทีมพัฒนาแก้ไขได้ทันที`}
          </p>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-4 bg-zinc-50/90 dark:bg-white/[0.03] border-t border-zinc-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isRetrying}
              onClick={() => onRetryPlayback(issue.track)}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <RefreshCw size={14} className={isRetrying ? 'animate-spin' : ''} />
              <span>{lang === 'en' ? 'Retry Playback' : 'ลองเล่นซ้ำ'}</span>
            </button>

            {onSkipTrack && (
              <button
                type="button"
                onClick={() => {
                  onSkipTrack();
                  onClose();
                }}
                className="inline-flex h-10 items-center rounded-full border border-zinc-300 dark:border-white/15 px-3.5 text-xs font-semibold text-zinc-700 dark:text-white/80 hover:bg-zinc-200/60 dark:hover:bg-white/10 transition-colors"
              >
                {lang === 'en' ? 'Skip Track' : 'ข้ามเพลง'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-zinc-300 dark:border-white/15 px-3.5 text-xs font-semibold text-zinc-700 dark:text-white/85 hover:bg-zinc-200/60 dark:hover:bg-white/10 transition-colors"
            >
              {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              <span>{copied ? (lang === 'en' ? 'Copied' : 'คัดลอกแล้ว') : lang === 'en' ? 'Copy Report' : 'คัดลอก'}</span>
            </button>

            <a
              href={mailtoHref}
              onClick={() =>
                onNotify?.(
                  lang === 'en'
                    ? `Opening email draft to ${SUPPORT_EMAIL}`
                    : `กำลังเปิดร่างอีเมลถึง ${SUPPORT_EMAIL}`
                )
              }
              className="inline-flex h-10 items-center gap-2 rounded-full bg-rose-500 px-4 text-xs font-semibold text-white hover:bg-rose-600 transition-colors"
            >
              <Mail size={14} />
              <span>{lang === 'en' ? 'Report to Support' : 'ส่งรายงานปัญหา'}</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
