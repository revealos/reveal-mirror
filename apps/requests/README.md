# Requests service

The service behind Mirror's request form. When someone presses Send on a request for a review,
help setting up or an answer by email, Mirror posts the form to
`https://api.revealos.com/mirror/v1/requests` and this service keeps it until it is answered.

What it accepts is exactly what the form shows (see `src/validate.ts`); any other field is
refused. It keeps each request for `RETENTION_DAYS` (365 by default) and then removes it. It does
not log request bodies or write sender addresses to disk: an address is used only to limit how often
one sender can post, held in memory as a salted hash and forgotten about a day after its last request.
The host in front of the service logs connections itself, including the sender's address; see
"Connection records" in [the privacy model](../../docs/PRIVACY-MODEL.md).

| Route | |
|---|---|
| `POST /mirror/v1/requests` | a request from Mirror; `201` when kept |
| `GET /mirror/v1/requests.csv` | all kept requests as CSV, with `Authorization: Bearer <EXPORT_TOKEN>` |
| `GET /mirror/v1/health` | `200` when running |
| `POST /mirror/v1/practice` | read, write or close a practice's sealed month (see below) |

## Practice totals

A practice's Mirrors each add their time, once a day, to one total per month. The total is sealed
on the device with a key this service never receives, so it cannot be read here. For each
practice the service keeps a hash of the write token and, per month, the sealed text and a
version number, overwritten in place with no past versions (`src/practice.ts`). A write must name
the version it read, or it is refused with `409` and the Mirror reads again. Closing a practice
removes its months and refuses anything after with `410`. Months not written for 400 days are
removed.

## Comparisons between practices

`src/bench` is a separate service with its own process and storage. **It is not deployed, and no released
Mirror has an address for it.** It takes a few rounded figures a month from practices that agreed, and
publishes a summary once at least 20 of them are in a group. What it accepts is `src/bench/contract.ts`,
a copy of the one in `packages/core`; a test fails if they differ.

| Route | |
|---|---|
| `POST /mirror/v1/benchmarks/contribute` | join, put, drop or leave; `403` for an unknown invitation or token, `409` for one out of its days or older than something already done |
| `GET /mirror/v1/benchmarks/releases` | the published summaries, the same for everyone |
| `GET /mirror/v1/health` | `200` when running |

Run it with `pnpm bench` here. `PORT` (8081), `BENCH_DIR`, `ADDRESS_HEADER` and `ALLOWED_ORIGINS` are read
from the environment. `BENCH_DIR` must not be the other service's `DATA_DIR`; it refuses to start if it is.
Invitations, building, publishing and withdrawing a summary are done by hand with
`pnpm bench:operator`, which has no address on the network.

To see it work with made-up practices, from the top of the repository:

```bash
node scripts/bench/demo.mjs
```

## Running it

Settings are environment variables, listed at the top of `src/main.ts`. Run it with
`node src/main.ts` (Node 24 or later), or build the `Dockerfile`. Keep `DATA_DIR` on persistent
storage.
