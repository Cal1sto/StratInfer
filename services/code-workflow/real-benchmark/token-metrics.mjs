export function fullyMetered(pair) {
  return pair.every(row => Number.isSafeInteger(row.modelCalls) && row.modelCalls > 0 && row.modelCalls === row.meteredCalls &&
    [row.prompt, row.completion].every(value => Number.isSafeInteger(value) && value >= 0));
}

function measure(workflow, baseline) {
  const saved = baseline - workflow;
  return { workflow, baseline, saved, savedPercent: baseline > 0 ? 100 * saved / baseline : null };
}

export function pairedTokenBreakdown(pairs) {
  const totals = [0, 0, 0, 0];
  for (const [workflow, baseline] of pairs) {
    totals[0] += workflow.prompt;
    totals[1] += baseline.prompt;
    totals[2] += workflow.completion;
    totals[3] += baseline.completion;
  }
  return {
    input: measure(totals[0], totals[1]), output: measure(totals[2], totals[3]),
    total: measure(totals[0] + totals[2], totals[1] + totals[3]),
  };
}

export function combineTokenBreakdowns(breakdowns) {
  return Object.fromEntries(["input", "output", "total"].map(type => [
    type, measure(
      breakdowns.reduce((total, item) => total + item[type].workflow, 0),
      breakdowns.reduce((total, item) => total + item[type].baseline, 0),
    ),
  ]));
}
