import {createRoot} from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {PrivacyPage} from './components/PrivacyPage.tsx';
import {registerAutoUpdateServiceWorker} from './utils/pwaUpdate.ts';
import {applyTheme, loadTheme} from './utils/theme.ts';
import './index.css';

applyTheme(loadTheme());
registerAutoUpdateServiceWorker();

const isPrivacyPath =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/privacy' ||
    window.location.pathname === '/privacy/');

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {isPrivacyPath ? <PrivacyPage /> : <App />}
  </ErrorBoundary>
);
