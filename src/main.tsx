import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createPlatform } from './platform/platform';
import { App } from './ui/App';
import './ui/styles.css';

const root = createRoot(document.getElementById('root')!);

createPlatform()
  .then((platform) =>
    root.render(
      <StrictMode>
        <App platform={platform} />
      </StrictMode>,
    ),
  )
  .catch((e: unknown) => {
    // Startup failures (e.g. the data folder is not writable) get a readable message.
    const el = document.getElementById('root')!;
    el.textContent = `Branchloom could not start: ${e instanceof Error ? e.message : String(e)}`;
    el.className = 'fatal';
  });
