// Run the real renderer and preload offline. No desktop listeners or media
// helpers are started. All activity data is synthetic and stays in the test.
const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { forNotch } = require("../src/theme-studio");
const root = path.join(__dirname, "..");
const out = path.join(root, "local", "pulse-test");
fs.mkdirSync(out, { recursive: true });
app.setPath("userData", fs.mkdtempSync(path.join(app.getPath("temp"), "pulse-test-")));
app.disableHardwareAcceleration();
const log = (...s) => {
  fs.appendFileSync(path.join(out, "result.log"), s.join(" ") + "\n");
  console.log(...s);
};
fs.writeFileSync(path.join(out, "result.log"), "");
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], commands = [];
let lastBox = {};
ipcMain.on("notchBox", (_, box) => { lastBox = box; });
ipcMain.handle("obsRec", () => null);
let aiFixture = "active";
ipcMain.handle("aiLimits", () => {
  const now = Date.now(), hour = 3600000;
  const hr = n => n * hour;
  const provider = (agent, series) => {
    const days = series.map((tokens, i) => {
      const today = new Date(now);
      today.setHours(0,0,0,0); today.setDate(today.getDate() - 6 + i);
      const input = Math.floor(tokens * .78);
      return { start:+today, input, output:tokens - input, cached:tokens*2, samples:7, tokens };
    });
    return {
      days, model: agent === "claude" ? "claude-sonnet" : "gpt-codex",
      week:{ samples:49, tokens:series.reduce((a,b) => a+b) }, session:{ samples:2,tokens:series.at(-1) },
      plan: agent === "claude" ? { at:now, session:{ pct:38,resetsAt:now+hr(2.6) }, week:{ pct:58,resetsAt:now+hr(79) } }
        : { at:now - 26*60000, session:{ pct:21,resetsAt:now+hr(4.2) }, week:{ pct:4,resetsAt:now+hr(165) } },
    };
  };
  const claude = provider("claude",[25200,44800,21100,58300,40900,24200,28100]);
  const codex = provider("codex",[17000,27100,27600,28700,32600,12600,35400]);
  const models = ["gpt-6.3-astra","gpt-6.2-sol","gpt-6.2-astra","codex-auto-review"];
  const mockProjects = ["Estúdio Android","Loja virtual","Desktop Bar","Painel de atendimento"];
  codex.projects = { usage:[], completed:[] };
  for (const [i,project] of mockProjects.entries()) {
    for (const [j,model] of models.entries()) {
      const n = [9,6,4,2][i], day = codex.days.at(i === 0 ? -1 : -i-1).start;
      const tokens = n*[45100,23600,9300,4100][j], usd = n*[1.13,.17,.34,0][j];
      const r = { project, day, model, tokens, usd, input:Math.round(tokens*.8), output:Math.round(tokens*.2),
        cached:tokens*3, priced:j===3 ? 0 : n, unknown:j===3 ? tokens : 0 };
      codex.projects.usage.push(r);
      if (j<3) for (let k=0;k<n;k++) codex.projects.completed.push({ ...r, usd:usd/n, tokens:tokens/n,
        unknown:j===0 ? 100 : 0, duration:[143,57,76][j]*1000 });
    }
  }
  if (aiFixture === "partial") {
    claude.plan = null;
    codex.plan.session = null;
    codex.plan.week.resetsAt = now - hour;
  }
  if (aiFixture === "empty") return { checked:now, connected:false, claude:{}, codex:{} };
  if (aiFixture === "codex" || aiFixture === "noForecast") {
    codex.plan.session = null;
    codex.plan.week.pct = 62;
    codex.forecast = { week:{ status:"before", at:now + hr(29), freshUntil:now+hr(8), change:19, span:hr(14.5), early:true } };
    return { claudeEnabled:false, codex, checked:now, connected:true, quotaPrefs:{ codexForecast:aiFixture === "codex" } };
  }
  codex.forecast = { week:{ status:"after", at:now+hr(240), freshUntil:now+hr(8), change:2, span:hr(5), early:true } };
  return { claudeEnabled:true, claude, codex, checked:now, connected:true };
});
const changes = [], devCalls = [];
let selected = null;
ipcMain.handle("devGit", (_, cwd, action) => {
  devCalls.push(["git", action]);
  if (action === "choose") selected = {
    repo:"Abreus Desktop Bar", cwd:"C:/Projetos/Abreus Desktop Bar", branch:"feature/dev-menu",
    tracked:true, ahead:2, behind:0, files:[
      { code:"M", file:"renderer/desktop.js" }, { code:"A", file:"renderer/dev-panel.css" },
      { code:"A", file:"renderer/dev-panel.js" }, { code:"M", file:"src/main.js" },
    ],
  };
  if (action === "auto") selected = null;
  return { manual:!!selected, project:selected };
});
ipcMain.handle("devPorts", () => {
  devCalls.push(["ports"]);
  return [{ port:3000, pid:5301, name:"node.exe" }, { port:8080, pid:3901, name:"java.exe" }];
});
ipcMain.handle("devCopy", (_, text) => { devCalls.push(["copy", text]); return true; });
ipcMain.handle("snippetsGet", () => [{ name:"Listar dispositivos", text:"adb devices" }, { name:"Testes", text:"gradlew test" }]);
ipcMain.handle("devDecode", () => { devCalls.push(["decode"]); return { title:"JSON", text:'{ "demo": true }' }; });
let quick = {};
ipcMain.handle("mixerGet", () => [{ app:"player", name:"Player", active:true, mute:false, vol:.55 }]);
ipcMain.handle("quickGet", () => ({ ...quick }));
ipcMain.handle("quickSet", (_, kind, value) => {
  changes.push([kind, value]);
  quick[kind] = value;
  return { ...quick };
});
ipcMain.on("toggleDnd", e => e.sender.send("dnd", true));
ipcMain.on("desktopAction", (_, action) => commands.push(action));
ipcMain.on("control", (_, v) => commands.push(v));
ipcMain.on("timerStart", (_, v) => commands.push(v));
ipcMain.on("seek", (_, v) => commands.push(v));
log("Electron", process.versions.electron);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 688, height: 284, title: "Abreus Desktop Bar · Testes", autoHideMenuBar: true, show: false, useContentSize: true,
    webPreferences: { preload: path.join(root, "src", "preload.js"), offscreen: true, backgroundThrottling: false } });
  const wc = win.webContents;
  // Use only this offscreen renderer's frames, even if the desktop is covered.
  let frame;
  wc.on("paint", (_, dirty, image) => { frame = image; });
  async function capture(rect) {
    frame = null;
    wc.invalidate();
    for (let i = 0; !frame && i < 30; i++) await delay(20);
    if (!frame) return wc.capturePage(rect, { stayHidden: true });
    if (!rect) return frame;
    const scale = frame.getSize().width / (await run("innerWidth"));
    return frame.crop(Object.fromEntries(Object.entries(rect).map(([k, v]) => [k, Math.round(v * scale)])));
  }
  wc.on("console-message", (_, m) => { if (m.level === "error") { errors.push(m.message); log("renderer:", m.message); } });
  const run = expr => wc.executeJavaScript(expr);
  const send = (c, data) => wc.send(c, data);
  const theme = (pillShape, motion = "off") => send("theme", { studio: forNotch({ pillShape, motion }), pet: false, accent: "#fb9952" });
  async function check(name, width, height) {
    await delay(80);
    const box = await run(`(() => {
      const n = document.getElementById("notch"), r = n.getBoundingClientRect();
      return [r.width, r.height, r.top, n.className, n.dataset.compact];
    })()`);
    log(name, ...box);
    const image = await capture();
    fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
    if (box[0] !== width) errors.push(name + " width " + box[0]);
    if (height && box[1] !== height) errors.push(name + " height " + box[1]);
    assert.ok(box[1] + box[2] <= 284);

  }
  await win.loadFile(path.join(root, "renderer", "index.html"));
  await run("document.body.style.background = '#cbd5e2'");
  theme("pulse");
  await delay(280);
  await check("rest", 126, 37);
  assert.equal(await run('getComputedStyle(document.getElementById("notch"),"::before").content'), "none");
  await run('document.querySelector(".pill").click()');
  await check("clock", 316, 94);
  await run('document.getElementById("notch").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  const cover = await run(`(() => {
    const c=document.createElement("canvas"); c.width=c.height=128;
    const x=c.getContext("2d"), g=x.createLinearGradient(0,0,85,128);
    ["#2d192b","#dc4931","#ffad58","#5a1b22"].forEach((color,i)=>g.addColorStop(i/3,color));
    x.fillStyle=g; x.fillRect(0,0,128,128);
    x.fillStyle="#ffe9b8"; x.beginPath(); x.arc(74,58,25,0,Math.PI*2); x.fill();
    x.fillStyle="#2c1524"; x.beginPath(); x.moveTo(0,80); x.lineTo(69,103); x.lineTo(128,51); x.lineTo(128,128); x.lineTo(0,128); x.fill();
    return c.toDataURL();
  })()`);
  const song = { active: true, title: "Horizonte", artist: "Serra do Sol", position: 83, duration: 254, source: "Spotify", playing: true, art: cover };
  send("media", song);
  await check("media", 188, 37);
  send("timer", Date.now()+180000);
  await check("split", 211, 37);
  await run('document.getElementById("pulseOrbit").click()');
  await check("tray-countdown", 316, 94);
  assert.ok(await run('document.getElementById("pulseStop").getBoundingClientRect().width > 0'));
  assert.equal(await run('document.querySelector("#timerBtn, #timerPanel, #pulseTimer, [data-panel=timerPanel]")'), null);
  await run('document.getElementById("notch").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  await run('document.querySelector(".pill").click()');
  await check("player", 374, 165);
  // Keep a documentation shot of the live renderer with only synthetic metadata.
  await run(`document.body.style.background = "radial-gradient(ellipse at 10% 104%, #ffbe64, transparent 49%), radial-gradient(ellipse at 90% 0%, #f9cbe1, transparent 48%), linear-gradient(124deg, #f37552, #ab87c4 66%, #6384bd)"`);
  await run('document.getElementById("notch").style.top = "50px"');
  await delay(80);
  const preview = await capture({ x: 0, y: 0, width: 688, height: 265 });
  fs.writeFileSync(path.join(out, "pulse.png"), preview.toPNG());
  await run('document.getElementById("notch").style.removeProperty("top")');
  await run("document.body.style.background = '#cbd5e2'");
  // A drag from 25% to 75% should send a single seek on release.
  const [left, width, y] = await run('(() => { const r = document.getElementById("seekArea").getBoundingClientRect(); return [r.left, r.width, Math.round(r.top+r.height/2)]; })()');
  for (const [type, at] of [["mouseMove", .25], ["mouseDown", .25], ["mouseMove", .75], ["mouseUp", .75]]) {
    wc.sendInputEvent({ type, button: "left", x: Math.round(left + width * at), y, clickCount: 1 });
    await delay(25);
  }
  log("seek", ...commands);
  assert.equal(commands.length, 1);
  assert.ok(Math.abs(commands.pop() - .75 * song.duration) < 1);
  await run('for(const id of ["prev","play","next"]) document.getElementById(id).click()');
  await check("pause", 374, 165);
  assert.deepEqual(commands, ["prev","toggle","next"]);
  await run('document.querySelector(".ctl .pulseMore").click()');
  await check("details", 640, 154);
  await run('document.getElementById("pulseBack").click()');
  send("media", { ...song, source: "Chrome", title: "Uma faixa com um título bem longo para testar o limite da ilha", art: null });
  await check("browser", 374, 165);
  send("permission", { id: "test", agent: "codex", tool: "Read", detail: "README.md" });
  await check("permission", 640, 154);
  assert.ok(await run('document.getElementById("permDeny").getBoundingClientRect().width > 0'));
  send("permissionGone", "test");
  await run('document.querySelector(".pill").click()');
  send("media", { active: false });
  await check("countdown", 316, 94);
  await run('document.getElementById("pulseStop").click()');
  await run('document.getElementById("notch").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  await run('document.getElementById("notch").dispatchEvent(new MouseEvent("mouseleave"))');
  await check("timer", 188, 37);
  assert.equal(commands.at(-1), 0);
  send("timer",0);
  send("volumeHud",{kind:"volume",level:.62});
  await check("hud",240,45);
  await delay(2150);
  send("notification", { app: "Mensagens", title: "Equipe", body: "A reunião começa em cinco minutos.", ms: 500 });
  await delay(40);
  await check("notification",400);
  await delay(1100);
  theme("island");
  send("toggle");
  await check("classic",640,150);
  theme("pulse","bouncy");
  send("media", song);
  send("levels", Array.from({length:24}, (_,i)=> [90,225,165,250,190,155,100][Math.floor(i*7/24)]));
  await delay(550);
  await check("live",374,165);
  send("toggle");
  await delay(520);
  await check("hidden",0);
  send("toggle");
  await delay(510);
  await check("reopened",188,37);
  // Exercise the edge-attached bar on a second CSS viewport. No desktop access.
  win.setContentSize(1280, 370);
  await delay(150);
  const closePopup = () => run('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  const click = selector => run("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const pc = { device: "desktop", battery: false, cpu: 14, network: "wired", screens: 2, style: "dark" };
  send("desktop", pc);
  send("system", { app: "studio64", mic: [], cam: [], screen: [], capture: [] });
  send("media", { active: false });
  theme("mac");
  await run(`document.body.style.background = "radial-gradient(ellipse at 15% 110%, #f68c59, transparent 52%), radial-gradient(ellipse at 85% 125%, #537ace, transparent 64%), linear-gradient(116deg, #eabb9b, #d69cba 54%, #afadea)"`);
  await check("desktop", 178, 32);
  assert.equal(await run('document.getElementById("foregroundApp").textContent'), "Android Studio");
  assert.equal(await run('document.getElementById("barBattery").hidden'), true);
  assert.equal(await run('document.getElementById("desktopBar").offsetHeight'), 32);
  assert.equal(await run('document.getElementById("notch").getBoundingClientRect().top'), 0);
  await click(".toolsMenu");
  await run('Array.from(document.querySelectorAll("#barPopup button")).find(b => b.textContent.includes("Desenvolvimento")).click()');
  await delay(100);
  assert.ok(await run('!!document.querySelector("#barPopup.devFly #devTools")'));
  await closePopup();
  devCalls.length = 0;
  await click("#brandMenu");
  await check("menu",178,32);
  assert.ok(lastBox.menu?.width > 200);
  assert.ok(await run('document.getElementById("barPopup").scrollHeight <= document.getElementById("barPopup").clientHeight'));
  assert.equal(await run('document.getElementById("barPopup").lastChild.textContent'),"Encerrar");
  await closePopup();
  assert.equal(await run('document.getElementById("barPopup").hidden'), true);
  await click("#barCalendar");
  await check("calendar",178,32);
  await click(".calendarHead button:last-child");
  assert.ok(await run('document.querySelectorAll(".days span").length >= 35'));
  await closePopup();
  await click(".pill");
  await check("home",328,132);
  assert.equal(await run('getComputedStyle(document.getElementById("devBtn")).display'), "none");
  await click("#desktopShortcuts [data-go=notesPanel]");
  await check("notes",640,258);
  await run('document.getElementById("notch").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  send("media", song);
  await check("barMedia",222,32);
  send("timer",Date.now()+600000);
  await check("barSplit",260,32);
  await click(".pill");
  await check("barPlayer",374,165);
  const barShot = await capture({ x: 0, y: 0, width: 1280, height: 228 });
  fs.writeFileSync(path.join(out, "desktop-bar.jpg"), barShot.toJPEG(96));
  await run('document.getElementById("notch").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  send("desktop", { ...pc, device: "notebook", battery: true, style: "light", network: "wifi" });
  await check("notebook",260,32);
  const notebookShot = await capture({ x: 0, y: 0, width: 1280, height: 100 });
  fs.writeFileSync(path.join(out, "notebook-bar.jpg"), notebookShot.toJPEG(96));
  assert.equal(await run('document.documentElement.dataset.device'), "notebook");
  await click("#barHardware");
  await check("hardware",260,32);
  await closePopup();
  send("desktop", pc);
  send("timer", 0);
  assert.equal(await run('document.getElementById("barBattery").hidden'), true);
  win.setContentSize(760,568);
  await delay(160);
  await check("compact",222,32);
  assert.ok(await run('document.querySelector(".barRight").getBoundingClientRect().left >= document.getElementById("notch").getBoundingClientRect().right'));
  const visible = selector => run("!!document.querySelector(" + JSON.stringify(selector) + ")?.getClientRects().length");
  async function checkCenter(name) {
    await delay(160);
    await check(name,222,32);
    const menu = lastBox.menu;
    const viewport = await run("innerWidth");
    assert.ok(menu?.width === 348 && menu.x + menu.width === viewport - 10 && menu.y === 39, JSON.stringify(menu));
    assert.ok(await run('document.querySelector("#barPopup").scrollHeight <= document.querySelector("#barPopup").clientHeight'));
    const shot = await capture({ x:0, y:0, width:viewport, height:Math.min(568, Math.ceil(menu.y + menu.height + 18)) });
    fs.writeFileSync(path.join(out, name + ".jpg"), shot.toJPEG(96));
  }
  // AI usage and session fixtures contain no personal history or real plan data.
  const checkAi = async name => {
    await delay(220);
    const { x, y, width, height } = lastBox.menu;
    log(name, x, y, width, height);
    const shot = await capture({ x:0, y:0, width:await run("innerWidth"), height:Math.min(await run("innerHeight"), Math.ceil(y + height + 18)) });
    fs.writeFileSync(path.join(out, name + ".jpg"), shot.toJPEG(96));
    assert.ok(width === 448 && x >= 0 && x + width <= await run("innerWidth") && y + height <= await run("innerHeight"));
    assert.ok(await run('document.getElementById("aiView").scrollWidth <= document.getElementById("aiView").clientWidth'));
  };
  const aiText = () => run('document.getElementById("aiBody").innerText');
  assert.ok(await visible("#barAi"));
  assert.equal(await run('getComputedStyle(document.getElementById("aiBtn")).display'), "none");
  win.setContentSize(760,850);
  await delay(150);
  await click("#barAi");
  await checkAi("ai-overview");
  assert.match(await aiText(), /96% livre/);
  assert.match(await aiText(), /6d 21h/);
  await click("#aiUsage");
  await checkAi("ai-usage");
  assert.equal(await run('document.querySelectorAll(".aiDay").length'), 7);
  await click(".aiDay");
  assert.match(await aiText(), /Ver 7 dias/);
  await click("#aiProjects");
  await checkAi("ai-projects");
  assert.equal(await run('document.querySelectorAll(".aiRank").length'),4);
  assert.match(await aiText(),/Estúdio Android/);
  await click(".aiRank");
  await checkAi("ai-project-models");
  assert.match(await aiText(), /Estúdio Android/);
  assert.match(await aiText(), /Tempo mediano/);
  await click(".aiFilter");
  await click(".aiMode button:last-child");
  await checkAi("ai-model-usage");
  assert.match(await aiText(), /Revisão automática/);
  await click(".aiMode button:first-child");
  await checkAi("ai-models");
  await click("#aiSessions");
  assert.match(await aiText(), /Nenhuma sessão/);
  send("claude", [
    { key:"sample1", project:"Abreus Desktop Bar", agent:"codex", time:Date.now()-300000, status:"working",
      actions:[{ time:Date.now()-300000, action:"Atualizando os testes de interface" }] },
    { key:"sample2", project:"Android", agent:"claude", status:"waiting", time:Date.now()-90000,
      actions:[{ time:Date.now()-90000, action:"Revisão do módulo de pagamentos" }],
      context:{ pct:38,tokens:76000,limit:200000,model:"claude-sonnet" } },
  ]);
  await checkAi("ai-sessions");
  assert.ok(await visible("#barAi.aiWaiting"));
  assert.match(await aiText(), /Contexto estimado/);
  send("claude", []);
  send("desktop", { ...pc,style:"light" });
  await click("#aiOverview");
  await checkAi("ai-light");
  aiFixture = "partial";
  await click("#aiRefresh");
  await checkAi("ai-partial");
  assert.match(await aiText(), /Contagem local/);
  assert.match(await aiText(), /Período encerrado/);
  assert.doesNotMatch(await aiText(), /0% usado/);
  aiFixture = "empty";
  await click("#aiRefresh");
  await checkAi("ai-empty");
  assert.match(await aiText(), /Nenhum uso/);
  aiFixture = "codex";
  send("aiChanged", false);
  await checkAi("ai-codex");
  assert.match(await aiText(), /Previsão semanal/);
  assert.match(await aiText(), /Estimativa inicial/);
  assert.doesNotMatch(await aiText(), /Previsão de 5 horas/);
  aiFixture = "noForecast";
  await click("#aiRefresh");
  await delay(120);
  assert.doesNotMatch(await aiText(), /Previsão semanal/);
  aiFixture = "codex";
  assert.ok(await visible("#aiSettings"));
  assert.doesNotMatch(await aiText(), /Claude|Histórico parcial/);
  assert.match(await aiText(), /35,4 mil tokens hoje/);
  await click("#aiUsage");
  await checkAi("ai-codex-usage");
  assert.equal(await run('document.querySelectorAll(".aiDay .ai-codex").length'), 7);
  assert.doesNotMatch(await run('document.getElementById("aiBody").outerHTML'), /claude|NaN|Histórico parcial/i);
  await click(".aiDay");
  assert.match(await aiText(), /17 mil tokens/);
  await click("#aiProjects");
  await checkAi("ai-projects-light");
  await click(".aiPicker button:first-child");
  assert.equal(await run('document.querySelectorAll(".aiRank").length'),1);
  await click(".aiPicker button:last-child");
  assert.equal(await run('document.querySelectorAll(".aiRank").length'),4);
  await click("#aiSessions");
  assert.doesNotMatch(await aiText(), /Claude/);
  await click("#aiOverview");
  aiFixture = "active";
  send("aiChanged", true);
  await delay(130);
  assert.match(await aiText(), /Claude Code/);
  await click("#aiClose");
  assert.ok(!await visible("#barPopup"));
  assert.ok(await run('!!document.querySelector("#aiPanel #aiView")'));
  assert.ok(!await visible("#barAi.aiWaiting"));
  win.setContentSize(760,568);
  await delay(150);
  send("desktop", pc);
  await delay(120);
  send("codexAlert", { kind:"critical", key:"week", pct:95, resetsAt:Date.now()+7200000 });
  await delay(330);
  assert.ok(await visible(".toast .toastv"));
  assert.ok(await visible("#tTitle") && await visible("#tApp") && await visible("#tBody"));
  assert.ok(await run('document.getElementById("tBar").getBoundingClientRect().bottom <= document.getElementById("notch").getBoundingClientRect().bottom'));
  assert.match(await run('document.getElementById("tTitle").innerText'), /95%/);
  assert.equal(await run('document.getElementById("tFill").style.width'),"95%");
  const toastShot = await capture({x:0,y:0,width:await run("innerWidth"),height:135});
  fs.writeFileSync(path.join(out,"codex-alert.jpg"),toastShot.toJPEG(96));
  await click(".toastv");
  await delay(160);
  assert.ok(await visible("#barPopup.aiFly #aiOverview"));
  await click("#aiClose");
  await delay(550);
  send("codexAlert", { kind:"renew", key:"week", confirmed:false, pct:null });
  await delay(270);
  assert.match(await run('document.getElementById("tBody").innerText'),/Aguardando/);
  await click(".toastv");
  await click("#aiClose");
  await delay(520);
  // Test all four tabs with synthetic data, without reading the system clipboard or opening a file dialog.
  const checkDev = async name => {
    await delay(140);
    await check(name,222,32);
    const { x, y, width, height } = lastBox.menu;
    assert.ok(width === 426 && x >= 0 && x + width <= await run("innerWidth") && y + height <= 568);
    assert.ok(await run('document.getElementById("devTools").scrollWidth <= document.getElementById("devTools").clientWidth'));
    const shot = await capture({ x:0, y:0, width:await run("innerWidth"), height:Math.ceil(y + height + 18) });
    fs.writeFileSync(path.join(out, name + ".jpg"), shot.toJPEG(96));
  };
  assert.ok(await visible("#barDev"));
  assert.ok(!await visible("#devBtn"));
  await click("#barDev");
  await checkDev("dev-empty");
  assert.deepEqual(devCalls.map(c => c[0]), ["git"]);
  await click("#devContent .primary");
  await checkDev("dev-git");
  assert.ok(await visible("#devContent .branch"));
  await click("#devContent .branch");
  await delay(60);
  assert.deepEqual(devCalls.at(-1), ["copy", "feature/dev-menu"]);
  await click("#devTab-ports");
  await checkDev("dev-ports");
  await run('(() => { const s = document.querySelector("#devContent input"); s.value = "java"; s.dispatchEvent(new Event("input")); })()');
  assert.equal(await run('document.querySelectorAll(".portRow").length'), 1);
  await click(".portRow .danger");
  assert.ok(await visible(".portRow .confirm"));
  await click(".portRow .subtle");
  assert.ok(!await visible(".portRow .confirm"));
  await click("#devTab-snips");
  await checkDev("dev-snips");
  await click(".snippet");
  await delay(50);
  assert.deepEqual(devCalls.at(-1), ["copy", "adb devices"]);
  await click("#devTab-clip");
  assert.ok(!devCalls.some(c => c[0] === "decode"));
  await click("#devContent .primary");
  await delay(70);
  assert.ok(await visible(".decoded"));
  await click("#barDev");
  assert.ok(!await visible("#barPopup"));
  assert.ok(!await run('document.querySelector("#devContent").textContent.includes("demo")'));
  send("desktop", { ...pc, style:"light" });
  await click("#barDev");
  assert.equal(devCalls.filter(c => c[0] === "decode").length, 1);
  await click("#devTab-git");
  await checkDev("dev-light");
  await click("#devClose");
  await click("#barDev");
  await run('window.dispatchEvent(new Event("blur"))');
  assert.ok(!await visible("#barPopup"));
  assert.ok(await run('!!document.querySelector("#devPanel #devTools")'));
  send("desktop", pc);
  quick = { vol:.72, mute:false, wifi:null, bluetooth:null, bright:60 };
  await click("#barControl");
  await checkCenter("central-de-controle");
  for (const sel of ["[data-switch=wifi]", "[data-switch=bluetooth]", "#ccBright", "#ccPower", "#dashPanel"]) assert.ok(!await visible(sel), sel);
  for (const sel of ["#ccVol", ".ccSong", "[data-link=network]"]) assert.ok(await visible(sel), sel);
  assert.deepEqual(changes, []);
  await click("[data-play=next]");
  await delay(50);
  assert.equal(commands.at(-1), "next");
  await click("#ccMix");
  await delay(80);
  assert.ok(await visible("#ccMixerSlot #qMixer li"));
  await click("#ccMix");
  await click("[data-switch=mute]");
  await delay(80);
  assert.deepEqual(changes.at(-1), ["mute", true]);
  await run('(() => { const s = document.querySelector("#ccVol"); s.value = "41"; s.dispatchEvent(new Event("input")); s.dispatchEvent(new Event("change")); })()');
  await delay(80);
  assert.deepEqual(changes.at(-1), ["vol", .41]);
  await click("#barControl");
  assert.ok(!await visible("#barPopup"));
  assert.ok(await run('!!document.querySelector("#dashPanel #qMixer")'));
  send("desktop", { ...pc, device:"notebook", battery:true, network:"wifi", style:"light" });
  quick = { vol:.62, mute:false, wifi:true, bluetooth:false, bright:77 };
  await click("#barControl");
  await checkCenter("central-notebook");
  for (const sel of ["[data-switch=wifi]", "[data-switch=bluetooth]", "#ccBright", "#ccPower"]) assert.ok(await visible(sel), sel);
  await click("[data-switch=bluetooth]");
  await delay(80);
  assert.deepEqual(changes.at(-1), ["bluetooth", true]);
  await click("[data-switch=focus]");
  await delay(60);
  assert.equal(await run('document.querySelector("[data-switch=focus]").getAttribute("aria-pressed")'), "true");
  await click("[data-switch=style]");
  await delay(50);
  assert.equal(commands.at(-1), "appearance");
  await click("[data-system=wifi]");
  await delay(50);
  assert.equal(commands.at(-1), "wifi");
  assert.ok(!await visible("#barPopup"));
  send("desktop", pc);
  send("media", { active:false });
  await delay(110);
  await click(".pill");
  await click("#desktopShortcuts [data-go=dashPanel]");
  await delay(190);
  assert.ok(await visible("#ccVol"));
  assert.ok(!await visible(".ccSong"));
  assert.ok(!await visible("#ccPower"));
  assert.ok(!await visible("#ccBright"));
  await closePopup();
  send("media", song);
  await delay(110);
  await click(".pill");
  send("toggle");
  await check("barHidden",0);
  assert.equal(lastBox.bar, false);
  send("toggle");
  await check("barShown",222,32);
  assert.equal(lastBox.bar, true);
  assert.deepEqual(errors, []);
  log("PASS");
  app.exit(0);
}).catch(e => { log(e.stack); app.exit(1); });
