import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

function Dashboard() {
  return (
    <main>
      <h1>Mirror dashboard</h1>
      <p>No activity has been recorded on this device.</p>
    </main>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Dashboard />
    </StrictMode>,
  );
}
