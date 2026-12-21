// Starts the requests service from environment settings.
//
//   PORT              port to listen on (default 8080)
//   DATA_DIR          folder for the requests file, on persistent storage (default ./data)
//   RETENTION_DAYS    days a request is kept before it is removed (default 365)
//   EXPORT_TOKEN      bearer token for the CSV exports; unset switches them off
//   ALLOWED_ORIGINS   comma-separated extension origins allowed to send; unset allows any extension
//   NOTIFY_URL        optional address that receives {"text": ...} with the kind of request only

import { practiceStore } from './practice.ts';
import { requestsServer } from './server.ts';
import { sharedStore } from './shared.ts';
import { fileStore } from './store.ts';

const env = process.env;
const port = Number(env.PORT) || 8080;
const retentionDays = Number(env.RETENTION_DAYS) || 365;
const store = fileStore(env.DATA_DIR || './data', retentionDays);
// A practice month no Mirror has added to for this long is removed.
const practices = practiceStore(env.DATA_DIR || './data', 400);
// Shared hours per activity not replaced for this long are removed.
const shared = sharedStore(env.DATA_DIR || './data', 400);
const notifyUrl = env.NOTIFY_URL;

const server = requestsServer({
  store,
  practices,
  shared,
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
const pruneShared = () =>
  shared.prune().then(
    (n) => n && console.log(`removed ${n} shared months no longer replaced`),
    () => console.error('shared prune failed'),
  );
await prune();
await prunePractices();
await pruneShared();
setInterval(prunePractices, 86_400_000).unref();
setInterval(pruneShared, 86_400_000).unref();
setInterval(prune, 86_400_000).unref();

server.listen(port, () => console.log(`requests service listening on ${port}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
