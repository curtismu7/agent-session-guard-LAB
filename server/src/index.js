import { createApp } from './app.js';
const port = Number(process.env.PORT || 7845);
createApp().listen(port, '127.0.0.1', () => console.log(`agent-session-guard-LAB listening on http://127.0.0.1:${port}`));
