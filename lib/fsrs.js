// The only file that imports ts-fsrs (pinned 5.4.2). Anki's FSRS settings (spec Q11).
// State is a plain snapshot with ISO dates; it is stored after each review, not replayed.
import * as ts from 'ts-fsrs';

export const VERSION = ts.FSRSVersion; // "v5.4.2 using FSRS-6.0"

export const WEIGHTS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];

export const PARAMS = ts.generatorParameters({
  w: WEIGHTS,
  request_retention: 0.9,
  maximum_interval: 36500,
  enable_fuzz: true,
  enable_short_term: true,
  learning_steps: ['1m', '10m'],
  relearning_steps: ['10m'],
});

const engine = ts.fsrs(PARAMS);
const RATINGS = { again: ts.Rating.Again, hard: ts.Rating.Hard, good: ts.Rating.Good, easy: ts.Rating.Easy };
const STATES = ['new', 'learning', 'review', 'relearning'];

function toCard(s, now) {
  if (!s) return ts.createEmptyCard(now);
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: s.elapsedDays,
    scheduled_days: s.scheduledDays,
    learning_steps: s.learningSteps,
    reps: s.reps,
    lapses: s.lapses,
    state: STATES.indexOf(s.state),
    last_review: s.lastReview ? new Date(s.lastReview) : undefined,
  };
}

function fromCard(c) {
  return {
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsedDays: c.elapsed_days,
    scheduledDays: c.scheduled_days,
    learningSteps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: STATES[c.state],
    lastReview: c.last_review ? new Date(c.last_review).toISOString() : null,
  };
}

function checked(rating) {
  if (typeof rating !== 'string' || !Object.hasOwn(RATINGS, rating)) throw new Error(`rating must be again/hard/good/easy, got ${String(rating)}`);
  return RATINGS[rating];
}

// review(state|null, 'again'|'hard'|'good'|'easy', now) -> new snapshot. Anything else throws. 'easy' is only for a character test-out (G6).
export function review(state, rating, now) {
  const at = new Date(now);
  return fromCard(engine.next(toCard(state, at), at, checked(rating)).card);
}

// Ticket 91: the default fuzz is seeded by the clock, so a button's interval and the press's would differ. `seed` names a card's side; its reps are added.
const seeded = ts.fsrs(PARAMS).useStrategy(ts.StrategyMode.SEED, ts.GenSeedStrategyWithCardId('seed'));

/** What each rating would save as `due` at `now`: {again, hard, good, easy}, ISO. */
export function preview(state, now, seed) {
  const at = new Date(now), log = seeded.repeat({ ...toCard(state, at), seed }, at);
  return Object.fromEntries(Object.entries(RATINGS).map(([name, r]) => [name, log[r].card.due.toISOString()]));
}

/** `review`, on the interval `preview` showed. */
export function reviewSeeded(state, rating, now, seed) {
  const at = new Date(now);
  return fromCard(seeded.next({ ...toCard(state, at), seed }, at, checked(rating)).card);
}

// Probability the usage is still remembered at `now`; 1 for a null state.
export function retrievability(state, now) {
  if (!state) return 1;
  const at = new Date(now);
  return engine.get_retrievability(toCard(state, at), at, false);
}
