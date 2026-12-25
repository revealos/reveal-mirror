// Downloads one of the models in models.mjs into lab-data/, which is not part of the repository:
//   node eval/model/fetch.mjs qwen-2b
// A file already there with the right hash is kept; one with the wrong hash is refused.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, open, rename, stat, statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS } from './models.mjs';

const name = process.argv[2];
const model = MODELS[name];
if (!model) throw new Error(`Say which model: ${Object.keys(MODELS).join(', ')}`);
const root = join(fileURLToPath(new URL('../..', import.meta.url)), 'lab-data/models', model.id);
await mkdir(root, { recursive: true });
const total = Object.values(model.files).reduce((s, [size]) => s + size, 0);
const { bavail, bsize } = await statfs(root);
if (bavail * bsize < total * 2) throw new Error('Not enough free space to do this safely');
console.log(`${model.id} at ${model.revision.slice(0, 8)}: ${(total / 1e9).toFixed(2)} GB`);

async function hashOf(path) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(path)) hash.update(part);
  return hash.digest('hex');
}

const started = Date.now();
let done = 0;
let shown = 0;
for (const [file, [size, hash]] of Object.entries(model.files)) {
  const path = join(root, file);
  if (existsSync(path) && (await stat(path)).size === size && (await hashOf(path)) === hash) {
    done += size;
    continue;
  }
  await mkdir(dirname(path), { recursive: true });
  const part = `${path}.part`;
  const res = await fetch(`https://huggingface.co/${model.id}/resolve/${model.revision}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const out = await open(part, 'w');
  const sum = createHash('sha256');
  let got = 0;
  for await (const bytes of res.body) {
    got += bytes.length;
    if (got > size) throw new Error(`${file}: larger than the pinned file`);
    sum.update(bytes);
    await out.write(bytes);
    done += bytes.length;
    if (done - shown > 1e8) {
      shown = done;
      console.log(
        `  ${((100 * done) / total).toFixed(0)}% after ${((Date.now() - started) / 1000).toFixed(0)} s`,
      );
    }
  }
  await out.close();
  if (sum.digest('hex') !== hash) throw new Error(`${file}: hash does not match the pinned file`);
  await rename(part, path);
}
console.log(`ready in ${((Date.now() - started) / 1000).toFixed(0)} s`);
