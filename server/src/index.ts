import { createApp } from './app.js';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET must be set');
  process.exit(1);
}
const port = Number(process.env.PORT) || 4000;
createApp().listen(port, () => {
  console.log(`HIMS API listening on :${port}`);
});
