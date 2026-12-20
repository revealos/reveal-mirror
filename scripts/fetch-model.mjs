#!/usr/bin/env node
// Puts smart mode's model into the extension before a build. The files are pinned to one
// revision and checked against their SHA-256 hashes; a file already in place with the right hash
// is not fetched again. The WebAssembly runtime is bundled from the installed packages.
//
// Model: IBM Granite Embedding Small English R2 (Apache 2.0), quantised ONNX export.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicDir = join(root, 'apps/extension/public');

export const MODEL_ID = 'onnx-community/granite-embedding-small-english-r2-ONNX';
const REVISION = '1dc7835ba0cb9c76a3618d0bf0c427c97671b3c8';
const FILES = {
  'config.json': '1a1710c20911da8c96179716bf44058e54cca6fa7952cce77be83ef05edae3ee',
  'tokenizer.json': 'feeb83348dcb033bc6b9d2e1f7906ca9eb2d122845000c9416d894d7c2927149',
  'tokenizer_config.json': 'ce06781b38bb393db68c9e0709bddd31ef5d88f2c6fbb3fd9f369778fb85e451',
  'special_tokens_map.json': 'ea97ecdbcc73713039d8d64dbb05e3689495c96657fbd9a18f5bed381be81049',
  'onnx/model_quantized.onnx': 'a3fad524afc3f060216a8ddbb1ac89c9b6498fba8995b5718bde879076a2e9ba',
  'onnx/model_quantized.onnx_data':
    '1f4cf47e4adec7f7ae09db03d071ba8667e07f9a4203142c7efa8d37fe453597',
};
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const [file, hash] of Object.entries(FILES)) {
  const dest = join(publicDir, 'models', MODEL_ID, file);
  if (existsSync(dest) && sha256(readFileSync(dest)) === hash) continue;
  const url = `https://huggingface.co/${MODEL_ID}/resolve/${REVISION}/${file}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== hash) throw new Error(`${file}: hash does not match the pinned file`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, buf);
  console.log(`fetched ${file}`);
}

console.log('smart mode model is in place');
