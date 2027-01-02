import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { applyDocumentTheme, readStoredTheme } from './hooks/useTheme';
import './index.css';

applyDocumentTheme(readStoredTheme());

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        void updateSW(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        const checkUpdate = () => {
          if (navigator.onLine) {
            void registration.update().catch(() => {});
          }
        };
        window.setInterval(checkUpdate, 15 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkUpdate();
        });
      },
      onRegisterError() {
        // Non-fatal in sandboxed iframe environments
      },
    });
  } catch {
    // Ignore registration errors in unsupported contexts
  }
}

createRoot(document.getElementById('root')!).render(<App />);
