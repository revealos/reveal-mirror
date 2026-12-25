import {
  type Asking,
  inputFor,
  isRaw,
  settle,
  type Today,
  type Verdict,
} from './question-reader.ts';
import { ensureModelPage } from './smart/model.ts';

/** Asks Mirror's hidden model page to read questions. Nothing here leaves the computer. */

/** How long a question may wait for the model, which takes a few seconds to open the first time. */
const PATIENCE_MS = 12_000;

/** Whether this build has the model in it. Without it, the rules and the weights read by themselves. */
export const hasReader = __MIRROR_READER__;

const send = async (message: object): Promise<unknown> => {
  await ensureModelPage();
  return browser.runtime.sendMessage({ target: 'offscreen', ...message });
};

/** Opens the model while the question is still being typed. */
export const openReader = (): void => {
  if (hasReader) send({ type: 'reader-open' }).catch(() => {});
};

/** What to do with a question, with the model's help if it can say in time and without it if not. */
export async function readByModel(today: Today, asking: Asking): Promise<Verdict> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const [known, question] = inputFor(asking);
    const raw = await Promise.race([
      send({ type: 'reader-read', known, question }),
      new Promise((done) => {
        timer = setTimeout(() => done(null), PATIENCE_MS);
      }),
    ]);
    return isRaw(raw) ? settle(raw, today, asking) : 'as-today';
  } catch {
    return 'as-today';
  } finally {
    clearTimeout(timer);
  }
}
