import {createRoot} from 'react-dom/client';
import './index.css';
import 'katex/dist/katex.min.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('NEXORA could not find its application root.');
const root = createRoot(rootElement);
void import('./App.tsx').then(({ default: App }) => {
  root.render(<App />);
}).catch((error: unknown) => {
  console.error('NEXORA failed to start:', error);
  const detail = error instanceof Error ? error.message : String(error);
  rootElement.innerHTML = `<main style="min-height:100vh;background:#020617;color:#e2e8f0;padding:2rem;font:16px system-ui"><h1>NEXORA could not start</h1><p>The app hit a startup error. Refresh the page; if it continues, share this detail with support:</p><pre style="white-space:pre-wrap;color:#fda4af">${detail.replace(/[&<>]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!)}</pre></main>`;
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.warn('NEXORA offline cache could not be enabled:', error);
    });
  });
}
