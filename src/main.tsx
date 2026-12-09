import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme, followSystem, savedTheme } from './theme';
import './styles.css';

applyTheme(savedTheme());
followSystem(() => applyTheme(savedTheme()));
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
