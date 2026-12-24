// "Lid awake" quick tile: a manual switch that keeps the PC running with the lid closed
// while it is plugged in, so agents keep working. It sets the plugged-in lid action to
// "Do nothing" and puts the saved value back when switched off, on quit, and on the next
// start after a crash. The value goes back to the power plan it came from, even when another
// plan is active by then (#327). The battery lid action is never touched.
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const CURRENT = "SCHEME_CURRENT";
const args = plan => [plan, "SUB_BUTTONS", "LIDACTION"];
const GUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

// "Current AC Power Setting Index: 0x00000001" (the label is localised, so read the hex values: AC comes first)
function parseAc(out) {
  const m = String(out || "").match(/0x[0-9a-f]{8}/gi);
  if (!m || m.length < 2) return null;
  const v = parseInt(m[0], 16);
  return v >= 0 && v <= 3 ? v : null;
}

function create(userData, run = defaultRun) {
  const file = path.join(userData, "lid-awake.json");
  // { ac, plan }; a file from an older version has no plan, so the current one is used
  const saved = () => {
    try {
      const { ac, plan } = JSON.parse(fs.readFileSync(file, "utf8"));
      return Number.isInteger(ac) && ac >= 0 && ac <= 3 ? { ac, plan: String(plan).match(GUID)?.[0] || CURRENT } : null;
    } catch { return null; }
  };
  // the active plan's lid action; powercfg names the plan's GUID first
  const read = async () => { const out = String(await run(["/qh", ...args(CURRENT)]) || ""); return { ac: parseAc(out), plan: out.match(GUID)?.[0] || CURRENT }; };
  const readAc = async () => (await read()).ac;
  // /setactive on the current plan makes Windows apply the change; it never switches plans
  const setAc = async (v, plan) => { await run(["/setacvalueindex", ...args(plan), String(v)]); await run(["/setactive", CURRENT]); };

  return {
    // on when we hold a saved value and the lid action is still "Do nothing"
    async isOn() { return saved() !== null && (await readAc()) === 0; },
    async turnOn() {
      const now = await read();
      let old = saved();
      // switched on under another plan: give that one its value back first
      if (old && old.plan !== CURRENT && now.plan !== CURRENT && old.plan !== now.plan) { await setAc(old.ac, old.plan); old = null; }
      if (!old) {
        if (now.ac === null) return false;
        fs.writeFileSync(file, JSON.stringify(now));
      }
      await setAc(0, now.plan);
      return (await readAc()) === 0;
    },
    async turnOff() {
      const v = saved();
      if (v === null) return false;
      await setAc(v.ac, v.plan);
      try { fs.unlinkSync(file); } catch {}
      return false;
    },
    turnOffSync() { // for quit, where async work may not finish
      const v = saved();
      if (v === null) return;
      try {
        require("child_process").execFileSync("powercfg", ["/setacvalueindex", ...args(v.plan), String(v.ac)], { windowsHide: true, timeout: 5000 });
        require("child_process").execFileSync("powercfg", ["/setactive", CURRENT], { windowsHide: true, timeout: 5000 });
        fs.unlinkSync(file);
      } catch (e) { console.warn("lid-awake", e.message); }
    },
  };
}

function defaultRun(args) {
  return new Promise(resolve => execFile("powercfg", args, { windowsHide: true, timeout: 10000 }, (err, out) => {
    if (err) console.warn("powercfg", err.message);
    resolve(out || "");
  }));
}

module.exports = { create, parseAc };
