// Read only usage fields from local agent logs. Never return file names, prompts,
// tool arguments, message IDs or full log records to the consumption view.
const fs = require("node:fs/promises");
const path = require("node:path");
const { codexLimits } = require("./usage");
const WEEK = 7 * 86400000;
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
const modelName = s => typeof s === "string" && /^[\w.:/-]{1,95}$/.test(s) ? s : "";
const total = () => ({ input:0, output:0, cached:0, tokens:0, samples:0 });

function parseUsage(agent, text) {
  const samples = [];
  let plan = null, model = "", lastTotal;
  for (const line of text.split("\n")) {
    if (!line.includes('"usage"') && !line.includes('"token_count"') &&
        !line.includes('"rate_limits"') && !line.includes('"turn_context"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    const at = Date.parse(e?.timestamp);
    if (!Number.isFinite(at)) continue;
    if (agent === "claude") {
      const u = e.type === "assistant" && e.message?.usage;
      if (!u) continue;
      const input = count(u.input_tokens) + count(u.cache_creation_input_tokens);
      const output = count(u.output_tokens), cached = count(u.cache_read_input_tokens);
      if (input + output + cached) samples.push({ at, id:e.message.id || e.uuid, input, output, cached, model:modelName(e.message.model) });
      continue;
    }
    if (line.includes('"rate_limits"')) {
      const next = codexLimits(line);
      if (next && (!plan || next.at >= plan.at)) plan = next;
    }
    if (e.type === "turn_context") model = modelName(e.payload?.model) || model;
    if (e.payload?.type !== "token_count") continue;
    const info = e.payload.info, u = info?.last_token_usage;
    if (!u) continue;
    // Limits may be emitted repeatedly with the same cumulative counter.
    // Counting the total on each line would greatly overstate consumption.
    const cumulative = count(info.total_token_usage?.total_tokens);
    if (cumulative && lastTotal === cumulative) continue;
    lastTotal = cumulative;
    const raw = count(u.input_tokens), cached = Math.min(raw, count(u.cached_input_tokens));
    const output = count(u.output_tokens);
    if (raw + output) samples.push({ at, input:raw-cached, output, cached, model,
      id:[at, cumulative, raw, output, cached].join("/") });
  }
  return { samples, plan };
}

function summarizeUsage(files, now, partial = false) {
  const days = [];
  const date = new Date(now);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate() - 6);
  for (let i = 0; i < 7; i++) {
    days.push({ start:+date, ...total() });
    date.setDate(date.getDate() + 1);
  }
  const session = total(), week = total(), unique = new Map();
  let plan = null, at = 0, model = "", modelAt = 0;
  for (const file of files) {
    if (file.plan && (!plan || file.plan.at > plan.at)) plan = file.plan;
    for (const s of file.samples) {
      if (s.at > now || now - s.at > WEEK) continue;
      const key = s.id || s;
      if (!unique.has(key) || unique.get(key).at <= s.at) unique.set(key, s);
    }
  }
  function add(bucket, s) {
    bucket.input += s.input; bucket.output += s.output; bucket.cached += s.cached;
    bucket.tokens += s.input + s.output; bucket.samples++;
  }
  for (const s of unique.values()) {
    at = Math.max(at, s.at);
    if (s.model && s.at >= modelAt) { model = s.model; modelAt = s.at; }
    add(week, s);
    if (now - s.at <= 5 * 3600000) add(session, s);
    const day = days.findLast(d => s.at >= d.start);
    if (day) add(day, s);
  }
  return { days, session, week, plan, model, at:at || null, partial };
}

// The live session list expires after 30 minutes. Scan independently when the
// user opens the panel, cache only parsed counters and bound large histories.
function localReader(root, agent, budget = 96 * 1024 * 1024) {
  const cache = new Map();
  return async function read(now = Date.now()) {
    let partial = false;
    const recent = [];
    async function walk(dir) {
      let entries;
      try { entries = await fs.readdir(dir, { withFileTypes:true }); }
      catch (err) { if (err.code !== "ENOENT") partial = true; return; }
      for (const entry of entries) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { await walk(file); continue; }
        if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
        try {
          const { size, mtimeMs, ino } = await fs.stat(file);
          if (size && mtimeMs >= now - WEEK) recent.push({ file, size, mtimeMs, ino });
        } catch { partial = true; }
      }
    }
    await walk(root);
    const keep = new Set(), reports = [];
    let remaining = budget;
    for (const f of recent.sort((a,b) => b.mtimeMs - a.mtimeMs)) {
      if (!remaining) { partial = true; break; }
      const bytes = Math.min(remaining, f.size, 24 * 1024 * 1024);
      remaining -= bytes;
      if (bytes < f.size) partial = true;
      const key = [f.mtimeMs, f.size, f.ino, bytes].join("/");
      const hit = cache.get(f.file);
      keep.add(f.file);
      if (hit?.key === key) { reports.push(hit.report); continue; }
      try {
        const buffer = Buffer.alloc(bytes);
        const handle = await fs.open(f.file, "r");
        let read;
        try { read = await handle.read(buffer, 0, bytes, f.size - bytes); }
        finally { await handle.close(); }
        if (read.bytesRead !== bytes) { partial = true; continue; }
        const report = parseUsage(agent, buffer.toString("utf8"));
        reports.push(report);
        cache.set(f.file, { key, report });
      } catch { partial = true; }
    }
    for (const file of cache.keys()) if (!keep.has(file)) cache.delete(file);
    return summarizeUsage(reports, now, partial);
  };
}
module.exports = { parseUsage, summarizeUsage, localReader };
