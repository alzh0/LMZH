import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { EngineLogWindow } from './server/EngineLog';
import { applyTheme, followSystem, savedTheme } from './theme';
import './styles.css';

applyTheme(savedTheme());
followSystem(() => applyTheme(savedTheme()));
// The engine log's own window (Local server › Engine log › Pop out) shows only the log.
const popLog = new URLSearchParams(location.search).get('view') === 'engine-log';
createRoot(document.getElementById('root')!).render(<StrictMode>{popLog ? <EngineLogWindow /> : <App />}</StrictMode>);
