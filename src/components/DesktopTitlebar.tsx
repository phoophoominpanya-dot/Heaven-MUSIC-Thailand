import React, { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { useI18n } from '../i18n/useTranslation';
import {
  closeWindow,
  detectDesktopRuntime,
  isDesktopWindowEnvironment,
  minimizeWindow,
  subscribeDesktopWindowEnvironment,
  subscribeWindowState,
  toggleMaximizeWindow,
  type DesktopRuntime,
} from '../utils/windowBridge';

interface DesktopTitlebarProps {
  accentColor: string;
  isFullPlayerOpen?: boolean;
}

export const DesktopTitlebar: React.FC<DesktopTitlebarProps> = ({
  accentColor,
  isFullPlayerOpen = false,
}) => {
  const { lang } = useI18n();
  const [isMaximized, setIsMaximized] = useState(false);
  const [isDesktopWindow, setIsDesktopWindow] = useState<boolean>(() => isDesktopWindowEnvironment());
  const [runtime, setRuntime] = useState<DesktopRuntime>(() => detectDesktopRuntime());

  useEffect(() => {
    const unsubWin = subscribeWindowState(setIsMaximized);
    const unsubEnv = subscribeDesktopWindowEnvironment((isDesktop) => {
      setIsDesktopWindow(isDesktop);
      setRuntime(detectDesktopRuntime());
    });
    return () => {
      unsubWin();
      unsubEnv();
    };
  }, []);

  // Always hide window controls on phones, Android/Windows tablets, and iPads
  if (!isDesktopWindow) {
    return null;
  }

  const hasNativeShellControls = runtime !== 'browser';

  const handleToggleMaximize = async () => {
    const next = await toggleMaximizeWindow();
    setIsMaximized(next);
  };

  const labels = {
    minimize: lang === 'en' ? 'Minimize' : 'ย่อหน้าต่าง',
    maximize: isMaximized
      ? lang === 'en'
        ? 'Restore'
        : 'คืนขนาดหน้าต่าง'
      : lang === 'en'
      ? 'Maximize'
      : 'ขยายเต็มจอ',
    close: lang === 'en' ? 'Close' : 'ปิดหน้าต่าง',
  };

  const dragStyle = hasNativeShellControls
    ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties)
    : undefined;
  const noDragStyle = hasNativeShellControls
    ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties)
    : undefined;

  return (
    <div
      data-tauri-drag-region={hasNativeShellControls ? true : undefined}
      onDoubleClick={() => void handleToggleMaximize()}
      style={dragStyle}
      className={`${hasNativeShellControls ? 'pywebview-drag-region ' : ''}flex h-[34px] shrink-0 items-center justify-between pl-4 pr-1 select-none z-50 transition-colors duration-300 ${
        isFullPlayerOpen
          ? 'bg-[#09090c]/88 text-white border-b border-white/[0.08] backdrop-blur-md'
          : 'bg-[#f5f6f8] dark:bg-[#09090c] text-zinc-700 dark:text-white/80 border-b border-zinc-200/80 dark:border-white/[0.06]'
      }`}
    >
      <div className="flex items-center gap-2 pointer-events-none">
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full shrink-0"
          style={{ backgroundColor: accentColor }}
        />
        <span className="font-display text-[11.5px] font-semibold tracking-tight opacity-85">
          Heaven Music
        </span>
      </div>

      <div
        style={noDragStyle}
        onDoubleClick={(e) => e.stopPropagation()}
        className="flex items-center h-full"
      >
        {hasNativeShellControls && (
          <button
            type="button"
            onClick={() => void minimizeWindow()}
            aria-label={labels.minimize}
            title={labels.minimize}
            className={`flex h-full w-10 items-center justify-center transition-colors ${
              isFullPlayerOpen
                ? 'text-white/75 hover:bg-white/10 hover:text-white'
                : 'text-zinc-600 dark:text-white/70 hover:bg-zinc-200/80 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            <Minus size={13} strokeWidth={2} />
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleToggleMaximize()}
          aria-label={labels.maximize}
          title={labels.maximize}
          className={`flex h-full w-10 items-center justify-center transition-colors ${
            isFullPlayerOpen
              ? 'text-white/75 hover:bg-white/10 hover:text-white'
              : 'text-zinc-600 dark:text-white/70 hover:bg-zinc-200/80 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          {isMaximized ? <Copy size={11} strokeWidth={2} /> : <Square size={11} strokeWidth={2} />}
        </button>

        {hasNativeShellControls && (
          <button
            type="button"
            onClick={() => void closeWindow()}
            aria-label={labels.close}
            title={labels.close}
            className="flex h-full w-11 items-center justify-center text-zinc-600 dark:text-white/75 hover:bg-rose-500 hover:text-white transition-colors"
          >
            <X size={14} strokeWidth={2} />
          </button>
        )}
      </div>
    </div>
  );
};
