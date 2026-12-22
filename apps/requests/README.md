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
| `POST /mirror/v1/shared` | a practice owner's shared monthly hours per activity (see below) |
| `GET /mirror/v1/shared.csv` | all shared months as CSV, with the export token |

## Practice totals

A practice's Mirrors each add their time, once a day, to one total per month. The total is sealed
on the device with a key this service never receives, so it cannot be read here. For each
practice the service keeps a hash of the write token and, per month, the sealed text and a
version number, overwritten in place with no past versions (`src/practice.ts`). A write must name
the version it read, or it is refused with `409` and the Mirror reads again. Closing a practice
removes its months and refuses anything after with `410`. Months not written for 400 days are
removed.

## Shared hours

A practice owner can choose to share the practice's hours per activity for each finished month,
such as `{"sales": 41.5}`. Only the activities Mirror measures are accepted, to a tenth of an
hour; anything else, including any client or person, is refused (`src/shared.ts`). Each sharer is
known only by a random id and a hash of a random token made on the owner's computer, unrelated to
the practice code. A month is replaced in place; a remove call deletes everything for that id.
Months not replaced for 400 days are removed. The CSV export numbers sharers afresh each time.

Settings are environment variables, listed at the top of `src/main.ts`. Run it with
`node src/main.ts` (Node 24 or later), or build the `Dockerfile`. Keep `DATA_DIR` on persistent
storage.
