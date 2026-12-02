import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyReduceMotion } from './prefs';
import './styles.css';

applyReduceMotion(); // the stored accessibility choice applies before the first paint

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
