const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { parseUsage, summarizeUsage, localReader } = require("../src/ai-metrics");
const { apiCost } = require("../src/codex-projects");
const { codexInsights } = require("../renderer/ai-insights");

const now = new Date(2026,11,25,12).getTime();
const day = 86400000, sol = "gpt-6.2-sol", astra = "gpt-6.3-astra";
const line = (type,payload,at) => JSON.stringify({type,timestamp:new Date(at).toISOString(),payload});
const event = (type,p,at) => line("event_msg",{type,...p},at);
function trace(id, {root=id, at=now-60000, cwd="C:\\dev\\App", repo, model=sol, duration=5000,
                    finish="task_complete", child=false}={}) {
  const turn = {turn_id:id,root_turn_id:root};
  const usage = {input_tokens:150, cached_input_tokens:100, output_tokens:10};
  return [
    line("session_meta",{cwd,source:child ? {subagent:"other"} : "vscode", git:{repository_url:repo}},at),
    event("task_started",turn,at),
    line("turn_context",{...turn,model,cwd},at),
    event("token_count",{info:{total_token_usage:{total_tokens:160},last_token_usage:usage}},at+100),
    finish && event(finish,{...turn,duration_ms:duration,last_agent_message:"private text"},at+duration),
  ].filter(Boolean).join("\n") + "\n";
}
const summary = (...texts) => summarizeUsage(texts.map(s=>parseUsage("codex",s)),now);
const view = (...texts) => codexInsights(summary(...texts).projects,now);

test("one delivery includes linked helper costs but actual usage follows each model", () => {
  const main = trace("main-id");
  const aux = trace("aux-id",{root:"main-id",model:astra,cwd:"C:\\other\\temp",child:true});
  const stats = summary(aux,main,main);
  const d = codexInsights(stats.projects,now);
  assert.deepEqual(d.projects.map(r=>[r.name,r.tokens,r.done]), [["App",120,1]]);
  assert.deepEqual(d.models.map(r=>r.name).sort(), [sol,astra]);
  assert.equal(d.delivered[0].name,sol);
  assert.equal(d.delivered[0].perTokens,120);
  assert.equal(d.delivered[0].perRequest,d.total.usd);
  assert.equal(d.total.tokens,stats.days.at(-1).tokens);
  assert.doesNotMatch(JSON.stringify(stats),/private text|main-id|aux-id|dev|temp/);
});
test("in-progress, interrupted and orphaned subagents consume tokens without a delivery", () => {
  const d = view(trace("a",{finish:null}),trace("b",{finish:"turn_aborted"}),trace("c",{child:true}));
  assert.equal(d.total.tokens,180);
  assert.equal(d.count,0);
  assert.deepEqual(d.delivered,[]);
});
test("Windows paths and known worktrees merge, unrelated folders stay separate", () => {
  const repo = "https://example.org/demo.git";
  const d = view(trace("a",{repo}), trace("b",{cwd:"c:/DEV/App/"}),
    trace("c",{cwd:"C:\\worktrees\\1\\App",repo:"https://private@example.org/demo"}),
    trace("d",{cwd:"D:\\misc\\App"}));
  assert.deepEqual(d.projects.map(r=>r.tokens),[180,60]);
  assert.equal(new Set(d.projects.map(r=>r.name)).size,2);
  assert.doesNotMatch(JSON.stringify(d),/private|example\.org|worktrees/);
  assert.equal(codexInsights(summary(trace("e"),trace("f",{cwd:"/elsewhere/Lib"})).projects,now,7,null,"Lib").delivered[0].count,1);
});
test("cost uses uncached input, cache rates, model version and per-call long context", () => {
  assert.equal(apiCost({model:sol+"-2026-12-01",input:50,cached:100,output:10,written:10}),215/1e6);
  assert.equal(apiCost({model:astra,input:271000,cached:1000,output:100}),(271000*8+400+4000)/1e6);
  assert.equal(apiCost({model:astra,input:271001,cached:1000,output:100}),((271001*8+400)*2+6000)/1e6);
  assert.equal(apiCost({model:"unknown",input:1,cached:1,output:1}),null);
});
test("unpriced usage is explicit and cannot be mistaken for a free delivery", () => {
  const model = "codex-auto-review";
  const d = view(trace("a",{model,cwd:""}));
  assert.equal(d.projects[0].name,"Sem projeto");
  assert.equal(d.delivered[0].perRequest,null);
  assert.deepEqual(d.unknownModels,[model]);
  const mixed = view(trace("p"),trace("r",{model,child:true,root:"p"}));
  assert.equal(mixed.delivered[0].unknown,160);
  assert.equal(mixed.delivered[0].perRequest,210/1e6);
});
test("calendar ranges and a specific day agree with the existing counters", () => {
  const stats=summary(...[0,6,7,29,30].map(i=>trace(String(i),{at:now-i*day-60000})));
  for (const [period,count] of [[1,1],[7,2],[30,4]]) {
    const d = codexInsights(stats.projects,now,period);
    assert.equal(d.count,count);
    assert.equal(d.total.tokens,count*60);
  }
  assert.equal(codexInsights(stats.projects,now,7,stats.days[0].start).count,1);
  assert.equal(stats.days.reduce((s,r)=>s+r.tokens,0),120);
  assert.equal(stats.session.tokens,60);
});
test("a request crossing midnight is costed once on completion, usage stays on its day", () => {
  const at = new Date(2026,11,24,23,59,58).getTime();
  const d = codexInsights(summary(trace("a",{at})).projects,now,1);
  assert.equal(d.total.tokens,0);
  assert.equal(d.delivered[0].count,1);
  assert.equal(d.delivered[0].perTokens,60);
});
test("median duration ignores outliers and averages both middle observations", () => {
  const data = [500,30000,1000,600].map((duration,i)=>trace(String(i),{duration}));
  assert.equal(view(...data).delivered[0].median,800);
  assert.equal(view(...data.slice(0,3)).delivered[0].median,1000);
});
test("incremental reader keeps attribution and re-evaluates completion on append", async t => {
  const root=await fs.mkdtemp(join(tmpdir(),"codex-stats-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=join(root,"log.jsonl"), read=localReader(root,"codex");
  const start=trace("a",{finish:null});
  await fs.writeFile(file,start);
  await fs.utimes(file,new Date(now),new Date(now));
  assert.equal((await read(now)).projects.completed.length,0);
  await fs.appendFile(file,trace("a").slice(start.length));
  await fs.utimes(file,new Date(now+1000),new Date(now+1000));
  const after=await read(now);
  assert.equal(after.projects.completed[0].model,sol);
  assert.equal(after.projects.completed[0].project,"App");
  assert.equal(after.projects.completed[0].tokens,60);
  assert.deepEqual((await read(now)).projects,after.projects);
});
