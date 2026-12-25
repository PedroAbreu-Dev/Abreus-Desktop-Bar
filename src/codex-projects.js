// Standard API equivalent in USD per million tokens, checked 2026-12-25.
// https://developers.openai.com/api/docs/pricing/ — input, cache read, output,
// 30-minute cache write. The tier is determined per request, before aggregation.
const path = require("node:path");
const { createHash } = require("node:crypto");
const RATES = new Map([
  ["gpt-6.3-astra", [8,.40,40,10]], ["gpt-6.2-astra", [8,.40,40,10]],
  ["gpt-6.2-sol", [2,.10,10,2.50]], ["gpt-6.1-terra", [1,.05,5,1.25]],
  ["gpt-6-luna", [.10,.01,.5,.125]],
]);

function apiCost({model,input,output,cached,written=0}) {
  const rates = RATES.get(model?.replace(/-\d{4}-\d{2}-\d{2}$/,""));
  if (!rates) return null;
  const [prompt,read,out,write] = rates;
  const long = input + cached > 272000;
  const newInput = input - written;
  return ((newInput*prompt + cached*read + written*write)*(long ? 2 : 1) + output*out*(long ? 1.5 : 1))/1e6;
}

// Paths are keys only inside the worker. Never read directories named by a log.
function folder(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 4096) return "";
  const raw = value.replace(/^\\\\\?\\/, "");
  const win = /^[a-z]:[\\/]|^\\\\/i.test(raw);
  if (!win && !raw.startsWith("/")) return "";
  return (win ? path.win32.normalize(raw).replaceAll("\\","/") : path.posix.normalize(raw)).replace(/\/+$/,"");
}
function identity(dir) { return /^[a-z]:|^\/\//i.test(dir) ? dir.toLowerCase() : dir; }
function projectLabels(folders) {
  const names = new Map();
  const parts = [...folders].map(([key,v])=>[key,v.split("/").filter(Boolean)]);
  const suffix = (p,n) => p.slice(-n).join("/");
  for (const [key,p] of parts) {
    if (!key || !p.length) { names.set(key,"Sem projeto"); continue; }
    let n = 1;
    while (n < p.length && parts.some(([other,q]) => other !== key && suffix(p,n).toLowerCase() === suffix(q,n).toLowerCase())) n++;
    let label = suffix(p,n).replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,"").slice(-90) || "Pasta";
    if (label === "Sem projeto") label += " (pasta)";
    const original = label;
    for (let i = 2; [...names.values()].includes(label); i++) label = original + " · " + i;
    names.set(key,label);
  }
  return names;
}

const idOf = v => typeof v === "string" && v.length <= 128 ? v : "";
function context(report,e,at,model) {
  const p = e.payload;
  if (!p) return;
  if (e.type === "session_meta") {
    report.dir = report.initial = folder(p.cwd);
    const remote = p.git?.repository_url;
    if (typeof remote === "string" && remote.trim()) {
      const clean = remote.trim().replace(/^(https?:\/\/)[^/]*@/i,"$1").replace(/[?#].*$/,"").replace(/\.git\/?$/i,"");
      report.repo = createHash("sha256").update(clean).digest("hex");
    }
    report.child = !!p.source?.subagent;
    return;
  }
  if (e.type === "turn_context") {
    report.model = model;
    report.dir = folder(p.cwd) || report.dir;
  } else if (!["task_started","task_complete","turn_aborted"].includes(p.type)) return;
  const turn = idOf(p.turn_id) || report.turn;
  if (!turn) return;
  const prev = report.turns.get(turn);
  const root = idOf(p.root_turn_id) || prev?.root || turn;
  const item = { ...prev, root, child:report.child || root !== turn, dir:report.dir || prev?.dir || "" };
  if (e.type === "turn_context" || p.type === "task_started") {
    report.turn = turn;
    report.root = root;
    if (model) item.model = model;
    if (p.type === "task_started") { item.start = at; report.model = ""; }
  } else {
    // A subagent's completion is not evidence of a completed user request.
    item.end = at;
    item.done = p.type === "task_complete";
    if (Number.isFinite(p.duration_ms) && p.duration_ms >= 0) item.duration = p.duration_ms;
    else if (item.start && at >= item.start) item.duration = at - item.start;
  }
  report.turns.set(turn,item);
}

const empty = () => ({tokens:0, input:0, output:0, cached:0, usd:0, priced:0, unknown:0});
function add(bucket,s) {
  const usd = apiCost(s);
  bucket.input += s.input; bucket.output += s.output; bucket.cached += s.cached;
  bucket.tokens += s.input + s.output;
  if (usd === null) bucket.unknown += s.input + s.output + s.cached;
  else { bucket.priced++; bucket.usd += usd; }
}

// Usage follows the actual executing model and local calendar day. Completed
// requests are a separate cohort, credited once to the primary model at finish.
// Their costs include linked helpers and all observed steps, not just the last.
function projectStats(files, samples, days, now) {
  const roots = new Map(), folders = new Map(), usage = new Map(), finished = new Map();
  for (const file of files) {
    for (const [id,t] of file.turns || []) {
      if (t.child || id !== t.root) continue;
      const previous = roots.get(id);
      if (!previous || (t.end || 0) > (previous.end || 0)) roots.set(id,t);
    }
  }
  // Link worktrees only with matching repository metadata. In particular,
  // two unrelated checkouts called "app" must not be merged by basename.
  const origins = new Map(), preferred = new Map();
  for (const f of files) {
    if (!f.initial || !f.repo) continue;
    const key = identity(f.initial);
    if (!origins.has(key)) origins.set(key,f.repo);
    else if (origins.get(key) !== f.repo) origins.set(key,null);
    const other = preferred.get(f.repo);
    if (!other || f.initial.length < other.length) preferred.set(f.repo,f.initial);
  }
  const midnight = days[0].start;
  const dayOf = time => days.findLast(d => d.start <= time)?.start;
  for (const s of samples) {
    const root = roots.get(s.root);
    const dir = root?.dir || s.dir || "";
    const base = identity(dir), repo = origins.get(base);
    const key = repo ? "repo:" + repo : base;
    folders.set(key,preferred.get(repo) || dir);
    const day = dayOf(s.at);
    if (day != null) {
      const model = s.model || "Modelo desconhecido";
      const group = JSON.stringify([day,key,model]);
      if (!usage.has(group)) usage.set(group,{ day, project:key, model, ...empty() });
      add(usage.get(group),s);
    }
    if (!root?.done || root.end < midnight || root.end > now || root.start < midnight) continue;
    if (!finished.has(s.root)) finished.set(s.root, { day:dayOf(root.end), project:key,
      model:root.model || "Modelo desconhecido", duration:root.duration, ...empty() });
    add(finished.get(s.root),s);
  }
  const names = projectLabels(folders);
  const rows = map => [...map.values()].map(r => ({...r,project:names.get(r.project)}));
  return { usage:rows(usage), completed:rows(finished) };
}
module.exports = { apiCost, context, projectStats };
