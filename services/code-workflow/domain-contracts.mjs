export const domainProfiles = {
  "agent-preparation": { domain: "agent", recipe: "agent.prepare", op: "planning.frontier", fields: ["tasks", "completed"],
    shape: { ready: "array", layers: "array", remaining: "integer" } },
  "research-screening": { domain: "research", recipe: "research.screen_file", op: "research.shortlist", fields: ["records", "fromYear", "limit", "doiOnly"],
    shape: { ids: "array", eligible: "integer" } },
  "analysis-distribution": { domain: "analysis", recipe: "analysis.summarize_file", op: "analysis.distribution", fields: ["values", "threshold"],
    shape: { count: "integer", min: "integer", max: "integer", median: "number", atOrAbove: "integer" } },
  "calculation-density": { domain: "calculation", recipe: "math.ratio_file", op: "math.scaled_ratio", fields: ["numerator", "denominator", "scale", "places"],
    shape: { value: "string" } },
  "os-package": { domain: "os", recipe: "os.inspect_package", op: "os.debian_metadata", fields: null,
    shape: { package: "string", version: "string", architecture: "string", installedKiB: "integer", depends: "string", preDepends: "string" } },
  "security-remediation": { domain: "security", recipe: "security.review_deadlines", op: "security.remediation_queue", fields: ["records", "asOf"],
    shape: { dueIds: "array", knownRansomwareDue: "integer", pending: "integer" } },
};

export const snapshotTools = {
  "planning.frontier_file": { op: "planning.frontier", controls: [] },
  "planning.frontier_review_file": { op: "planning.frontier_review", controls: ["reviewAbove"] },
  "research.shortlist_file": { op: "research.shortlist", controls: ["fromYear", "limit", "doiOnly"] },
  "analysis.distribution_file": { op: "analysis.distribution", controls: ["threshold"] },
  "math.scaled_ratio_file": { op: "math.scaled_ratio", controls: ["scale", "places"], assertions: ["scale"] },
  "os.debian_metadata_file": { op: "os.debian_metadata", controls: [], source: "text" },
  "security.remediation_file": { op: "security.remediation_queue", controls: ["asOf"] },
};

const preparation = domainProfiles["agent-preparation"];
export const gatedPreparation = { ...preparation, recipe: "agent.prepare_and_gate", gate: true,
  shape: { ...preparation.shape, needsReview: "boolean" } };

export const snapshotResultTypes = {
  ...Object.fromEntries(Object.values(domainProfiles).map(profile => [profile.op, profile.shape])),
  "planning.frontier_review": gatedPreparation.shape,
};

const focused = {
  "agent-preparation": ["ready"], "research-screening": ["ids"], "analysis-distribution": ["atOrAbove"],
  "os-package": ["architecture", "installedKiB"], "security-remediation": ["dueIds"],
};
const supported = {
  ...domainProfiles,
  "calculation-change": domainProfiles["calculation-density"],
  "agent-gated": gatedPreparation,
  "research-policy-comparison": { ...domainProfiles["research-screening"], comparePolicies: true,
    shape: { strictIds: "array", strictCount: "integer", eligibleWithoutDoi: "integer" } },
  "analysis-threshold-comparison": { ...domainProfiles["analysis-distribution"], compareThresholds: true,
    shape: { sampleCount: "integer", aboveLower: "integer", aboveUpper: "integer" } },
  "os-package-comparison": { ...domainProfiles["os-package"], comparePackages: true,
    shape: { primaryArchitecture: "string", comparisonArchitecture: "string", sizeDeltaKiB: "integer" } },
  ...Object.fromEntries(Object.entries(focused).map(([family, project]) => [family + "-focused", {
    ...domainProfiles[family], project, shape: Object.fromEntries(project.map(field => [field, domainProfiles[family].shape[field]])),
  }])),
};

export function profileFor(family) {
  return Object.hasOwn(supported, family) ? supported[family] : undefined;
}

export function domainPlan(profile) {
  const ref = path => ({ $ref: path });
  const steps = [{ id: "file", op: "files.read", args: { path: ref("input.path"), lines: 800 } }];
  if (profile.fields) steps.push({ id: "data", op: "data.json", args: { text: ref("file.text") } });
  if (profile.comparePolicies) {
    const policy = { records: ref("data.records"), fromYear: ref("data.fromYear"), limit: ref("data.limit") };
    steps.push({ id: "strict", op: "research.shortlist", args: { ...policy, doiOnly: true } },
      { id: "relaxed", op: "research.shortlist", args: { ...policy, doiOnly: false } });
    return { version: 1, steps, return: { strictIds: ref("strict.ids"), strictCount: ref("strict.eligible"), eligibleWithoutDoi: ref("relaxed.eligible") } };
  }
  if (profile.compareThresholds) {
    const values = ref("data.values");
    steps.push({ id: "lower", op: "analysis.distribution", args: { values, threshold: ref("data.lower") } },
      { id: "upper", op: "analysis.distribution", args: { values, threshold: ref("data.upper") } });
    return { version: 1, steps, return: { sampleCount: ref("lower.count"), aboveLower: ref("lower.atOrAbove"), aboveUpper: ref("upper.atOrAbove") } };
  }
  if (profile.comparePackages) {
    steps.push({ id: "data", op: "data.json", args: { text: ref("file.text") } },
      { id: "primary", op: "os.debian_metadata", args: { text: ref("data.primary") } },
      { id: "comparison", op: "os.debian_metadata", args: { text: ref("data.comparison") } },
      { id: "difference", op: "math.compute", args: { left: ref("comparison.installedKiB"), right: ref("primary.installedKiB"), operator: "subtract" } });
    return { version: 1, steps, return: { primaryArchitecture: ref("primary.architecture"),
      comparisonArchitecture: ref("comparison.architecture"), sizeDeltaKiB: ref("difference") } };
  }
  const args = profile.fields ? Object.fromEntries(profile.fields.map(field => [field, ref("data." + field)])) : { text: ref("file.text") };
  steps.push({ id: "result", op: profile.op, args });
  let result = profile.project ? Object.fromEntries(profile.project.map(field => [field, ref("result." + field)])) : ref("result");
  if (profile.gate) {
    steps.push({ id: "gate", op: "logic.compare", args: { left: ref("result.remaining"), right: ref("data.reviewAbove"), operator: "gt" } });
    result = { ready: ref("result.ready"), layers: ref("result.layers"), remaining: ref("result.remaining"), needsReview: ref("gate") };
  }
  return { version: 1, steps, return: result };
}
