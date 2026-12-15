import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/inter/latin-400';
import '@fontsource/inter/latin-600';
import '@fontsource/inter/latin-700';
import '@fontsource/space-mono/latin-400';
import '@fontsource/space-mono/latin-700';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
