import { env, type FeatureExtractionPipeline, pipeline } from '@huggingface/transformers';
import runtimeScript from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import runtimeBinary from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

/**
 * Smart mode's model runs here, in a hidden page the background worker opens when it needs it.
 * The model and its runtime ship inside Mirror and are read from the extension's own files:
 * remote models are switched off, and the content security policy lets this page connect to
 * nothing but the extension itself. The page closes itself after a spell without use.
 */
const MODEL = 'onnx-community/granite-embedding-small-english-r2-ONNX';
const IDLE_MS = 10 * 60_000;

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
  model ??= pipeline('feature-extraction', MODEL, { dtype: 'q8', device: 'wasm' });
  const output = await (await model)(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data as Float32Array);
}

browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  const message = raw as { target?: string; type?: string; text?: unknown } | null;
  if (message?.target !== 'offscreen' || message.type !== 'smart-embed') return;
  if (sender.id !== browser.runtime.id || typeof message.text !== 'string') return;
  clearTimeout(idle);
  idle = setTimeout(() => window.close(), IDLE_MS);
  embed(message.text.slice(0, 4000)).then(sendResponse, () => sendResponse(null));
  return true;
});
