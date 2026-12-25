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
ipcMain.handle("obsRec", () => null);
ipcMain.handle("mixerGet", () => []);
ipcMain.handle("quickGet", () => null);
ipcMain.handle("focusStats", () => "");
ipcMain.on("control", (_, v) => commands.push(v));
ipcMain.on("timerStart", (_, v) => commands.push(v));
ipcMain.on("seek", (_, v) => commands.push(v));
log("Electron", process.versions.electron);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 688, height: 284, title: "Islet Pulse · Testes", autoHideMenuBar: true, show: false, useContentSize: true,
    webPreferences: { preload: path.join(root, "src", "preload.js"), backgroundThrottling: false } });
  const wc = win.webContents;
  win.showInactive();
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
    const image = await wc.capturePage();
    fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
    if (box[0] !== width) errors.push(name + " width " + box[0]);
    if (height && box[1] !== height) errors.push(name + " height " + box[1]);
    assert.ok(box[1] + box[2] <= 284);

  }
  await win.loadFile(path.join(root, "renderer", "index.html"));
  await run("document.body.style.background = '#cbd5e2'");
  theme("pulse");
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
  await check("tools", 640, 258);
  await run('document.getElementById("pulseClosePanel").click()');
  await check("player", 374, 165);
  // Keep a documentation shot of the live renderer with only synthetic metadata.
  await run(`document.body.style.background = "radial-gradient(ellipse at 10% 104%, #ffbe64, transparent 49%), radial-gradient(ellipse at 90% 0%, #f9cbe1, transparent 48%), linear-gradient(124deg, #f37552, #ab87c4 66%, #6384bd)"`);
  await run('document.getElementById("notch").style.top = "50px"');
  await delay(80);
  const preview = await wc.capturePage({ x: 0, y: 0, width: 688, height: 265 });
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
  assert.deepEqual(errors, []);
  log("PASS");
  app.exit(0);
}).catch(e => { log(e.stack); app.exit(1); });
