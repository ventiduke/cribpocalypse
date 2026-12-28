import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Crash } from './components/Crash';
import { Turn } from './components/Turn';
import { UpdateNotice } from './components/UpdateNotice';
import { applyLook } from './look';
import { startApp } from './native';
import { speak } from './speak';
import { loadApp } from './storage';
import { startUpdates } from './update';
import './styles.css';

// Before anything is drawn: the stylesheet has no colours of its own.
applyLook(loadApp().settings.look);
startUpdates();
startApp();

// The words come first, so nothing is said in the wrong language.
void speak(loadApp().settings.language).then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Crash><App /></Crash>
    <UpdateNotice />
    <Turn />
  </StrictMode>,
));
