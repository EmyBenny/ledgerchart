import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const rootEl = document.getElementById('root');

if (rootEl) {
  try {
    createRoot(rootEl).render(<App />);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const wrapper = document.createElement('div');
    wrapper.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;';
    const card = document.createElement('div');
    card.style.cssText =
      'max-width:520px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;';
    const title = document.createElement('h1');
    title.textContent = 'LedgerCart failed to load';
    title.style.cssText = 'font-size:18px;font-weight:700;margin:0 0 8px;';
    const body = document.createElement('p');
    body.textContent = message;
    body.style.cssText = 'font-size:13px;color:#475569;margin:0;word-break:break-word;';
    card.append(title, body);
    wrapper.appendChild(card);
    rootEl.replaceChildren(wrapper);
  }
}
