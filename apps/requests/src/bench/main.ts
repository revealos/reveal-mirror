// Starts the comparison service from environment settings. It is separate from the requests
// service: its own process, port and folder. A new copy starts empty.
//
//   PORT              port to listen on (default 8081)
//   BENCH_DIR         folder for its file, on persistent storage (default ./benchmarks)
//   ADDRESS_HEADER    header in which the proxy in front gives the caller's address, such as x-real-ip
//   ALLOWED_ORIGINS   comma-separated extension origins allowed to call; unset allows any extension
import { benchServer } from './server.ts';
import { openStore, Refused } from './store.ts';

const env = process.env;
const port = Number(env.PORT) || 8081;

const open = () => {
  try {
    return openStore(env.BENCH_DIR || './benchmarks');
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.error(error.message);
    process.exit(1);
  }
};
const store = open();
const server = benchServer({
  store,
  ...(env.ADDRESS_HEADER ? { addressHeader: env.ADDRESS_HEADER } : {}),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
});

const prune = () => {
  try {
    const n = store.prune();
    if (n) console.log(`removed ${n} rows past their last day`);
  } catch {
    console.error('prune failed');
  }
};
prune();
setInterval(prune, 86_400_000).unref();

server.listen(port, () => console.log(`comparison service listening on ${port}`));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () =>
    server.close(() => {
      store.close();
      process.exit(0);
    }),
  );
}
