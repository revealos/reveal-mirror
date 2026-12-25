import {
  AutoModel,
  AutoTokenizer,
  env,
  type FeatureExtractionPipeline,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  pipeline,
  type Tensor,
} from '@huggingface/transformers';
import runtimeScript from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import runtimeBinary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { VALUES } from '../../lib/question-reader.ts';

/**
 * Mirror's two models run here, in a hidden page opened when one is needed: smart mode's, which
 * recognises pages, and the one that reads typed questions. The models and their runtime ship
 * inside Mirror and are read from the extension's own files: remote models are switched off, and
 * the content security policy lets this page connect to nothing but the extension itself. Each
 * model is let go after a spell without use, and the page closes itself after both have been.
 */
const PAGES = 'onnx-community/granite-embedding-small-english-r2-ONNX';
const QUESTIONS = 'mirror/question-reader';
const IDLE_MS = 10 * 60_000;
/** Questions come close together, and then not for a long while. */
const QUESTIONS_IDLE_MS = 3 * 60_000;

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL('/models/', location.href).href;
env.useBrowserCache = false;
// The WebAssembly runtime ships inside Mirror too. The library's own default, a public CDN, is
// taken out of the build (wxt.config.ts), and the content security policy would block it.
const wasm = env.backends.onnx.wasm;
if (wasm) {
  wasm.wasmPaths = { mjs: runtimeScript, wasm: runtimeBinary };
  wasm.numThreads = 1;
}

let model: Promise<FeatureExtractionPipeline> | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;

async function embed(text: string): Promise<number[]> {
  model ??= pipeline('feature-extraction', PAGES, { dtype: 'q8', device: 'wasm' });
  const output = await (await model)(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data as Float32Array);
}

let reader: Promise<[PreTrainedTokenizer, PreTrainedModel]> | null = null;
let readerIdle: ReturnType<typeof setTimeout> | undefined;

function openReader() {
  clearTimeout(readerIdle);
  readerIdle = setTimeout(async () => {
    // With nothing else open, closing the page gives back everything it held.
    if (!model) return window.close();
    const open = reader;
    reader = null;
    await (await open)?.[1].dispose();
  }, QUESTIONS_IDLE_MS);
  reader ??= Promise.all([
    AutoTokenizer.from_pretrained(QUESTIONS),
    AutoModel.from_pretrained(QUESTIONS, {
      dtype: 'q8',
      device: 'wasm',
      // Memory is given back after each question rather than held for the next.
      session_options: { enableCpuMemArena: false, enableMemPattern: false },
    }),
  ]).catch((e) => {
    reader = null;
    throw e;
  });
  return reader;
}

/** How likely each kind of question is, and each of its details. */
async function readQuestion(known: string, question: string): Promise<Record<string, number[]>> {
  const [tokenizer, net] = await openReader();
  const given = tokenizer(known, { text_pair: question, truncation: true, max_length: 512 });
  const out = (await net(given)) as Record<string, Tensor>;
  return Object.fromEntries(
    Object.keys(VALUES).map((f) => [f, Array.from((out[f] as Tensor).data as Float32Array)]),
  );
}

browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  const message = raw as {
    target?: string;
    type?: string;
    text?: unknown;
    known?: unknown;
    question?: unknown;
  } | null;
  if (message?.target !== 'offscreen' || sender.id !== browser.runtime.id) return;
  const { type, text, known, question } = message;
  let work: Promise<unknown>;
  if (type === 'smart-embed' && typeof text === 'string') work = embed(text.slice(0, 4000));
  else if (type === 'reader-open') work = openReader().then(() => true);
  else if (type === 'reader-read' && typeof known === 'string' && typeof question === 'string')
    work = readQuestion(known.slice(0, 600), question.slice(0, 400));
  else return;
  clearTimeout(idle);
  idle = setTimeout(() => window.close(), IDLE_MS);
  work.then(sendResponse, () => {
    sendResponse(null);
    // Once a model has failed, the library fails everything asked of it after. A new page starts afresh.
    setTimeout(() => window.close(), 50);
  });
  return true;
});
