const test = require("node:test");
const assert = require("node:assert");
const { contextOf, short } = require("../src/usage");
const asst = (usage, model = "claude-sonnet-5-5") => ({ type: "assistant", message: { model, usage } });

test("context is the newest assistant turn's prompt size", () => {
  const c = contextOf([{ type: "user" }, asst({ input_tokens: 10, cache_read_input_tokens: 90000, cache_creation_input_tokens: 10000, output_tokens: 5 }), asst({ input_tokens: 1 })]);
  assert.deepStrictEqual([c.tokens, c.limit, c.pct], [100010, 200000, 50]);
});
test("past 200k tokens the window must be the 1M one", () => {
  assert.strictEqual(contextOf([asst({ input_tokens: 400000 })]).pct, 40);
});
test("no usage means no meter", () => {
  assert.strictEqual(contextOf([]), null);
  assert.strictEqual(contextOf(null), null);
  assert.strictEqual(contextOf([asst({}), { type: "user" }]), null);
});
test("short token counts", () => {
  assert.deepStrictEqual([short(950), short(64000), short(1250000)], ["950", "64k", "1.3M"]);
});

const { codexLimits, claudeTurns, tally } = require("../src/usage");
test("codex limits come from the newest rate_limits line", () => {
  const line = pct => JSON.stringify({ timestamp: "2026-11-16T13:00:00Z", type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: pct, window_minutes: 300, resets_at: 1794851700 }, secondary: { used_percent: 5, window_minutes: 10080, resets_at: 1795232100 } } } });
  const l = codexLimits([line(3), line(11), "{}"].join("\n"));
  assert.deepStrictEqual([l.session.pct, l.week.pct, l.session.resetsAt], [11, 5, 1794851700000]);
  assert.strictEqual(codexLimits("nothing"), null);
});
test("claude usage dedupes replies and splits 5 h / 7 day windows", () => {
  const now = Date.parse("2026-11-18T12:00:00Z");
  const e = (id, ts, n) => JSON.stringify({ type: "assistant", timestamp: ts, message: { id, usage: { input_tokens: n, output_tokens: 0 } } });
  const turns = claudeTurns([e("a", "2026-11-18T11:00:00Z", 100), e("a", "2026-11-18T11:00:00Z", 100), e("b", "2026-11-15T11:00:00Z", 50), e("c", "2026-11-01T11:00:00Z", 999)].join("\n"));
  assert.deepStrictEqual(tally(turns, now), { session: { tokens: 100, turns: 1 }, week: { tokens: 150, turns: 2 } });
});
test("claude plan limits from the usage endpoint", () => {
  const { claudeLimits } = require("../src/usage");
  const l = claudeLimits({ five_hour: { utilization: 13.0, resets_at: "2026-11-18T18:10:00Z" }, seven_day: { utilization: 47.4 } });
  assert.deepStrictEqual([l.session.pct, l.week.pct, l.week.resetsAt], [13, 47, null]);
  assert.strictEqual(claudeLimits({}), null);
});

const { parseUsage, summarizeUsage, localReader } = require("../src/ai-metrics");
const { aiRemaining, aiWindow, aiChart } = require("../renderer/ai-panel");
const now = new Date(2026, 11, 25, 11, 30).getTime(), hour = 3600000;
const sample = (n, when, id = "a") => JSON.stringify({ type:"assistant", timestamp:new Date(when).toISOString(),
  message:{ id, model:"example", content:"private", usage:{ input_tokens:n, cache_creation_input_tokens:5, cache_read_input_tokens:75, output_tokens:3 } } });
const recorded = (total, when) => JSON.stringify({ timestamp:new Date(when).toISOString(), payload:{ type:"token_count",
  info:{ total_token_usage:{total_tokens:total}, last_token_usage:{input_tokens:120,cached_input_tokens:100,output_tokens:12,reasoning_output_tokens:4} } } });
test("AI countdown keeps whole days and does not count partial days twice", () => {
  assert.strictEqual(aiRemaining((6 * 24 + 21) * hour), "6d 21h");
  assert.strictEqual(aiRemaining(59 * 60000), "59min");
  assert.strictEqual(aiRemaining(24 * hour), "1d");
});
test("expired or missing quota readings are distinct from a measured zero", () => {
  assert.deepStrictEqual(aiWindow({ pct:42, resetsAt:now }, now), { expired:true });
  assert.strictEqual(aiWindow(null, now), null);
  assert.strictEqual(aiWindow({pct:0}, now).left, 100);
  assert.strictEqual(aiWindow({pct:96}, now).left, 4);
});
test("Codex skips unrelated and incomplete limit events", () => {
  const event = (minutes, id) => JSON.stringify({ payload:{rate_limits:{limit_id:id,primary:{used_percent:35, window_minutes:minutes}}} });
  assert.equal(codexLimits(event(360, "codex")), null);
  const l = codexLimits([event(10080,"codex"),event(300,"code_review"),event(null,"codex")].join("\n"));
  assert.strictEqual(l.week.pct, 35);
  assert.ok(!l.session);
});
test("Codex counts deltas only once, excludes cached and embedded reasoning tokens", () => {
  const context = JSON.stringify({type:"turn_context", timestamp:new Date(now-hour).toISOString(),payload:{model:"test-model"}});
  const content = [context, recorded(1000, now-hour), recorded(1000, now-100), recorded(1132,now)].join("\n");
  const stats = summarizeUsage([parseUsage("codex",content)],now);
  assert.deepStrictEqual(stats.week, {input:40,output:24,cached:200,tokens:64,samples:2});
  assert.equal(stats.model,"test-model");
});
test("Claude includes cache creation but not reads and merges repeated assistant IDs across logs", () => {
  const report = parseUsage("claude", [sample(8,now-hour),sample(8,now-20),sample(3,now-6*hour,"b")].join("\n"));
  const s = summarizeUsage([report,report],now);
  assert.strictEqual(s.session.tokens,16);
  assert.strictEqual(s.week.tokens,27);
  assert.strictEqual(s.week.cached,150);
  assert.ok(!JSON.stringify(s).includes("private"));
});
test("rolling hours and local calendar days include only the matching records", () => {
  const midnight = new Date(now).setHours(0,0,0,0);
  const r = [midnight,midnight-1,now+1,now-hour*169].map((t,i) => sample(i,t,"id"+i));
  const s = summarizeUsage([parseUsage("claude",r.join("\n"))],now);
  assert.strictEqual(s.week.samples,2);
  assert.strictEqual(s.days[6].samples,1);
  const chart = aiChart([s,null],now);
  assert.strictEqual(chart.length,7);
  assert.deepStrictEqual(chart.at(-2).counts,[9,0]);
  assert.strictEqual(chart.at(-1).sum,8);
});
test("the newest Codex plan comes from event time rather than file ordering", () => {
  const plan = (m,pct) => parseUsage("codex",JSON.stringify({timestamp:new Date(m).toISOString(),payload:{rate_limits:{secondary:{window_minutes:10080,used_percent:pct}}}}));
  assert.strictEqual(summarizeUsage([plan(now,15),plan(now-100,8)],now).plan.week.pct,15);
});
test("history finds older projects outside the live list, refreshes changed logs and reports incomplete reads", async t => {
  const fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os");
  const root = await fs.mkdtemp(path.join(os.tmpdir(),"bar-ai-"));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const file = path.join(root,"test.jsonl");
  const recent = localReader(root,"claude");
  await fs.writeFile(file,sample(100,now-3*24*hour));
  await fs.utimes(file,new Date(now),new Date(now-3*24*hour));
  assert.equal((await recent(now)).week.tokens,108);
  await fs.appendFile(file,"\n" + sample(11,now-hour,"two"));
  assert.equal((await recent(now)).week.tokens,127);
  assert.ok((await localReader(root,"claude",40)(now)).partial);
  await fs.unlink(file);
  assert.equal((await recent(now)).week.tokens,0);
});

async function usageFixture(t) {
  const fs = require("node:fs/promises"), path = require("node:path"), os = require("node:os");
  const root = await fs.mkdtemp(path.join(os.tmpdir(),"bar-ai-worker-"));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const file = path.join(root,"sample.jsonl");
  const write = async (text, append = false) => {
    if (append) await fs.appendFile(file, text);
    else await fs.writeFile(file, text);
    await fs.utimes(file, new Date(now), new Date(now));
  };
  return { root, write };
}
test("the usage worker shares reads, follows appends, and replaces counters after truncation", async t => {
  const { root, write } = await usageFixture(t);
  const { usageReader } = require("../src/ai-reader");
  const reader = usageReader(root, root);
  try {
    const model = JSON.stringify({type:"turn_context", timestamp:new Date(now-hour).toISOString(),payload:{model:"continuation"}});
    await write([model, recorded(1000,now-hour), ""].join("\n"));
    const first = reader.read(now);
    assert.strictEqual(reader.read(now), first);
    const [,old] = await first;
    assert.equal(old.week.tokens,32);
    await write([recorded(1000,now-200),recorded(1132,now-100),""].join("\n"),true);
    const [,updated] = await reader.read(now);
    assert.equal(updated.week.tokens,64);
    assert.equal(updated.model,"continuation");
    await write(recorded(100,now));
    const [,replaced] = await reader.read(now);
    assert.equal(replaced.week.tokens,32);
    assert.equal(replaced.model,"");
  } finally { await reader.close(); }
});
test("streaming preserves records across block boundaries, large attachments and a pending last line", async t => {
  const { root, write } = await usageFixture(t);
  const read = localReader(root,"claude");
  const turn = sample(12,now,"long");
  const data = sample(9,now-hour,"first") + "\n" + JSON.stringify({ type:"user", content:"x".repeat(9*1024*1024) }) + "\n";
  await write(data + " ".repeat(512*1024-70 - (Buffer.byteLength(data) % (512*1024))) + turn.slice(0,-2));
  assert.equal((await read(now)).week.tokens,17);
  await write(turn.slice(-2),true);
  const result = await read(now);
  assert.equal(result.week.tokens,37);
  assert.equal(result.partial,false);
});

test("a disabled Claude provider is excluded from the worker and from daily chart totals", async t => {
  const { root, write } = await usageFixture(t);
  const reader = require("../src/ai-reader").usageReader(null, root);
  try {
    await write(sample(300,now) + "\n" + recorded(100,now));
    const [claude, codex] = await reader.read(now);
    assert.equal(claude,null);
    const today = aiChart([codex],now).at(-1);
    assert.deepEqual(today.counts,[32]);
    assert.equal(today.sum,32);
  } finally { await reader.close(); }
});
