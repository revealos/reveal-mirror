import { classifyXero } from '../providers/xero.ts';
import type { WorkflowId } from '../types.ts';
import type { Candidate, PageFeatures, TaskLabel } from './features.ts';

/**
 * What any predictor returns for a page. Confidences are scores from 0 to 1, not calibrated
 * probabilities, until they are checked against held-out pages.
 */
export interface Prediction {
  task: TaskLabel;
  taskConfidence: number | null;
  /** The candidate judged to show the open client, or null to leave the client unknown. */
  clientCandidateId: string | null;
  clientConfidence: number | null;
  /** Short codes saying what the answer rests on. */
  evidence: string[];
}

/** Any approach under test: rules, a small model, or a larger one. */
export interface Predictor {
  readonly name: string;
  /** Every word the predictor has learned, for checking that nothing identifying was kept. */
  readonly vocabulary?: readonly string[];
  predict(page: PageFeatures): Prediction;
}

export interface LabelledPage {
  features: PageFeatures;
  task: WorkflowId;
  /** Groups of near-identical pages; a group never spans training and testing. */
  group: string;
}

// ---- Words from a page: address segments and interface labels, single and paired ----

function tokens(page: PageFeatures): string[] {
  const out: string[] = [`app:${page.app}`, `host:${page.host}`];
  for (const segment of page.route.split('/').filter(Boolean)) out.push(`r:${segment}`);
  for (const landmark of page.landmarks) {
    const [kind, text = ''] = landmark.split(/:(.*)/s);
    out.push(`L:${landmark}`);
    const words = text.split(/[^a-z&[\]]+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      out.push(`${kind}:${words[i]}`, `w:${words[i]}`);
      if (i + 1 < words.length) out.push(`w:${words[i]}_${words[i + 1]}`);
    }
  }
  return out;
}

type Vector = Map<number, number>;

/** Word weights (TF-IDF), learned from the training pages and then fixed. */
class Vocabulary {
  private readonly index = new Map<string, number>();
  private idf: number[] = [];

  /**
   * Learns word weights. A word joins the vocabulary only when it appears in at least
   * `minGroups` separate groups of pages, so a name seen once (the signed-in person's, say)
   * never becomes part of a model that might be shared.
   */
  fit(pages: readonly LabelledPage[], minGroups: number) {
    const df = new Map<string, number>();
    const groups = new Map<string, Set<string>>();
    for (const { features, group } of pages) {
      for (const t of new Set(tokens(features))) {
        df.set(t, (df.get(t) ?? 0) + 1);
        const seen = groups.get(t) ?? new Set<string>();
        seen.add(group);
        groups.set(t, seen);
      }
    }
    for (const [t, n] of [...df].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if ((groups.get(t)?.size ?? 0) < minGroups) continue;
      this.index.set(t, this.idf.length);
      this.idf.push(Math.log((1 + pages.length) / (1 + n)) + 1);
    }
  }

  vector(page: PageFeatures): Vector {
    const counts = new Map<number, number>();
    for (const t of tokens(page)) {
      const i = this.index.get(t);
      if (i !== undefined) counts.set(i, (counts.get(i) ?? 0) + 1);
    }
    let norm = 0;
    for (const [i, c] of counts) {
      const v = c * (this.idf[i] as number);
      counts.set(i, v);
      norm += v * v;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [i, v] of counts) counts.set(i, v / norm);
    return counts;
  }

  get size() {
    return this.idf.length;
  }

  get words(): string[] {
    return [...this.index.keys()];
  }
}

/** Multinomial logistic regression over TF-IDF vectors, trained by plain gradient descent. */
class Classifier {
  readonly classes: readonly WorkflowId[];
  private readonly dims: number;
  private readonly weights: Float64Array[];
  private readonly bias: Float64Array;

  // Plain fields rather than constructor shorthand, so Node can run this file directly.
  constructor(classes: readonly WorkflowId[], dims: number) {
    this.classes = classes;
    this.dims = dims;
    this.weights = classes.map(() => new Float64Array(dims));
    this.bias = new Float64Array(classes.length);
  }

  scores(x: Vector): number[] {
    const z = this.classes.map((_, k) => {
      let s = this.bias[k] as number;
      const w = this.weights[k] as Float64Array;
      for (const [i, v] of x) s += (w[i] as number) * v;
      return s;
    });
    const max = Math.max(...z);
    const e = z.map((v) => Math.exp(v - max));
    const sum = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / sum);
  }

  train(xs: readonly Vector[], ys: readonly number[], epochs = 300, rate = 0.5, l2 = 1e-4) {
    const n = xs.length;
    for (let epoch = 0; epoch < epochs; epoch++) {
      const gw = this.classes.map(() => new Float64Array(this.dims));
      const gb = new Float64Array(this.classes.length);
      for (let j = 0; j < n; j++) {
        const x = xs[j] as Vector;
        const p = this.scores(x);
        for (let k = 0; k < this.classes.length; k++) {
          const err = (p[k] as number) - (ys[j] === k ? 1 : 0);
          gb[k] = (gb[k] as number) + err;
          const g = gw[k] as Float64Array;
          for (const [i, v] of x) g[i] = (g[i] as number) + err * v;
        }
      }
      for (let k = 0; k < this.classes.length; k++) {
        const w = this.weights[k] as Float64Array;
        const g = gw[k] as Float64Array;
        for (let i = 0; i < this.dims; i++) {
          w[i] = (w[i] as number) - rate * ((g[i] as number) / n + l2 * (w[i] as number));
        }
        this.bias[k] = (this.bias[k] as number) - (rate * (gb[k] as number)) / n;
      }
    }
  }
}

// ---- The client: score candidates by shape alone ----

/** Weights for how much each trait suggests the element shows the open client. */
const CLIENT_WEIGHTS = { banner: 2, navigation: 1, popup: 2, orgLike: 3, early: 0.5, action: -4 };
const CLIENT_THRESHOLD = 4;
const CLIENT_SCALE = 7;

function clientScore(c: Candidate): number {
  let s = 0;
  if (c.region === 'banner') s += CLIENT_WEIGHTS.banner;
  if (c.region === 'navigation') s += CLIENT_WEIGHTS.navigation;
  if (c.popup) s += CLIENT_WEIGHTS.popup;
  if (c.orgLike) s += CLIENT_WEIGHTS.orgLike;
  if (c.order < 3) s += CLIENT_WEIGHTS.early;
  if (c.action) s += CLIENT_WEIGHTS.action;
  return s;
}

/** The candidate most likely to show the open client, or null when none is convincing. */
export function pickClient(candidates: readonly Candidate[]): {
  id: string | null;
  confidence: number | null;
  evidence: string[];
} {
  let best: { c: Candidate; s: number } | null = null;
  for (const c of candidates) {
    const s = clientScore(c);
    if (!best || s > best.s) best = { c, s };
  }
  if (!best || best.s < CLIENT_THRESHOLD) return { id: null, confidence: null, evidence: [] };
  const evidence = [
    best.c.region === 'banner' ? 'client_in_banner' : null,
    best.c.popup ? 'client_menu' : null,
    best.c.orgLike ? 'org_like_name' : null,
  ].filter((e): e is string => e !== null);
  return { id: best.c.id, confidence: Math.min(1, best.s / CLIENT_SCALE), evidence };
}

// ---- The baseline predictor ----

/** Address rules known for an application, which answer before any learned model. */
function ruleTask(page: PageFeatures): WorkflowId | null {
  if (page.app === 'xero') {
    // The template hides the organisation code; give the rules a stand-in of the same shape.
    const pathname = page.route.replace('{org}', '!org!');
    const workflow = classifyXero({ host: page.host, pathname, search: '' })?.workflow;
    return workflow && workflow !== 'other' ? workflow : null;
  }
  return null;
}

export interface BaselineOptions {
  /** Below this score the predictor answers `unknown` rather than guess. */
  minConfidence?: number;
  /** Turn the address rules off, to measure the learned part on its own. */
  useRules?: boolean;
  /** Separate page groups a word must appear in before the model learns it. Default 2. */
  minGroups?: number;
  /** Training passes and step size for the classifier. */
  epochs?: number;
  learningRate?: number;
}

/**
 * The control every model has to beat: address rules where Mirror has them, then a linear
 * classifier over address segments and interface labels. Small (well under a megabyte) and
 * fast enough to run on every page.
 */
export function trainBaseline(
  training: readonly LabelledPage[],
  options: BaselineOptions = {},
): Predictor {
  const minConfidence = options.minConfidence ?? 0.5;
  const useRules = options.useRules ?? true;
  const classes = [...new Set(training.map((p) => p.task))].sort();
  const vocabulary = new Vocabulary();
  vocabulary.fit(training, options.minGroups ?? 2);
  const model = new Classifier(classes, vocabulary.size);
  model.train(
    training.map((p) => vocabulary.vector(p.features)),
    training.map((p) => classes.indexOf(p.task)),
    options.epochs,
    options.learningRate,
  );

  return {
    name: useRules ? 'baseline-rules-tfidf' : 'baseline-tfidf',
    vocabulary: vocabulary.words,
    predict(page) {
      const client = pickClient(page.candidates);
      const rule = useRules ? ruleTask(page) : null;
      if (rule) {
        return {
          task: rule,
          taskConfidence: 1,
          clientCandidateId: client.id,
          clientConfidence: client.confidence,
          evidence: ['route_rule', ...client.evidence],
        };
      }
      if (classes.length === 0) {
        return {
          task: 'unknown',
          taskConfidence: null,
          clientCandidateId: client.id,
          clientConfidence: client.confidence,
          evidence: client.evidence,
        };
      }
      const p = model.scores(vocabulary.vector(page));
      let k = 0;
      for (let i = 1; i < p.length; i++) if ((p[i] as number) > (p[k] as number)) k = i;
      const confidence = p[k] as number;
      return {
        task: confidence >= minConfidence ? (classes[k] as WorkflowId) : 'unknown',
        taskConfidence: confidence,
        clientCandidateId: client.id,
        clientConfidence: client.confidence,
        evidence: ['labels_model', ...client.evidence],
      };
    },
  };
}
