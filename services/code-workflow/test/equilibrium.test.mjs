import assert from "node:assert/strict";
import test from "node:test";
import { comparisonTransitions, rankSettings } from "../real-benchmark/equilibrium.mjs";

const base = { fullExact: 1000, attempted: 24, exact: 24, meteredCalls: 24, modelCalls: 24, p95Ms: 200,
  promptPerCase: 10, completionPerCase: 5, joulesPerExact: 4, secondsPerExact: 4, lanes: 8, arm: "mcp" };

test("balance keeps competing profiles, rejects dominated choices and never trades correctness for speed", () => {
  const fast = { ...base, arm: "workflow", lanes: 4, p95Ms: 100, promptPerCase: 18, completionPerCase: 4, joulesPerExact: 3, secondsPerExact: 3 };
  const dominated = { ...base, arm: "sequential", p95Ms: 220, joulesPerExact: 5 };
  const failed = { ...fast, lanes: 2, p95Ms: 10, exact: 23 };
  const unsafe = { ...fast, arm: "sequential", lanes: 2, fullExact: 999 };
  const unmetered = { ...fast, arm: "mcp", lanes: 2, meteredCalls: 23 };
  const ranked = rankSettings([base, fast, dominated, failed, unsafe, unmetered]);
  assert.equal(ranked.eligible, 3);
  assert.deepEqual(ranked.frontier.map(({ arm, lanes }) => [arm, lanes]), [["workflow", 4], ["mcp", 8]]);
  assert.deepEqual(ranked.balanced, { arm: "workflow", lanes: 4, worstRatio: 1.8 });
  assert.equal(rankSettings([failed, unsafe, unmetered]).balanced, null);
});

test("equal points choose lower concurrency and zero-cost observations do not produce NaN", () => {
  const higher = { ...base, completionPerCase: 0 };
  const lower = { ...higher, lanes: 2 };
  assert.equal(rankSettings([higher, lower]).balanced.lanes, 2);
  assert.equal(rankSettings([higher, lower]).balanced.worstRatio, 1);
});

test("historical drift uses only matching case IDs and families and preserves regressions", () => {
  const row = (id, family, ok) => ({ id, family, ok });
  const old = [row("first", "open", true), row("second", "open", false), row("third", "review", false), row("old-only", "review", true)];
  const current = [row("first", "open", false), row("second", "open", true), row("third", "other", true), row("new-only", "review", true)];
  const expected = { compared: 2, bothExact: 0, repaired: 1, regressed: 1, bothFailed: 0 };
  assert.deepEqual(comparisonTransitions(old, current), { all: expected, open: expected });
});
