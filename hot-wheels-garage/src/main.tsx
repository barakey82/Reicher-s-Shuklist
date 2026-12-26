import '@fontsource/racing-sans-one/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary
      fallback={
        <div className="grid h-full place-content-center gap-4 p-8 text-center">
          <h1 className="font-display text-3xl">Flat tire!</h1>
          <p className="text-muted">Something broke, but your cars are safe.</p>
          <button className="btn track-slab" onClick={() => location.reload()}>
            Restart the garage
          </button>
        </div>
      }
    >
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
