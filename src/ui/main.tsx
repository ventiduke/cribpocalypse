import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Crash } from './components/Crash';
import { UpdateNotice } from './components/UpdateNotice';
import { applyLook } from './look';
import { loadApp } from './storage';
import { startUpdates } from './update';
import './styles.css';

// Before anything is drawn: the stylesheet has no colours of its own.
applyLook(loadApp().settings.look);
startUpdates();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Crash><App /></Crash>
    <UpdateNotice />
  </StrictMode>,
);
