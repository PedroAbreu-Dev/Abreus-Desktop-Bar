const test = require("node:test");
const assert = require("node:assert");
const cp = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

// reg.exe stand-in: `importFails` makes `reg import` throw, `registry` is what `reg query` sees
let importFails = false, registry = {}, imports = 0, onImport = null;
const KEY = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\";
const realExec = cp.execFileSync;
cp.execFileSync = (cmd, args) => {
  if (args[0] === "import") { imports++; onImport?.(); if (importFails) throw new Error("access denied"); return ""; }
  return Object.entries(registry).map(([id, v]) => `${KEY}${id}\r\n    ShowBanner    REG_DWORD    0x${v.toString(16)}\r\n`).join("\r\n");
};
const notifications = require("../src/notifications");
const { restoreBanners, hideBanners, saveJournal, bannerSettingsChanged } = notifications;
cp.execFileSync = realExec;

test("a failed restore keeps the saved values for a retry", () => {
  importFails = true; registry = { AppOne: 0 };
  const saved = { AppOne: 1 };
  assert.strictEqual(restoreBanners(saved), 1);
  assert.deepStrictEqual(saved, { AppOne: 1 });
});
test("an import that doesn't land keeps the saved value", () => {
  importFails = false; registry = { AppOne: 0 };
  const saved = { AppOne: 1 };
  assert.strictEqual(restoreBanners(saved), 1);
  assert.deepStrictEqual(saved, { AppOne: 1 });
});
test("restored values are dropped once the registry shows them", () => {
  importFails = false; registry = { AppOne: 1 };
  const saved = { AppOne: 1, AppTwo: null };
  assert.strictEqual(restoreBanners(saved), 0);
  assert.deepStrictEqual(saved, {});
});

test("the journal is on disk before the registry changes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-banners-"));
  const file = path.join(dir, "banners.json");
  try {
    importFails = false; registry = { ExampleApp: 1 };
    let atImport = null;
    onImport = () => { atImport = JSON.parse(fs.readFileSync(file, "utf8")); };
    const saved = {};
    hideBanners(saved, ["ExampleApp", "NotSetYet"], v => saveJournal(file, v));
    assert.deepStrictEqual(atImport, { ExampleApp: 1, NotSetYet: null });
    assert.deepStrictEqual(saved, { ExampleApp: 1, NotSetYet: null });
  } finally { onImport = null; fs.rmSync(dir, { recursive: true, force: true }); }
});
test("no journal, no suppression", () => {
  importFails = false; registry = { ExampleApp: 1 }; imports = 0;
  const saved = {};
  const missed = hideBanners(saved, ["ExampleApp"], () => { throw new Error("disk full"); });
  assert.strictEqual(imports, 0);
  assert.strictEqual(missed, 1);
  assert.deepStrictEqual(saved, {});
});
test("an app already in the journal is not saved again", () => {
  importFails = false; registry = { ExampleApp: 1 }; imports = 0;
  let writes = 0;
  hideBanners({ ExampleApp: 1 }, ["ExampleApp"], () => { writes++; });
  assert.strictEqual(writes, 0);
  assert.strictEqual(imports, 1);
});
test("a process killed right after the import leaves a journal the next run can restore", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-banners-"));
  const file = path.join(dir, "banners.json");
  const script = path.join(dir, "crash.js");
  fs.writeFileSync(script, `
    const cp = require("child_process");
    cp.execFileSync = (cmd, args) => {
      if (args[0] === "import") process.exit(7); // dies with the registry already changed
      return "";
    };
    const n = require(${JSON.stringify(path.resolve(__dirname, "../src/notifications.js"))});
    n.hideBanners({}, ["ExampleApp"], v => n.saveJournal(${JSON.stringify(file)}, v));
  `);
  try {
    const run = cp.spawnSync(process.execPath, [script]);
    assert.strictEqual(run.status, 7);
    const journal = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepStrictEqual(journal, { ExampleApp: null });
    // next start: the journal still knows how to undo it
    importFails = false; registry = {};
    assert.strictEqual(restoreBanners(journal), 0);
    assert.deepStrictEqual(journal, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("only the banner settings decide whether the registry is touched", () => {
  const before = { notifications: true, hideWindowsBanners: true, theme: "dark" };
  assert.strictEqual(bannerSettingsChanged(before, { ...before, theme: "light" }), false);
  assert.strictEqual(bannerSettingsChanged(before, { ...before, hideWindowsBanners: false }), true);
  assert.strictEqual(bannerSettingsChanged(before, { ...before, notifications: false }), true);
  assert.strictEqual(notifications.bannerSyncNeeded(before, { ...before, theme: "light" }, false), false);
  assert.strictEqual(notifications.bannerSyncNeeded(before, { ...before, theme: "light" }, true), true);
});

// runs the real config-watcher callback from src/main.js against stubs: the sync must happen
// only when a banner setting moved or a failed restore is still owed
test("the config watcher syncs banners only when needed", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
  const start = source.indexOf("fs.watchFile(configPath()");
  const end = source.indexOf('screen.on("display-added"', start);
  assert.ok(start > 0 && end > start, "watcher block not found");
  let callback = null, next = {}, syncs = 0;
  const noop = () => {};
  const context = {
    fs: { watchFile: (_p, _o, cb) => { callback = cb; } },
    configPath: () => "config.json",
    config: { notifications: true, hideWindowsBanners: true },
    loadConfig: () => Object.assign(context.config, next),
    buildMenu: noop, placeWindow: noop, applyVisibility: noop, sendDnd: noop, sendTheme: noop,
    applyServices: noop, updateLyrics: noop, applySearchHotkey: noop,
    appliedBannerSettings: { notifications: true, hideWindowsBanners: true },
    applyBanners: () => { syncs++; context.appliedBannerSettings = { ...context.config }; },
    notifications,
    bannersRetryPending: false,
  };
  vm.runInNewContext(source.slice(start, end), context);
  assert.strictEqual(typeof callback, "function");
  // a save that changes nothing banner-related
  next = { theme: "light" }; callback();
  assert.strictEqual(syncs, 0);
  // a banner setting changed
  next = { hideWindowsBanners: false }; callback();
  assert.strictEqual(syncs, 1);
  // a failed restore is owed: the next save retries it even though no banner setting moved
  next = {}; context.bannersRetryPending = true; callback();
  assert.strictEqual(syncs, 2);
  context.bannersRetryPending = false;
  // Settings IPC replaces config before the file watcher sees the save.
  context.config = { ...context.config, hideWindowsBanners: true };
  callback();
  assert.strictEqual(syncs, 3, "settings saved through IPC must sync banners");
  callback();
  assert.strictEqual(syncs, 3, "an already applied setting must not sync again");
});

test("a successful single-app hide keeps a failed full-pass retry pending", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
  const start = source.indexOf("function applyBanners(newIds)");
  const end = source.indexOf("// ---- move to the next screen", start);
  const context = {
    config: { notifications: true, hideWindowsBanners: true },
    bannersSaved: { RefusedApp: 1 }, bannersMissed: 1, bannersRetryPending: true,
    locked: false, welcomePending: false, saveBannersJournal() {}, buildMenu() {},
    notifications: { hideBanners: (_saved, ids) => ids ? 0 : 1 },
  };
  vm.runInNewContext(source.slice(start, end), context);
  context.applyBanners(["NewApp"]);
  assert.strictEqual(context.bannersRetryPending, true);
  context.notifications.hideBanners = () => 0;
  context.applyBanners();
  assert.strictEqual(context.bannersRetryPending, false);
});
test("saveJournal replaces the file whole and leaves no temp file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-banners-"));
  const file = path.join(dir, "banners.json");
  try {
    saveJournal(file, { A: 1 });
    saveJournal(file, { B: null });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, "utf8")), { B: null });
    assert.deepStrictEqual(fs.readdirSync(dir), ["banners.json"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
