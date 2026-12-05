const objectives = ["p95Ms", "promptPerCase", "completionPerCase", "joulesPerExact", "secondsPerExact"];

function dominates(left, right) {
  return objectives.every(field => left[field] <= right[field]) && objectives.some(field => left[field] < right[field]);
}

export function rankSettings(candidates) {
  const eligible = candidates.filter(item => item.fullExact === 1000 && item.exact === item.attempted && item.attempted > 0 &&
    item.meteredCalls === item.modelCalls && item.modelCalls > 0 && objectives.every(field => Number.isFinite(item[field]) && item[field] >= 0));
  const frontier = eligible.filter(candidate => !eligible.some(other => other !== candidate && dominates(other, candidate)));
  if (!frontier.length) return { eligible: 0, frontier: [], balanced: null };
  const best = Object.fromEntries(objectives.map(field => [field, Math.min(...eligible.map(candidate => candidate[field]))]));
  const loss = (value, minimum) => minimum === 0 ? (value === 0 ? 1 : Infinity) : value / minimum;
  const ranked = frontier.map(item => ({ item, score: Math.max(...objectives.map(field => loss(item[field], best[field]))) }))
    .sort((left, right) => (left.score === right.score ? 0 : left.score < right.score ? -1 : 1) || left.item.lanes - right.item.lanes ||
      left.item.arm.localeCompare(right.item.arm, "en"));
  const winner = ranked[0];
  return { eligible: eligible.length, frontier: ranked.map(({ item, score }) => ({ arm: item.arm, lanes: item.lanes, worstRatio: Number.isFinite(score) ? score : null })),
    balanced: { arm: winner.item.arm, lanes: winner.item.lanes, worstRatio: Number.isFinite(winner.score) ? winner.score : null }, best };
}

export function comparisonTransitions(previous, current) {
  const lookup = new Map(current.map(row => [row.id, row])), result = {};
  for (const old of previous) {
    const candidate = lookup.get(old.id);
    if (!candidate || candidate.family !== old.family) continue;
    const status = old.ok ? candidate.ok ? "bothExact" : "regressed" : candidate.ok ? "repaired" : "bothFailed";
    for (const grouping of ["all", old.family]) {
      const counters = result[grouping] ??= { compared: 0, bothExact: 0, repaired: 0, regressed: 0, bothFailed: 0 };
      counters.compared++;
      counters[status]++;
    }
  }
  return result;
}
