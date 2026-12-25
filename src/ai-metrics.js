// Read only counters and attribution fields. Never return file paths, prompts,
// tool arguments, message IDs or full log records to the consumption view.
const fs = require("node:fs/promises");
const path = require("node:path");
const { codexLimits } = require("./usage");
const { forecast } = require("./codex-quota");
const { context, projectStats } = require("./codex-projects");
const WEEK = 7 * 86400000, MONTH = 30 * 86400000;
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
const modelName = s => typeof s === "string" && /^[\w.:/-]{1,95}$/.test(s) ? s : "";
const total = () => ({ input:0, output:0, cached:0, tokens:0, samples:0 });

function newReport() {
  return { samples:[], readings:new Map(), turns:new Map(), turn:"", root:"", child:false, dir:"",
    plan:null, model:"", lastTotal:0, partial:false };
}
function parseUsage(agent, text) {
  const report = newReport();
  for (const line of text.split("\n")) record(agent, line, report);
  return report;
}

function record(agent, line, report) {
  if (agent === "claude") {
    if (!line.includes('"usage"')) return;
  } else {
    const head = line.length > 2048 ? line.slice(0,2048) : line;
    if (!head.includes('"token_count"') && !head.includes('"rate_limits"') &&
        !head.includes('"turn_context"') && !head.includes('"session_meta"') &&
        !head.includes('"task_started"') && !head.includes('"task_complete"') && !head.includes('"turn_aborted"')) return;
  }
  if (Buffer.isBuffer(line)) line = line.toString("utf8");
  let e;
  try { e = JSON.parse(line); } catch { return; }
  const at = Date.parse(e?.timestamp);
  if (!Number.isFinite(at)) return;
  if (agent === "claude") {
    const u = e.type === "assistant" && e.message?.usage;
    if (!u) return;
    const input = count(u.input_tokens) + count(u.cache_creation_input_tokens);
    const output = count(u.output_tokens), cached = count(u.cache_read_input_tokens);
    if (input + output + cached) report.samples.push({ at, id:e.message.id || e.uuid, input, output, cached, model:modelName(e.message.model) });
    return;
  }
  if (line.includes('"rate_limits"')) {
    const next = codexLimits(line);
    if (next) {
      const minute = Math.floor(next.at / 60000);
      if (next.at >= (report.readings.get(minute)?.at || 0)) report.readings.set(minute, next);
      if (!report.plan || next.at >= report.plan.at) report.plan = next;
    }
  }
  if (e.type === "turn_context" || e.type === "session_meta" || e.type === "event_msg")
    context(report,e,at,modelName(e.payload?.model));
  if (e.payload?.type !== "token_count") return;
  const info = e.payload.info, u = info?.last_token_usage;
  if (!u) return;
  // Limits may be emitted repeatedly with the same cumulative counter.
  // Counting the total on each line would greatly overstate consumption.
  const cumulative = count(info.total_token_usage?.total_tokens);
  if (cumulative && report.lastTotal === cumulative) return;
  report.lastTotal = cumulative;
  const raw = count(u.input_tokens), cached = Math.min(raw, count(u.cached_input_tokens));
  const written = Math.min(raw - cached, count(u.cache_write_input_tokens));
  const output = count(u.output_tokens);
  if (raw + output) report.samples.push({ at, input:raw-cached, output, cached, written, model:report.model,
    root:report.root, dir:report.dir,
    id:[report.turn, at, cumulative, raw, output, cached].join("/") });
}

function summarizeUsage(files, now, partial = false, agent = "codex") {
  const calendar = [];
  const date = new Date(now);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate() - 29);
  for (let i = 0; i < 30; i++) {
    calendar.push({ start:+date, ...total() });
    date.setDate(date.getDate() + 1);
  }
  const days = calendar.slice(-7);
  const session = total(), week = total(), unique = new Map();
  const readings = [];
  let plan = null, at = 0, model = "", modelAt = 0;
  for (const file of files) {
    for (const point of file.readings?.values() || []) {
      if (point.at <= now && now - point.at <= WEEK) {
        readings.push(point);
        if (!plan || point.at > plan.at) plan = point;
      }
    }
    for (const s of file.samples) {
      if (s.at > now || s.at < (agent === "codex" ? calendar[0].start : now - WEEK)) continue;
      const key = s.id || s;
      if (!unique.has(key) || unique.get(key).at <= s.at) unique.set(key, s);
    }
  }
  function add(bucket, s) {
    bucket.input += s.input; bucket.output += s.output; bucket.cached += s.cached;
    bucket.tokens += s.input + s.output; bucket.samples++;
  }
  for (const s of unique.values()) {
    if (now - s.at > WEEK) continue;
    at = Math.max(at, s.at);
    if (s.model && s.at >= modelAt) { model = s.model; modelAt = s.at; }
    add(week, s);
    if (now - s.at <= 5 * 3600000) add(session, s);
    const day = days.findLast(d => s.at >= d.start);
    if (day) add(day, s);
  }
  return { days, session, week, plan, model, at:at || null, partial, ...(plan && { forecast:forecast(readings,plan,now) }),
    ...(agent === "codex" && { projects:projectStats(files,unique.values(),calendar,now) }) };
}

// Streaming keeps even multi-GB session histories out of the UI process.
// Very long lines are generally media attachments. Bound the space for a
// single record and flag a skipped usage record rather than losing a file.
const MAX_RECORD = 8 * 1024 * 1024;
async function scanLog(agent, f, scratch, previous, now) {
  const append = previous?.ended && previous.ino === f.ino && previous.birth === f.birth &&
    previous.size < f.size && previous.mtime <= f.mtime;
  let pos = append ? previous.size : 0;
  const report = append ? { ...previous.report, turns:new Map(previous.report.turns), readings:new Map([...previous.report.readings].filter(([,p]) => p.at >= now - WEEK)), samples:previous.report.samples.filter(s => s.at >= now - (agent === "codex" ? MONTH : WEEK)) } : newReport();
  const handle = await fs.open(f.file, "r");
  let parts = [], length = 0, skip = false, ended = false;
  function piece(bytes, end) {
    if (!skip && length + bytes.length > MAX_RECORD) {
      const head = Buffer.concat([...parts, bytes], 2048).toString("utf8");
      if (agent === "claude" ? /"type"\s*:\s*"assistant"/.test(head) : /"token_count"|"turn_context"|"rate_limits"|"session_meta"|"task_started"|"task_complete"|"turn_aborted"/.test(head)) report.partial = true;
      skip = true;
      parts = [];
    }
    if (!skip) {
      if (end) record(agent, length ? Buffer.concat([...parts,bytes]) : bytes, report);
      else if (bytes.length) { parts.push(Buffer.from(bytes)); length += bytes.length; }
    }
    if (end) { parts = []; length = 0; skip = false; }
  }
  try {
    while (pos < f.size) {
      const { bytesRead } = await handle.read(scratch, 0, Math.min(f.size - pos, scratch.length), pos);
      if (!bytesRead) throw Error("Log truncated during scan");
      pos += bytesRead;
      const block = scratch.subarray(0, bytesRead);
      let start = 0, stop;
      while ((stop = block.indexOf(10, start)) !== -1) {
        piece(block.subarray(start, stop), true);
        start = stop + 1;
      }
      ended = start === bytesRead;
      if (!ended) piece(block.subarray(start), pos === f.size);
    }
  } finally { await handle.close(); }
  return { ...f, ended, report };
}

async function recentLogs(root, now, horizon = WEEK) {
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
        const { size, mtimeMs:mtime, ino, birthtimeMs:birth } = await fs.stat(file);
        if (size && mtime >= now - horizon) recent.push({ file, size, mtime, ino, birth });
      } catch { partial = true; }
    }
  }
  await walk(root);
  return { partial, recent:recent.sort((a,b) => b.mtime - a.mtime) };
}

// Only reuse counters for a growing file after a complete newline. Re-read
// replacements and incomplete records, and drop files outside the reporting period.
function localReader(root, agent, budget = 16 * 1024 ** 3) {
  const cache = new Map();
  return async function read(now = Date.now()) {
    const listing = await recentLogs(root, now, agent === "codex" ? MONTH : WEEK);
    let { partial, recent } = listing;
    const keep = new Set(), reports = [], scratch = Buffer.allocUnsafe(512 * 1024);
    let remaining = budget;
    for (const f of recent) {
      if (f.size > remaining) { partial = true; continue; }
      remaining -= f.size;
      const hit = cache.get(f.file);
      const unchanged = hit && hit.mtime === f.mtime && hit.size === f.size && hit.ino === f.ino && hit.birth === f.birth;
      try {
        const next = unchanged ? hit : await scanLog(agent, f, scratch, hit, now);
        keep.add(f.file);
        reports.push(next.report);
        if (next.report.partial) partial = true;
        cache.set(f.file, next);
      } catch { partial = true; }
    }
    for (const file of cache.keys()) if (!keep.has(file)) cache.delete(file);
    return summarizeUsage(reports, now, partial, agent);
  };
}
module.exports = { parseUsage, summarizeUsage, localReader, recentLogs };
