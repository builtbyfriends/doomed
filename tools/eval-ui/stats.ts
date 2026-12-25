// Psychometric & statistical utilities for blind A/B UI evaluations:
// - Position-swap consistency filter (cancels order bias in VLM/human pairwise judging)
// - Davidson–Bradley–Terry (DBT) tie-aware MLE with prompt-clustered bootstrap 95% CIs
// - Krippendorff's alpha inter-rater reliability (nominal)
// - Resolution IV fractional factorial main-effects estimator for check ablations

export type PairWinner = "A" | "B" | "tie";

export interface PairwiseVote {
  promptId: string;
  seed?: number;
  armA: string;
  armB: string;
  winner: PairWinner;
  rater?: string;
  /** Optional swapped-position vote for order-consistency filtering. */
  swappedWinner?: PairWinner;
}

export interface DbtRating {
  arm: string;
  /** Log-strength lambda (reference arm anchored at 0). */
  rating: number;
  /** Elo-scaled score (1000 + rating * 400 / ln(10)). */
  elo: number;
  ciLow: number;
  ciHigh: number;
  wins: number;
  losses: number;
  ties: number;
  winRate: number;
}

/**
 * Cancels position bias when votes are collected in both (A, B) and swapped (B, A) order.
 * If the two passes disagree (e.g. both pick Left), collapses the verdict to "tie".
 */
export function resolveSwapConsistent(forward: PairWinner, swapped: PairWinner | undefined): PairWinner {
  if (swapped === undefined) return forward;
  // In the swapped presentation, "A" corresponds to original armB and "B" corresponds to original armA.
  const flipped: PairWinner = swapped === "A" ? "B" : swapped === "B" ? "A" : "tie";
  return forward === flipped ? forward : "tie";
}

/**
 * Fits Davidson's (1970) tie-aware Bradley–Terry model via minorization-maximization / gradient ascent:
 *   P(i beats j) = pi_i / (pi_i + pi_j + nu * sqrt(pi_i * pi_j))
 *   P(tie)       = nu * sqrt(pi_i * pi_j) / (pi_i + pi_j + nu * sqrt(pi_i * pi_j))
 */
export function fitDavidsonBradleyTerry(votes: readonly PairwiseVote[], referenceArm?: string): { ratings: Map<string, number>; tieParam: number } {
  const arms = [...new Set(votes.flatMap((v) => [v.armA, v.armB]))].sort();
  const idx = new Map(arms.map((a, i) => [a, i]));
  const n = arms.length;
  if (n === 0) return { ratings: new Map(), tieParam: 0 };

  const lambdas = new Float64Array(n); // log(pi_i)
  let logNu = Math.log(0.5); // log(tie parameter nu)
  const resolved = votes.map((v) => ({
    a: idx.get(v.armA)!,
    b: idx.get(v.armB)!,
    w: resolveSwapConsistent(v.winner, v.swappedWinner),
  }));

  const lr = 0.08;
  const reg = 1e-3; // light L2 ridge prevents divergence on 100%-win pairs
  for (let iter = 0; iter < 400; iter++) {
    const grad = new Float64Array(n);
    let gradNu = 0;
    const nu = Math.exp(logNu);

    for (const { a, b, w } of resolved) {
      const piA = Math.exp(lambdas[a]!);
      const piB = Math.exp(lambdas[b]!);
      const gm = Math.sqrt(piA * piB);
      const denom = piA + piB + nu * gm;
      const pA = piA / denom;
      const pB = piB / denom;
      const pT = (nu * gm) / denom;

      const obsA = w === "A" ? 1 : 0;
      const obsB = w === "B" ? 1 : 0;
      const obsT = w === "tie" ? 1 : 0;

      // d log L / d lambda_a = obsA + 0.5*obsT - (pA + 0.5*pT)
      grad[a]! += obsA + 0.5 * obsT - (pA + 0.5 * pT);
      grad[b]! += obsB + 0.5 * obsT - (pB + 0.5 * pT);
      gradNu += obsT - pT;
    }

    let mean = 0;
    for (let i = 0; i < n; i++) {
      lambdas[i] = lambdas[i]! + lr * (grad[i]! - reg * lambdas[i]!);
      mean += lambdas[i]!;
    }
    mean /= n;
    for (let i = 0; i < n; i++) lambdas[i] = lambdas[i]! - mean;
    logNu = Math.max(-6, Math.min(4, logNu + lr * (gradNu - reg * logNu)));
  }

  const anchor = referenceArm && idx.has(referenceArm) ? lambdas[idx.get(referenceArm)!]! : 0;
  const ratings = new Map<string, number>();
  for (let i = 0; i < n; i++) ratings.set(arms[i]!, lambdas[i]! - anchor);
  return { ratings, tieParam: Math.exp(logNu) };
}

/** Deterministic xorshift32 PRNG for reproducible bootstrap confidence intervals. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes Davidson–Bradley–Terry ratings with prompt-clustered bootstrap 95% CIs
 * (resampling prompts with replacement preserves within-prompt seed correlation).
 */
export function summarizeDbt(votes: readonly PairwiseVote[], referenceArm?: string, bootstrapSamples = 200): DbtRating[] {
  const { ratings } = fitDavidsonBradleyTerry(votes, referenceArm);
  const arms = [...ratings.keys()];
  if (arms.length === 0) return [];

  // Group votes by promptId for cluster bootstrap.
  const byPrompt = new Map<string, PairwiseVote[]>();
  for (const v of votes) {
    const list = byPrompt.get(v.promptId) ?? [];
    list.push(v);
    byPrompt.set(v.promptId, list);
  }
  const promptLists = [...byPrompt.values()];
  const samples = new Map<string, number[]>(arms.map((a) => [a, []]));
  const rng = mulberry32(20261224);

  if (promptLists.length > 1) {
    for (let b = 0; b < bootstrapSamples; b++) {
      const drawn: PairwiseVote[] = [];
      for (let i = 0; i < promptLists.length; i++) {
        const pick = promptLists[Math.floor(rng() * promptLists.length)]!;
        drawn.push(...pick);
      }
      const fit = fitDavidsonBradleyTerry(drawn, referenceArm).ratings;
      for (const arm of arms) samples.get(arm)!.push(fit.get(arm) ?? 0);
    }
  }

  const counts = new Map<string, { wins: number; losses: number; ties: number }>(
    arms.map((a) => [a, { wins: 0, losses: 0, ties: 0 }]),
  );
  for (const v of votes) {
    const w = resolveSwapConsistent(v.winner, v.swappedWinner);
    const ca = counts.get(v.armA)!;
    const cb = counts.get(v.armB)!;
    if (w === "A") {
      ca.wins++;
      cb.losses++;
    } else if (w === "B") {
      cb.wins++;
      ca.losses++;
    } else {
      ca.ties++;
      cb.ties++;
    }
  }

  const eloScale = 400 / Math.LN10;
  return arms
    .map((arm) => {
      const r = ratings.get(arm)!;
      const boot = samples.get(arm)!.slice().sort((a, b) => a - b);
      const ciLow = boot.length > 0 ? boot[Math.floor(boot.length * 0.025)]! : r;
      const ciHigh = boot.length > 0 ? boot[Math.floor(boot.length * 0.975)]! : r;
      const c = counts.get(arm)!;
      const total = c.wins + c.losses + c.ties;
      return {
        arm,
        rating: r,
        elo: Math.round(1000 + r * eloScale),
        ciLow,
        ciHigh,
        wins: c.wins,
        losses: c.losses,
        ties: c.ties,
        winRate: total > 0 ? (c.wins + 0.5 * c.ties) / total : 0.5,
      };
    })
    .sort((a, b) => b.rating - a.rating);
}

/**
 * Computes Krippendorff's nominal alpha across multiple raters judging overlapping item pairs.
 * Requires >= 2 raters on overlapping units; returns NaN if insufficient overlap.
 */
export function krippendorffAlphaNominal(votes: readonly PairwiseVote[]): number {
  const byUnit = new Map<string, PairWinner[]>();
  for (const v of votes) {
    const [x, y] = v.armA <= v.armB ? [v.armA, v.armB] : [v.armB, v.armA];
    const resolved = resolveSwapConsistent(v.winner, v.swappedWinner);
    const norm: PairWinner =
      v.armA <= v.armB ? resolved : resolved === "A" ? "B" : resolved === "B" ? "A" : "tie";
    const key = `${v.promptId}\0${v.seed ?? 0}\0${x}\0${y}`;
    const list = byUnit.get(key) ?? [];
    list.push(norm);
    byUnit.set(key, list);
  }

  const units = [...byUnit.values()].filter((u) => u.length >= 2);
  if (units.length === 0) return Number.NaN;

  const totals = new Map<PairWinner, number>();
  let totalRatings = 0;
  let observedDisagreementNum = 0;

  for (const u of units) {
    const m = u.length;
    totalRatings += m;
    const freq = new Map<PairWinner, number>();
    for (const val of u) {
      freq.set(val, (freq.get(val) ?? 0) + 1);
      totals.set(val, (totals.get(val) ?? 0) + 1);
    }
    let mismatches = 0;
    for (const [v1, c1] of freq) {
      for (const [v2, c2] of freq) {
        if (v1 !== v2) mismatches += c1 * c2;
      }
    }
    observedDisagreementNum += mismatches / (m - 1);
  }

  const Do = observedDisagreementNum / totalRatings;
  let expectedNum = 0;
  for (const [v1, n1] of totals) {
    for (const [v2, n2] of totals) {
      if (v1 !== v2) expectedNum += n1 * n2;
    }
  }
  const De = expectedNum / (totalRatings * (totalRatings - 1));
  if (De === 0) return 1;
  return 1 - Do / De;
}

/** Computes main effects for a 2^(k-p) fractional factorial ablation table (factor -> delta when ON vs OFF). */
export function fractionalFactorialMainEffects(
  runs: readonly { factors: Record<string, boolean>; score: number }[],
): Record<string, { onMean: number; offMean: number; effect: number }> {
  const keys = [...new Set(runs.flatMap((r) => Object.keys(r.factors)))].sort();
  const out: Record<string, { onMean: number; offMean: number; effect: number }> = {};
  for (const k of keys) {
    const on = runs.filter((r) => r.factors[k]).map((r) => r.score);
    const off = runs.filter((r) => !r.factors[k]).map((r) => r.score);
    const mean = (xs: number[]) => (xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    const onMean = mean(on);
    const offMean = mean(off);
    out[k] = { onMean, offMean, effect: onMean - offMean };
  }
  return out;
}
