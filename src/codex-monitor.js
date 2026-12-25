const fs = require("node:fs");
const path = require("node:path");
const { recentLogs } = require("./ai-metrics");
const { codexLimits } = require("./usage");
const { evaluate, alertsEnabled, preferences } = require("./codex-quota");

// Only inspect the ends of the most recently written logs while the panel
// is closed. The full usage worker supplies its latest reading when opened.
async function latestPlan(root, now) {
  const { recent } = await recentLogs(root, now);
  let latest = null;
  for (const { file, size, mtime } of recent.slice(0,12)) {
    if (latest && mtime < latest.at) break;
    let handle;
    try {
      handle = await fs.promises.open(file,"r");
      const bytes = Math.min(size,512*1024);
      const buf = Buffer.allocUnsafe(bytes);
      const { bytesRead } = await handle.read(buf,0,bytes,size-bytes);
      const plan = codexLimits(buf.toString("utf8",0,bytesRead));
      if (plan?.at && plan.at <= now && (!latest || plan.at > latest.at)) latest = plan;
    } catch { /* a moving or deleted session will be revisited on the next scan */ }
    finally { await handle?.close().catch(() => {}); }
  }
  return latest;
}

function createMonitor(dir, root, notify) {
  const file = path.join(dir, "codex-alerts.json");
  let state = {};
  try { state = JSON.parse(fs.readFileSync(file,"utf8")); } catch { /* first run */ }
  let prefs, timer, watcher, dirty = true, lastScan = 0, busy = false, version = 0;
  function observe(plan, now = Date.now()) {
    if (!prefs || !alertsEnabled(prefs)) return;
    const next = evaluate(state, plan, now, prefs);
    if (JSON.stringify(next.state) !== JSON.stringify(state)) {
      state = next.state;
      try {
        fs.writeFileSync(file + ".tmp", JSON.stringify(state));
        fs.renameSync(file + ".tmp",file);
      } catch { console.warn("Could not save Codex alert history"); }
    }
    for (const alert of next.alerts) notify(alert);
  }
  async function tick(now = Date.now()) {
    if (!prefs || !alertsEnabled(prefs) || busy) return;
    const id = version;
    busy = true;
    try {
      let plan;
      if (dirty || !watcher || now - lastScan >= 600000) {
        dirty = false;
        lastScan = now;
        plan = await latestPlan(root, now).catch(() => null);
        if (id !== version) return;
      }
      observe(plan,now);
    } finally { busy = false; }
  }
  function stop() {
    version++;
    clearInterval(timer); watcher?.close(); watcher = null; prefs = null;
  }
  function start(config) {
    stop();
    prefs = preferences(config);
    if (!alertsEnabled(prefs)) return;
    dirty = true;
    try {
      watcher = fs.watch(root, { recursive:true, persistent:false }, () => { dirty = true; });
      watcher.on("error", () => { watcher?.close(); watcher = null; });
    } catch { /* no directory yet, or platform without recursive watching */ }
    timer = setInterval(tick,30000);
    timer.unref();
    return tick();
  }
  return { start, stop, observe, tick };
}
module.exports = { createMonitor, latestPlan };
