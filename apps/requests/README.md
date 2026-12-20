# Requests service

The service behind Mirror's request form. When someone presses Send on a request for a review,
help setting up or an answer by email, Mirror posts the form to
`https://api.revealos.com/mirror/v1/requests` and this service keeps it until it is answered.

What it accepts is exactly what the form shows (see `src/validate.ts`); any other field is
refused. It keeps each request for `RETENTION_DAYS` (365 by default) and then removes it. It does
not log request bodies or keep sender addresses: an address is used only to limit how often one
sender can post, held in memory as a salted hash and forgotten within a day.

| Route | |
|---|---|
| `POST /mirror/v1/requests` | a request from Mirror; `201` when kept |
| `GET /mirror/v1/requests.csv` | all kept requests as CSV, with `Authorization: Bearer <EXPORT_TOKEN>` |
| `GET /mirror/v1/health` | `200` when running |

Settings are environment variables, listed at the top of `src/main.ts`. Run it with
`node src/main.ts` (Node 24 or later), or build the `Dockerfile`. Keep `DATA_DIR` on persistent
storage.
