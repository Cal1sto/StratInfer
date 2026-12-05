import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { WorkflowError } from "./runtime.mjs";

const leaseMs = 120_000;
const keys = new Set(["id", "at", "everyMs", "until", "plan", "recipe", "input"]);
const has = (object, key) => Object.hasOwn(object, key);

function require(condition, message) {
  if (!condition) throw new WorkflowError("INVALID_SCHEDULE", message);
}

function utc(value) {
  require(typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value), "Schedule dates must be ISO UTC");
  const parsed = new Date(value);
  require(Number.isFinite(parsed.getTime()) && parsed.toISOString() === (value.includes(".") ? value : value.replace("Z", ".000Z")), "Invalid schedule date");
  return parsed.getTime();
}

function prepare(workflow, config) {
  require(config && config.version === 1 && Array.isArray(config.schedules) && config.schedules.length > 0 &&
    config.schedules.length <= 64 && Object.keys(config).every(key => ["version", "schedules"].includes(key)), "Expected version 1 and 1–64 schedules");
  const source = JSON.stringify(config);
  require(Buffer.byteLength(source) <= 256 * 1024, "Schedule config exceeds 256 KiB");
  const ids = new Set(), recipes = new Map(workflow.recipes().map(item => [item.id, item]));
  return JSON.parse(source).schedules.map(schedule => {
    require(schedule && !Array.isArray(schedule) && Object.keys(schedule).every(key => keys.has(key)), "Invalid schedule fields");
    require(typeof schedule.id === "string" && /^[a-z][a-z0-9_-]{0,47}$/.test(schedule.id) && !ids.has(schedule.id), "Invalid or duplicate schedule ID");
    ids.add(schedule.id);
    const start = utc(schedule.at), until = has(schedule, "until") ? utc(schedule.until) : null;
    const interval = has(schedule, "everyMs") ? schedule.everyMs : null;
    require(!has(schedule, "everyMs") || (Number.isInteger(interval) && interval >= 1000 && interval <= 30 * 86400_000), "everyMs must be between one second and 30 days");
    require(until === null || (interval !== null && until >= start), "until requires a recurring schedule and must follow at");
    require(has(schedule, "plan") !== has(schedule, "recipe"), "Choose one plan or recipe");
    if (has(schedule, "plan")) workflow.validate(schedule.plan);
    else {
      const selected = recipes.get(schedule.recipe), input = schedule.input ?? {};
      require(selected && input && !Array.isArray(input) && typeof input === "object" &&
        selected.inputs.every(key => has(input, key)) &&
        Object.keys(input).every(key => selected.inputs.includes(key) || has(selected.defaults ?? {}, key) || selected.optional?.includes(key)), "Unknown recipe or invalid recipe input");
    }
    return { ...schedule, start, until, interval };
  });
}

function latestSlot(schedule, now) {
  if (now < schedule.start || (schedule.until !== null && now > schedule.until)) return null;
  if (schedule.interval === null) return schedule.start;
  return schedule.start + Math.floor((now - schedule.start) / schedule.interval) * schedule.interval;
}

export function validateSchedule(workflow, config) {
  return { valid: true, schedules: prepare(workflow, config).length };
}

export function createScheduler({ workflow, config, stateFile = ":memory:", clock = Date.now }) {
  const schedules = prepare(workflow, config);
  const database = new DatabaseSync(stateFile);
  database.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS workflow_schedule_slots (
      id TEXT PRIMARY KEY,
      slot INTEGER NOT NULL,
      busy_until INTEGER NOT NULL,
      status TEXT NOT NULL
    ) STRICT;
  `);
  const claim = database.prepare(`
    INSERT INTO workflow_schedule_slots (id, slot, busy_until, status) VALUES (?, ?, ?, 'running')
    ON CONFLICT(id) DO UPDATE SET slot=excluded.slot, busy_until=excluded.busy_until, status='running'
    WHERE excluded.slot > workflow_schedule_slots.slot AND workflow_schedule_slots.busy_until <= ?
  `);
  const finish = database.prepare("UPDATE workflow_schedule_slots SET status=?, busy_until=0 WHERE id=? AND slot=?");
  const status = database.prepare("SELECT id, slot, status, busy_until AS busyUntil FROM workflow_schedule_slots ORDER BY id");
  let pending, closed = false;

  async function poll(at, signal) {
    require(Number.isSafeInteger(at) && at >= 0 && at <= 8_640_000_000_000_000, "Invalid scheduler clock");
    const records = [];
    for (const schedule of schedules) {
      if (signal?.aborted) break;
      const slot = latestSlot(schedule, at);
      if (slot === null) continue;
      const started = Math.max(at, clock());
      if (signal?.aborted || !claim.run(schedule.id, slot, started + leaseMs, started).changes) continue;
      const record = { id: schedule.id, slot, scheduledFor: new Date(slot).toISOString() };
      try {
        const output = has(schedule, "plan")
          ? await workflow.run(schedule.plan, { input: schedule.input, signal })
          : await workflow.runRecipe(schedule.recipe, schedule.input, { signal });
        records.push({ ...record, status: "completed", result: output.result });
        finish.run("completed", schedule.id, slot);
      } catch (error) {
        const final = signal?.aborted ? "cancelled" : "failed";
        finish.run(final, schedule.id, slot);
        records.push({ ...record, status: final, error: { code: error.code ?? "WORKFLOW_FAILED", message: String(error.message ?? error).slice(0, 240) } });
      }
    }
    return records;
  }

  function tick({ at = clock(), signal } = {}) {
    require(!closed, "Scheduler is closed");
    return pending ??= poll(at, signal).finally(() => { pending = undefined; });
  }

  return {
    tick,
    status: () => status.all().map(row => ({ ...row })),
    async start({ signal, pollMs = 1000, onResult = () => {} } = {}) {
      require(signal && typeof signal.addEventListener === "function", "A shutdown signal is required");
      require(Number.isInteger(pollMs) && pollMs >= 100 && pollMs <= 60_000, "pollMs must be between 100 ms and one minute");
      while (!signal.aborted && !closed) {
        for (const result of await tick({ signal })) await onResult(result);
        if (signal.aborted || closed) break;
        try { await wait(pollMs, undefined, { signal }); }
        catch (error) { if (!signal.aborted) throw error; }
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      try { await pending; } finally { database.close(); }
    },
  };
}
