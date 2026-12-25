const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const dev = require("../src/dev-tools");
const gh = require("../src/github-notify");

test("git: branch, ahead/behind and changed files", () => {
  const out = [
    "# branch.oid abc",
    "# branch.head main",
    "# branch.upstream origin/main",
    "# branch.ab +2 -1",
    "1 .M N... 100644 100644 100644 aaa bbb src/main.js",
    "1 A. N... 000000 100644 100644 000 ccc src/new file.js",
    "2 R. N... 100644 100644 100644 ddd eee R100 src/b.js\tsrc/a.js",
    "? notes.txt",
  ].join("\n");
  const g = dev.parseGit(out);
  assert.equal(g.branch, "main");
  assert.equal(g.ahead, 2);
  assert.equal(g.behind, 1);
  assert.deepEqual(g.files, [
    { code: "M", file: "src/main.js" },
    { code: "A", file: "src/new file.js" },
    { code: "R", file: "src/b.js" },
    { code: "?", file: "notes.txt" },
  ]);
  assert.deepEqual(dev.parseGit(""), { branch: "", ahead: 0, behind: 0, files: [] });
});

test("git: NUL-delimited status keeps non-ASCII and spaced filenames", () => {
  const out = ["# branch.head main", "? café.txt", "? file with space.txt", "2 R. N... 100644 100644 100644 ddd eee R100 new name.txt\0old name.txt"].join("\0") + "\0";
  assert.deepEqual(dev.parseGit(out).files, [
    { code: "?", file: "café.txt" },
    { code: "?", file: "file with space.txt" },
    { code: "R", file: "new name.txt" },
  ]);
});

test("ports: dev listeners only, one per port, with process names", () => {
  const net = [
    "  Proto  Local Address          Foreign Address        State           PID",
    "  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1100",
    "  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       4242",
    "  TCP    0.0.0.0:3001           0.0.0.0:0              ABHÖREN         4243",
    "  TCP    [::]:3000              [::]:0                 LISTENING       4242",
    "  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       5151",
    "  TCP    127.0.0.1:5173         127.0.0.1:50000        ESTABLISHED     5151",
    "  TCP    0.0.0.0:8080           0.0.0.0:0              LISTENING       4",
  ].join("\r\n");
  assert.deepEqual(dev.parseNetstat(net), [{ port: 3000, pid: 4242 }, { port: 3001, pid: 4243 }, { port: 5173, pid: 5151 }]);
  const names = dev.parseTasklist('"node.exe","4242","Console","1","50,000 K"\r\n"vite.exe","5151","Console","1","1 K"');
  assert.equal(names.get(4242), "node.exe");
  assert.equal(names.get(5151), "vite.exe");
});

test("decode: JWT, JSON, timestamps, base64, URL encoding", () => {
  const b = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt = dev.decode(`${b({ alg: "HS256" })}.${b({ sub: "42", exp: 1 })}.sig`);
  assert.equal(jwt.kind, "jwt");
  assert.match(jwt.text, /"sub": "42"/);
  assert.match(jwt.text, /expired/);
  assert.equal(dev.decode('{"a":1}').text, '{\n  "a": 1\n}');
  assert.equal(dev.decode("1700000000").kind, "time");
  assert.match(dev.decode("1700000000000").text, /^2023-11-14T22:13:20/);
  assert.equal(dev.decode("0123456789"), null);
  assert.equal(dev.decode("2023-11-14T22:13:20Z").text.split("\n")[0], "1700000000");
  assert.equal(dev.decode("aGVsbG8gd29ybGQ=").text, "hello world");
  assert.equal(dev.decode("a%20b%2Fc").text, "a b/c");
  assert.equal(dev.decode("just words"), null);
  assert.equal(dev.decode("abcdefgh"), null); // a plain word isn't base64
  assert.equal(dev.decode(""), null);
});

test("decode: JSON keeps every number's exact text", () => {
  const out = dev.decode('{"id":9007199254740993,"big":1e400}').text;
  assert.match(out, /"id": 9007199254740993/);
  assert.match(out, /"big": 1e400/);
});

test("snippets: defaults, save, and junk filtered", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-snip-"));
  assert.deepEqual(dev.loadSnippets(dir), dev.DEFAULT_SNIPPETS);
  const saved = dev.saveSnippets(dir, [{ name: "", text: "ls -la" }, { text: "  " }, null, { name: "x", text: 5 }]);
  assert.deepEqual(saved, [{ name: "ls -la", text: "ls -la" }]);
  assert.deepEqual(dev.loadSnippets(dir), saved);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("github: only new notifications, with page links", () => {
  const seen = new Map();
  const list = [{ id: "1", reason: "review_requested", repository: { full_name: "o/r" }, subject: { title: "Fix it", url: "https://api.github.com/repos/o/r/pulls/7" } }];
  assert.deepEqual(gh.fresh(list, seen), [{ id: "1", repo: "o/r", title: "Fix it", reason: "Review requested", url: "https://github.com/o/r/pull/7" }]);
  assert.deepEqual(gh.fresh(list, seen), []);
  assert.deepEqual(gh.fresh(null, seen), []);
});

test("github: the first poll is silent, later ones announce", () => {
  const replies = ['[{"id":"1","subject":{}}]', '[{"id":"1","subject":{}},{"id":"2","subject":{"title":"New"}}]'];
  const got = [];
  let calls = 0;
  const realSetTimeout = global.setTimeout;
  global.setTimeout = fn => { if (calls < 2) fn(); return 0; };
  try {
    gh.start(list => got.push(...list.map(n => n.id)), cb => cb(null, replies[calls++] || "[]"));
  } finally { global.setTimeout = realSetTimeout; }
  assert.deepEqual(got, ["2"]);
});

test("every tool in the search palette opens a panel that exists", () => {
  const { TOOLS } = require("../src/search");
  const html = fs.readFileSync(path.join(__dirname, "..", "renderer", "index.html"), "utf8");
  for (const t of TOOLS) assert.match(html, new RegExp(`class="panel" id="${t.panel}"`), t.panel);
  const docked = [...html.matchAll(/data-panel="(\w+)"/g)].map(m => m[1]);
  for (const p of new Set(docked)) assert.ok(TOOLS.some(t => t.panel === p), `${p} is in the dock but not in search`);
});

test("snippets: a failed save throws and leaves the stored list as it was (#256)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "islet-snip-"));
  try {
    const kept = dev.saveSnippets(dir, [{ name: "keep", text: "echo kept" }]);
    // a folder where the temp file goes makes every write fail, the same way a full or read-only disk does
    fs.mkdirSync(path.join(dir, "snippets.json.tmp"));
    assert.throws(() => dev.saveSnippets(dir, [{ name: "must persist", text: "echo value" }]));
    assert.deepEqual(dev.loadSnippets(dir), kept, "the old snippets survive");
    fs.rmSync(path.join(dir, "snippets.json.tmp"), { recursive: true });
    // retrying once the problem is gone stores the intended list
    assert.deepEqual(dev.saveSnippets(dir, [{ name: "must persist", text: "echo value" }]), [{ name: "must persist", text: "echo value" }]);
    assert.deepEqual(dev.loadSnippets(dir), [{ name: "must persist", text: "echo value" }]);
    assert.ok(!fs.existsSync(path.join(dir, "snippets.json.tmp")), "no temp file left behind");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Clean install snippet runs in Windows PowerShell 5.1 (#345)", () => {
  const clean = dev.DEFAULT_SNIPPETS.find(s => s.name.startsWith("Clean install"));
  assert.ok(clean, "the Clean install default exists");
  assert.ok(!clean.text.includes("&&"), `Clean install must not use && (PowerShell 5.1 parse error): ${clean.text}`);
  assert.ok(!/\brm -rf\b/.test(clean.text), `Clean install must not use rm -rf: ${clean.text}`);
  assert.match(clean.text, /Remove-Item -Recurse -Force node_modules; npm ci/);
  const cmd = dev.DEFAULT_SNIPPETS.find(s => s.name === "Clean install (cmd.exe)");
  assert.ok(cmd, "a cmd.exe Clean install default exists");
  assert.ok(!cmd.text.includes("&&") && !/\brm -rf\b/.test(cmd.text), `cmd.exe line must not use POSIX syntax: ${cmd.text}`);
  assert.match(cmd.text, /rmdir \/s \/q node_modules & npm ci/);
});

test("a snippets.json saved with the old POSIX Clean install is upgraded on load (#345)", () => {
  const dir = path.join(os.tmpdir(), "islet-snip-upgrade-" + process.pid);
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.writeFileSync(path.join(dir, "snippets.json"), JSON.stringify([
      { name: "Mine", text: "echo hi" },
      { name: "Clean install", text: "rm -rf node_modules && npm ci" },
    ]));
    const names = dev.loadSnippets(dir).map(s => s.name);
    assert.deepEqual(names, ["Mine", "Clean install (PowerShell)", "Clean install (cmd.exe)"]);
    assert.ok(!dev.loadSnippets(dir).some(s => s.text.includes("&&")), "no POSIX Clean install text is left");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("snippets: a save into a missing folder throws instead of pretending (#256)", () => {
  const dir = path.join(os.tmpdir(), "islet-snip-missing-" + process.pid, "nope");
  assert.throws(() => dev.saveSnippets(dir, [{ name: "x", text: "y" }]));
});

test("github: newer activity on a known thread alerts once (#194)", () => {
  const seen = new Map();
  const n = (at, reason) => [{ id: "t1", updated_at: at, reason, repository: { full_name: "o/r" }, subject: { title: "X" } }];
  assert.equal(gh.fresh(n("2026-11-10T10:00:00Z", "mention"), seen).length, 1);
  assert.equal(gh.fresh(n("2026-11-10T10:00:00Z", "mention"), seen).length, 0);
  assert.equal(gh.fresh(n("2026-11-11T10:00:00Z", "review_requested"), seen).length, 1);
  assert.equal(gh.fresh(n("2026-11-09T10:00:00Z", "mention"), seen).length, 0);
  assert.equal(seen.get("t1"), Date.parse("2026-11-11T10:00:00Z"));
});

test("Stop requires confirmation and Cancel disarms it (#344)", async () => {
  const vm = require("node:vm"), calls = [];
  const source = fs.readFileSync(path.join(__dirname, "../renderer/dev-panel.js"), "utf8");
  const el = (tag, props = {}, ...children) => ({
    ...props, children, setAttribute() {}, append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; },
  });
  const nodes = { devContent: el(), devTabs: el("div", {}, el("button", { dataset:{tab:"ports"} })),
    devRefresh: el(), devClose: el(), devMessage: el() };
  const bridge = { devPorts: async () => [{ port:3000, pid:77, name:"node.exe" }],
    devKill: async (...args) => { calls.push(args); return true; } };
  vm.runInNewContext(source + "\ncreateDevPanel().open()", {
    $: id => nodes[id], el, window:{bridge}, clearTimeout, setTimeout, localStorage:{getItem:() => "ports", setItem() {}},
  });
  await new Promise(resolve => setImmediate(resolve));
  const row = nodes.devContent.children[1].children[0];
  row.children[3].onclick();
  assert.deepStrictEqual(calls, []);
  assert.match(row.children[0].textContent, /node.exe.*77.*subprocessos/);
  row.children[1].onclick();
  assert.equal(row.children[3].textContent, "Parar");
  row.children[3].onclick();
  assert.deepStrictEqual(calls, []);
  await row.children[2].onclick();
  assert.deepStrictEqual(calls, [[77, 3000]]);
});

 test("git: conflict records and tabs in NUL paths remain intact", () => {
  assert.deepEqual(dev.parseGit("u UU N... 100644 100644 100644 100644 aaa bbb ccc conflict.txt\0").files, [{code:"U",file:"conflict.txt"}]);
  assert.deepEqual(dev.parseGit("1 .M N... 100644 100644 100644 aaa bbb tab\tname.txt\0").files, [{code:"M",file:"tab\tname.txt"}]);
 });

const { createDevProject } = require("../src/dev-project");
function projectFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "abreus-dev-"));
  t.after(() => fs.rmSync(dir, { recursive:true, force:true }));
  const repo = path.join(dir, "App de teste");
  const calls = [];
  const run = async (exe, args) => {
    assert.equal(exe, "git");
    calls.push(args);
    const cwd = args[args.indexOf("-C") + 1];
    if (cwd.endsWith("invalid")) return null;
    if (args.includes("rev-parse")) return (cwd.startsWith(repo) ? repo : cwd) + "\n";
    return "# branch.head main\0# branch.upstream origin/main\0# branch.ab +1 -0\0? src/Olá.kt\0";
  };
  return { dir, repo, calls, make: chosen => createDevProject(dir, run, async () => chosen) };
}
test("Dev starts empty without a session and does not search the filesystem", async t => {
  const { make, calls } = projectFixture(t);
  assert.deepStrictEqual(await make().status(null), { manual:false, project:null });
  assert.equal(calls.length, 0);
});
test("Dev remembers the repository root, accepts spaced paths and makes no Git writes", async t => {
  const { repo, make, calls } = projectFixture(t);
  const chosen = await make(path.join(repo, "src")).status(null, "choose");
  assert.equal(chosen.project.repo, "App de teste");
  assert.equal(chosen.project.tracked, true);
  assert.equal(chosen.project.files[0].file, "src/Olá.kt");
  const reopened = await make().status(path.dirname(repo));
  assert.equal(reopened.project.cwd, repo);
  assert.ok(reopened.manual);
  assert.ok(calls.every(args => args.includes("--no-optional-locks") && args.includes("core.fsmonitor=false")));
});
test("Dev preserves the previous project on cancellation and invalid folders", async t => {
  const { repo, dir, make } = projectFixture(t);
  await make(repo).status(null, "choose");
  assert.equal((await make().status(null, "choose")).cancelled, true);
  assert.equal((await make(path.join(dir, "invalid")).status(null, "choose")).error, "invalid");
  assert.equal((await make().status(null)).project.cwd, repo);
});
test("Dev returns to the session project after switching to automatic mode", async t => {
  const { repo, dir, make } = projectFixture(t);
  await make(repo).status(null, "choose");
  const auto = await make().status(dir, "auto");
  assert.equal(auto.manual, false);
  assert.equal(auto.project.cwd, dir);
  assert.equal((await make().status(null)).project, null);
});
