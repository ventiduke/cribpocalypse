import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  return (
    <main style={{ fontFamily: 'Georgia, serif', padding: 32, color: '#f3ead2', background: '#0b2a21', minHeight: '100vh' }}>
      <h1>Cribpocalypse</h1>
      <p>Cribbage, augmented. The table is being set.</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
