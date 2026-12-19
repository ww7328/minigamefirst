#!/usr/bin/env node
/** 后端启动入口：node server/src/index.mjs（环境变量见 docs/m1-acceptance.md） */
import { createGameServer } from './server.mjs';

const port = Number(process.env.PORT ?? 8787);
const app = createGameServer({
  dbPath: process.env.DB_PATH ?? '/data/home-for-dinner.sqlite',
  secret: process.env.TOKEN_SECRET,
  trustProxy: process.env.TRUST_PROXY === '1',
});

const addr = await app.listen(port, process.env.HOST ?? '0.0.0.0');
console.log(`[server] listening on ${typeof addr === 'object' && addr ? `${addr.address}:${addr.port}` : addr}`);

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[server] ${signal} received, shutting down`);
  await app.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
