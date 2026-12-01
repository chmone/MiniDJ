// The Go Live panel's page. A placeholder until the panel itself is built.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div data-testid="live-root">GO LIVE</div>
  </StrictMode>,
);
