import { createChatServer } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const server = createChatServer(config);
server.http.listen(config.port, () => {
  console.log(`Chat server listening on http://localhost:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void server.close().then(() => process.exit(0)));
}
