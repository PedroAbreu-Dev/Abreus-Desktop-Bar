// A window is identified by the reset time reported by Codex. The same
// boundary can vary by a few seconds across log entries.
const MIN = 60000, HOUR = 60 * MIN;
const WINDOWS = { session:5 * HOUR, week:168 * HOUR };
const sameCycle = (a,b) => Math.abs(a - b) <= 2 * MIN;
const DEFAULTS = {
  codexForecast:true, codexWarning:80, codexCritical:95, codexRenew:true, codexWindows:"both",
};
const CHECKS = {
  codexForecast:v => typeof v === "boolean",
  codexWarning:v => [0,50,60,70,75,80,85].includes(v),
  codexCritical:v => [0,90,95,98,99,100].includes(v),
  codexRenew:v => typeof v === "boolean",
  codexWindows:v => ["both","session","week"].includes(v),
};
function preferences(config) {
  const result = {};
  for (const [name, check] of Object.entries(CHECKS)) {
    const v = config[name];
    const value = typeof DEFAULTS[name] === "number" && typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
    result[name] = check(value) ? value : DEFAULTS[name];
  }
  return result;
}
function valid(plan, key, now) {
  const w = plan?.[key];
  return w && Number.isFinite(w.pct) && w.pct >= 0 && w.pct <= 100 &&
    Number.isFinite(plan.at) && plan.at <= now && Number.isFinite(w.resetsAt) &&
    w.resetsAt > plan.at && w.resetsAt - plan.at <= WINDOWS[key] + 2 * MIN;
}

// Use changes in reported utilization, never token counts or a conversion
// to messages. Include quiet time between readings in the observed pace.
function forecast(plans, latest, now) {
  const result = {};
  for (const key of Object.keys(WINDOWS)) {
    if (!valid(latest,key,now)) continue;
    const { pct, resetsAt } = latest[key];
    if (resetsAt <= now || pct >= 100) continue;
    const weekly = key === "week";
    const freshUntil = latest.at + (weekly ? 12 * HOUR : 45 * MIN);
    if (now >= freshUntil) { result[key] = { status:"stale" }; continue; }
    const points = plans.filter(p => valid(p,key,latest.at) && sameCycle(p[key].resetsAt,resetsAt)).sort((a,b) => a.at-b.at);
    let first = points[0], count = 0, prev;
    for (const p of points) {
      // A corrected reading or quota change invalidates the earlier slope.
      if (prev && prev[key].pct > p[key].pct) { first = p; count = 0; }
      if (prev?.at !== p.at) count++;
      prev = p;
    }
    const span = latest.at - first?.at, change = pct - first?.[key].pct;
    if (count < 3 || span < (weekly ? 2 * HOUR : 15 * MIN) || change < 2) {
      result[key] = { status:"learning" }; continue;
    }
    const at = Math.ceil(latest.at + (100 - pct) * span / change);
    if (at <= now) { result[key] = { status:"stale" }; continue; }
    result[key] = {
      status:at < resetsAt ? "before" : "after", at, freshUntil, span, change,
      early:span < (weekly ? 24 * HOUR : HOUR),
    };
  }
  return result;
}

function alertsEnabled(p) { return !!(p.codexWarning || p.codexCritical || p.codexRenew); }

// Persist just the last cycle and notification marks, independently for each
// window. A jump over both thresholds produces only the more urgent alert.
function evaluate(previous, plan, now, prefs) {
  const state = {}, alerts = [];
  for (const key of Object.keys(WINDOWS)) {
    const enabled = prefs.codexWindows === "both" || prefs.codexWindows === key;
    const old = previous?.[key];
    let cycle = valid({at:old?.at, [key]:old},key,now) ? { ...old } : null;
    const reading = valid(plan,key,now) && plan.at >= (cycle?.at || 0) && plan[key].resetsAt > now ? plan[key] : null;
    const replaced = reading && cycle && !sameCycle(reading.resetsAt,cycle.resetsAt);
    if (cycle && !cycle.renewed && cycle.resetsAt <= now) {
      cycle.renewed = true;
      // A reset deadline is known even when the CLI has not been used again.
      // Do not invent an available balance until a new period is confirmed.
      const confirmed = replaced && plan.at >= cycle.resetsAt - 2 * MIN;
      if (enabled && prefs.codexRenew && now - cycle.resetsAt < Math.min(WINDOWS[key], 12*HOUR)) {
        alerts.push({ key, kind:"renew", confirmed:!!confirmed, pct:confirmed ? reading.pct : null });
      }
    }
    if (reading) {
      if (!cycle || replaced) cycle = { notified:0, renewed:false };
      Object.assign(cycle, { at:plan.at, pct:reading.pct, resetsAt:reading.resetsAt });
      const level = [prefs.codexCritical,prefs.codexWarning].find(n => n && reading.pct >= n && n > cycle.notified);
      if (level && !cycle.renewed) {
        cycle.notified = level;
        if (enabled) alerts.push({ key, kind:level === prefs.codexCritical ? "critical" : "warning",
          pct:reading.pct, threshold:level, resetsAt:reading.resetsAt });
      }
    }
    if (cycle) state[key] = cycle;
  }
  return { state, alerts };
}
module.exports = { DEFAULTS, CHECKS, preferences, alertsEnabled, evaluate, forecast };
