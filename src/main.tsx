import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { installPackagedApiBridge } from './utils/apiBase';
import './index.css';

installPackagedApiBridge();

if (typeof window !== 'undefined' && window.location.protocol !== 'file:') {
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
}

createRoot(document.getElementById('root')!).render(<App />);
