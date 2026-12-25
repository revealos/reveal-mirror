// Starts the requests service from environment settings.
//
//   PORT              port to listen on (default 8080)
//   DATA_DIR          folder for the requests file, on persistent storage (default ./data)
//   RETENTION_DAYS    days a request is kept before it is removed (default 365)
//   EXPORT_TOKEN      bearer token for the CSV export; unset switches it off
//   ALLOWED_ORIGINS   comma-separated extension origins allowed to send; unset allows any extension
//   NOTIFY_URL        optional address that receives {"text": ...} with the kind of request only

import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { practiceStore } from './practice.ts';
import { requestsServer } from './server.ts';
import { fileStore } from './store.ts';

const env = process.env;
const port = Number(env.PORT) || 8080;
const retentionDays = Number(env.RETENTION_DAYS) || 365;
const dataDir = env.DATA_DIR || './data';
// The comparison service keeps to a folder of its own. This folder is made at once so that it
// refuses this one, whichever of the two is started first.
if (existsSync(join(dataDir, 'benchmarks.sqlite')))
  throw new Error('This folder belongs to the comparison service. Give this one its own.');
mkdirSync(join(dataDir, 'practice'), { recursive: true });
const store = fileStore(dataDir, retentionDays);
// A practice month no Mirror has added to for this long is removed.
const practices = practiceStore(dataDir, 400);
const notifyUrl = env.NOTIFY_URL;

const server = requestsServer({
  store,
  practices,
  ...(env.EXPORT_TOKEN ? { exportToken: env.EXPORT_TOKEN } : {}),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  onReceived: ({ kind, mode }) => {
    if (!notifyUrl) return;
    fetch(notifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `New Mirror request: ${kind} (${mode})` }),
    }).catch(() => console.error('notice not sent'));
  },
});

const prune = () =>
  store.prune().then(
    (n) => n && console.log(`removed ${n} requests older than ${retentionDays} days`),
    () => console.error('prune failed'),
  );
const prunePractices = () =>
  practices.prune().then(
    (n) => n && console.log(`removed ${n} practice months no longer added to`),
    () => console.error('practice prune failed'),
  );
await prune();
await prunePractices();
setInterval(prunePractices, 86_400_000).unref();
setInterval(prune, 86_400_000).unref();

server.listen(port, () => console.log(`requests service listening on ${port}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
