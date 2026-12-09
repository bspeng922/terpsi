import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { translateText } from './i18n';
import './index.css';

window.addEventListener('error', (event) => {
  console.error('[Terpsi:error]', event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  console.error('[Terpsi:unhandledrejection]', event.reason);
});

const root = createRoot(document.getElementById('root')!);
if (window.terpsi) {
  root.render(
    <ErrorBoundary label={translateText('Terpsi Desktop Companion')} compact>
      <App />
    </ErrorBoundary>,
  );
} else {
  root.render(<p className="desktop-launch-notice">{translateText('Please launch via npm run dev or the Terpsi desktop app.')}</p>);
}
