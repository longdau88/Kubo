import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { installVitePreloadErrorHandler } from './core/runtime/chunkRecovery';
import { flushWorkspaceSessionNow } from './store/useKuboStore';

installVitePreloadErrorHandler(() => {
  flushWorkspaceSessionNow();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
