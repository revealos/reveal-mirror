import {
  AutoTokenizer,
  DynamicCache,
  env,
  GraniteMoeHybridForCausalLM,
  Qwen3_5ForCausalLM,
  StoppingCriteria,
  Tensor,
  TextStreamer,
} from '@huggingface/transformers';

const KINDS = { GraniteMoeHybridForCausalLM, Qwen3_5ForCausalLM };

env.allowRemoteModels = false;
env.allowLocalModels = true;
// A path, not an address: the library only looks for a tokenizer on this server when given a path.
env.localModelPath = '/models/';
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = {
  mjs: `${location.origin}/runtime/ort-wasm-simd-threaded.asyncify.mjs`,
  wasm: `${location.origin}/runtime/ort-wasm-simd-threaded.asyncify.wasm`,
};

let model;
let tokenizer;
/** What every question starts with, already read: its tokens and what the model made of them. */
let opening = null;

window.start = async (id, kind, dtype = 'q4f16') => {
  const t = performance.now();
  tokenizer = await AutoTokenizer.from_pretrained(id);
  model = await KINDS[kind].from_pretrained(id, { dtype, device: 'webgpu' });
  return performance.now() - t;
};

/** Reads the messages every question starts with, once. Only for models that keep all they read. */
window.open = async (messages) => {
  const t = performance.now();
  const { input_ids } = tokenizer.apply_chat_template(messages, { return_dict: true });
  const { past_key_values } = await model.generate({
    input_ids,
    attention_mask: ones(input_ids.dims[1]),
    max_new_tokens: 1,
    do_sample: false,
    return_dict_in_generate: true,
  });
  // The library lets go of what it has moved on from. These are used again for the next question.
  for (const tensor of Object.values(past_key_values)) tensor.dispose = () => {};
  opening = { ids: input_ids.tolist()[0], kept: { ...past_key_values } };
  return { ms: performance.now() - t, tokens: input_ids.dims[1] };
};

const ones = (n) => new Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]);

/** Ends a reply as soon as its JSON object is closed. */
class Closed extends StoppingCriteria {
  constructor(from) {
    super();
    this.from = from;
  }

  _call(ids) {
    return ids.map((row) => {
      const text = tokenizer.decode(row.slice(this.from), { skip_special_tokens: true });
      const opened = text.split('{').length;
      return opened > 1 && opened === text.split('}').length;
    });
  }
}

window.ask = async (messages, most = 90, json = true) => {
  const inputs = tokenizer.apply_chat_template(messages, {
    add_generation_prompt: true,
    return_dict: true,
    enable_thinking: false,
  });
  const from = inputs.input_ids.dims.at(-1);
  const ids = inputs.input_ids.tolist()[0];
  const reuse = opening?.ids.every((id, i) => id === ids[i]) ?? false;
  const t = performance.now();
  let first = null;
  let tokens = 0;
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    callback_function: () => {},
    token_callback_function: () => {
      first ??= performance.now() - t;
      tokens++;
    },
  });
  const out = await model.generate({
    ...inputs,
    ...(reuse ? { past_key_values: new DynamicCache(opening.kept) } : {}),
    max_new_tokens: most,
    do_sample: false,
    streamer,
    ...(json ? { stopping_criteria: new Closed(from) } : {}),
  });
  const reply = tokenizer.decode(out.tolist()[0].slice(from), { skip_special_tokens: true });
  return { reply, prompt: from, reuse, first, all: performance.now() - t, tokens };
};
window.ready = true;
