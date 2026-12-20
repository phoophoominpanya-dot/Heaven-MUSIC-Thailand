import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { installPackagedApiBridge } from './utils/apiBase';
import './index.css';

installPackagedApiBridge();

if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onNeedRefresh() {
        window.dispatchEvent(new CustomEvent('heaven:sw-need-refresh'));
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void registration.update().catch(() => {});
          }
        }, 60 * 60 * 1000);
      },
    });
  } else if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          void reg.unregister();
        }
      })
      .catch(() => {});
  }
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#09090c] px-6 text-center text-white">
          <h1 className="text-xl font-bold">Heaven Music</h1>
          <p className="mt-2 max-w-md text-sm text-white/65">
            เกิดข้อผิดพลาดชั่วคราวในการแสดงผล กรุณากดโหลดหน้าใหม่
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black hover:opacity-90"
          >
            โหลดหน้าใหม่
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
