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

  const btnTone = isFullPlayerOpen
    ? 'text-white/75 hover:text-white'
    : 'text-zinc-600 dark:text-white/70 hover:text-zinc-950 dark:hover:text-white';

  return (
    <div
      className="pointer-events-none fixed top-0 left-0 right-0 z-[60] flex h-9 items-center justify-end px-2.5 bg-transparent select-none"
    >
      {hasNativeShellControls && !isFullPlayerOpen && (
        <div
          onDoubleClick={() => void handleToggleMaximize()}
          style={dragStyle}
          className="pointer-events-auto flex-1 h-full"
          aria-hidden="true"
        />
      )}
      <div
        style={noDragStyle}
        onDoubleClick={(e) => e.stopPropagation()}
        className="pointer-events-auto flex items-center gap-1.5"
      >
        {hasNativeShellControls && (
          <button
            type="button"
            onClick={() => void minimizeWindow()}
            aria-label={labels.minimize}
            title={labels.minimize}
            style={{ ['--win-accent' as string]: accentColor }}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors duration-150 ${btnTone} hover:bg-[color-mix(in_srgb,var(--win-accent)_22%,transparent)]`}
          >
            <Minus size={13} strokeWidth={2.2} />
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleToggleMaximize()}
          aria-label={labels.maximize}
          title={labels.maximize}
          style={{ ['--win-accent' as string]: accentColor }}
          className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors duration-150 ${btnTone} hover:bg-[color-mix(in_srgb,var(--win-accent)_22%,transparent)]`}
        >
          {isMaximized ? <Copy size={11} strokeWidth={2.2} /> : <Square size={11} strokeWidth={2.2} />}
        </button>

        {hasNativeShellControls && (
          <button
            type="button"
            onClick={() => void closeWindow()}
            aria-label={labels.close}
            title={labels.close}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 dark:text-white/75 hover:bg-rose-500 hover:text-white transition-colors duration-150"
          >
            <X size={13.5} strokeWidth={2.2} />
          </button>
        )}
      </div>
    </div>
  );
};
