import {createRoot} from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {registerAutoUpdateServiceWorker} from './utils/pwaUpdate.ts';
import {applyTheme, loadTheme} from './utils/theme.ts';
import './index.css';

applyTheme(loadTheme());
registerAutoUpdateServiceWorker();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
