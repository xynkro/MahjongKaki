import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// Self-hosted fonts (bundled + precached → fully offline, no Google CDN).
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/nunito/wght.css';
import { applyTheme } from './lib/theme';
import './styles/index.css';

applyTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Fade out the launch splash once the app has mounted.
const splash = document.getElementById('splash');
if (splash) {
  splash.style.pointerEvents = 'none';
  // setTimeout (not rAF) so the splash always clears even if the tab is
  // backgrounded/throttled during load (rAF is paused in background tabs).
  setTimeout(() => {
    splash.style.opacity = '0';
    setTimeout(() => splash.remove(), 450);
  }, 80);
}
