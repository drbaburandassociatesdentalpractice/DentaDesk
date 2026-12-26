import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: false,
      onRegisterError() {
        // Non-fatal in sandboxed iframe environments
      },
    });
  } catch {
    // Ignore registration errors in unsupported contexts
  }
}

createRoot(document.getElementById('root')!).render(<App />);
