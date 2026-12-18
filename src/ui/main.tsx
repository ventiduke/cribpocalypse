import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyLook } from './look';
import { loadApp } from './storage';
import './styles.css';

// Before anything is drawn: the stylesheet has no colours of its own.
applyLook(loadApp().settings.look);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
