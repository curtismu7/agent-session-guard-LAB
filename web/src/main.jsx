import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '../standalone-ui.css';
import './top-menu/top-menu.css';
import './agent-run/agent-run.css';
import './evidence/evidence.css';
// Load Story control styles with the initial shell, before its lazy overlay injects styles.
import './story/story.css';
import './app.css';
createRoot(document.getElementById('root')).render(<App />);
