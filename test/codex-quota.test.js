const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises"), os = require("node:os"), path = require("node:path");
const { DEFAULTS, preferences, forecast, evaluate } = require("../src/codex-quota");
const { createMonitor, latestPlan } = require("../src/codex-monitor");
const { parseUsage, summarizeUsage } = require("../src/ai-metrics");
const { checkConfig } = require("../src/config-check");
const H = 3600000, now = Date.now(), end = now + 2*H;
const sample = (pct, at=now, resetsAt=end, key="session") => ({ at, [key]:{pct,resetsAt} });
const line = (pct, at, reset=end) => JSON.stringify({timestamp:new Date(at).toISOString(),payload:{
  type:"token_count", rate_limits:{limit_id:"codex",primary:{used_percent:pct,window_minutes:300,resets_at:Math.floor(reset/1000)}},
}});
const update = (state, plan, at=now, config={}) => evaluate(state,plan,at,{...DEFAULTS,...config});

test("5h forecast projects the actual plan slope across files and ignores old cycles", () => {
  const a = parseUsage("codex",[line(10,now-2*H,now-H),line(40,now-H)].join("\n"));
  const b = parseUsage("codex",[line(60,now-H/2),line(80,now)].join("\n"));
  const result = summarizeUsage([b,a],now);
  assert.equal(result.forecast.session.status,"before");
  assert.equal(result.forecast.session.at,now+H/2);
  assert.equal(result.forecast.session.change,40);
  assert.ok(!result.forecast.week);
  assert.equal(result.week.tokens,0);
});
test("weekly forecast includes quiet time, labels early estimates and distinguishes a later renewal", () => {
  const w = (n,t) => sample(n,now-t*H,now+100*H,"week");
  const plans = [w(25,5),w(31,3),w(35,0)];
  const early = forecast(plans,plans[2],now).week;
  assert.equal(early.at,now+32.5*H);
  assert.equal(early.early,true);
  const slow = forecast([w(24,48),...plans],plans[2],now).week;
  assert.equal(slow.status,"after");
  assert.equal(slow.early,false);
});
test("a short, flat, corrected, stale or missing series cannot promise a time", () => {
  const points = [sample(50,now-H),sample(53,now-H/2),sample(54)];
  assert.equal(forecast(points,points[2],now+H).session.status,"stale");
  for (const last of [sample(49),sample(51)]) assert.equal(forecast([...points,last],last,now).session.status,"learning");
  assert.equal(forecast([sample(1,now-9000),sample(20,now-5000),sample(95)],sample(95),now).session.status,"learning");
  assert.deepEqual(forecast(points,sample(99,now,null),now),{});
  assert.deepEqual(forecast(points,sample(100),now),{});
  assert.deepEqual(forecast(points,points[2],end),{});
});
test("80 and 95 fire once per period, even across jitter, restarts and corrected readings", () => {
  let state = {};
  const alerts = [];
  for (const [i,n] of [79,80,81,77,80,95,97,100].entries()) {
    const r = update(JSON.parse(JSON.stringify(state)),sample(n,now+i,end+i*1000),now+i);
    alerts.push(...r.alerts);
    state = r.state;
  }
  assert.deepEqual(alerts.map(x=>x.threshold),[80,95]);
  assert.deepEqual(update(state,sample(80,now-3000,end+1000000),now+9).alerts,[]);
});
test("a jump over both thresholds sends only the urgent one for each reported window", () => {
  const result = update({}, {...sample(97),week:{pct:80,resetsAt:now+90*H}});
  assert.deepEqual(result.alerts.map(x=>[x.key,x.kind]),[["session","critical"],["week","warning"]]);
  assert.deepEqual(update(result.state,sample(99)).alerts,[]);
});
test("a deadline alone never invents a new balance and is not repeated after confirmation", () => {
  const first = update({},sample(96));
  const due = update(first.state,null,end);
  assert.deepEqual(due.alerts,[{key:"session",kind:"renew",confirmed:false,pct:null}]);
  assert.deepEqual(update(due.state,null,end+1).alerts,[]);
  const fresh = update(due.state,sample(2,end+1,end+5*H),end+1);
  assert.deepEqual(fresh.alerts,[]);
  assert.equal(update(fresh.state,sample(80,end+H,end+5*H),end+H).alerts[0].threshold,80);
});
test("a confirmed renewal includes the new reading, an early plan change does not announce a reset", () => {
  const first = update({},sample(65)).state;
  const next = update(first,sample(3,end,end+5*H),end);
  assert.deepEqual(next.alerts,[{key:"session",kind:"renew",confirmed:true,pct:3}]);
  assert.deepEqual(update(first,sample(3,now+H,end+3*H),now+H).alerts,[]);
  assert.deepEqual(update(first,null,end+H,{codexRenew:false}).alerts,[]);
});
test("disabled alerts, window selection, custom percentages and invalid values are respected", () => {
  const prefs = preferences({codexForecast:false,codexWarning:"70",codexCritical:"0",codexRenew:false});
  assert.equal(prefs.codexWarning,70);
  assert.equal(prefs.codexCritical,0);
  assert.equal(prefs.codexForecast,false);
  const r = update({},sample(71),now,prefs);
  assert.equal(r.alerts[0].threshold,70);
  assert.deepEqual(update(r.state,sample(97),now,prefs).alerts,[]);
  assert.deepEqual(update({},sample(99),now,{codexWindows:"week"}).alerts,[]);
  assert.deepEqual(update({},sample(96),now,{codexCritical:0,codexWarning:0}).alerts,[]);
  assert.deepEqual(checkConfig({codexForecast:"yes",codexWarning:110,codexWindows:"x"},DEFAULTS).config,DEFAULTS);
});
test("monitor works with the panel closed and persists no transcript data across restarts", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"codex-alert-test-"));
  const logs = path.join(dir,"logs");
  await fs.mkdir(logs);
  const alerts = [];
  const monitor = () => createMonitor(dir,logs,a => alerts.push(a));
  let m = monitor();
  t.after(async () => { m.stop(); await fs.rm(dir,{recursive:true,force:true}); });
  const file = path.join(logs,"recent.jsonl");
  await fs.writeFile(file,'{"text":"private"}\n'+line(79.9,now-1000));
  assert.equal((await latestPlan(logs,now)).session.pct,79);
  await fs.appendFile(file,"\n"+line(84,now-500)+"\n{");
  await m.start(DEFAULTS);
  assert.equal(alerts.length,1);
  m.stop();
  m = monitor();
  await m.start(DEFAULTS);
  assert.equal(alerts.length,1);
  const saved = await fs.readFile(path.join(dir,"codex-alerts.json"),"utf8");
  assert.ok(!saved.includes("private") && !saved.includes(file));
  m.stop();
  await m.start({...DEFAULTS,codexWarning:0,codexCritical:0,codexRenew:false});
  m.observe(sample(95));
  assert.equal(alerts.length,1);
});
