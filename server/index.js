import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.js';
import { createApp } from './app.js';
import { createNoosSync, noosConfigFromEnv } from './noos.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const postgres = process.env.DIALOGUES_STORE === 'postgres';
const config = noosConfigFromEnv();
if (postgres && !process.env.DIALOGUES_DATABASE_URL) throw new Error('DIALOGUES_DATABASE_URL required');
if (postgres && (config.enabled || process.env.DIALOGUES_PG_NOOS_SYNC === '1') &&
    !(config.enabled && process.env.DIALOGUES_PG_NOOS_SYNC === '1')) throw new Error('Configure PostgreSQL sync and its destination together');
const store = postgres ? (await import('./pg-store.js')).postgresStore(process.env.DIALOGUES_DATABASE_URL) : openStore(process.env.DIALOGUES_DB || join(root, 'data', 'dialogues.sqlite'));
const noos = createNoosSync(store, config);
const server = createApp(store, root, { noos }).listen(Number(process.env.API_PORT || 7845), process.env.API_HOST || '127.0.0.1', () => {
  console.log('Deep Dialogues ready');
  // Reconcile published dialogues with Noos in the background; serving never waits on Noos.
  if (noos.enabled) noos.syncAll().then(r => console.log(`Noos sync: ${r.filter(x => x.state === 'error').length} errors of ${r.length}`)).catch(e => console.error('Noos sync failed:', e.message));
});
if (noos.enabled) {
  setInterval(() => { noos.syncRetry().catch(e => console.error('Noos retry failed:', e.message)); }, 5 * 60 * 1000).unref();
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(async () => { if (postgres) await store.close(); else store.db.close(); process.exit(0); }));
