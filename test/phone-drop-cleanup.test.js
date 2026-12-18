const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");

for (const alreadyClosed of [false, true]) {
  test(`failed upload removes its partial file only after stream closure (already closed: ${alreadyClosed})`, async () => {
    let handler, published = 0;
    const removed = [];
    const out = new EventEmitter();
    out.closed = alreadyClosed;
    out.destroy = () => { out.destroyed = true; };
    const server = new EventEmitter();
    server.listen = (_port, _host, callback) => callback();
    server.address = () => ({ port: 12345 });
    server.close = () => {};
    const fakeFs = {
      mkdirSync() {}, existsSync: () => false,
      createWriteStream: () => out,
      rm(file, _options, callback) {
        assert.equal(out.closed, true, "Windows requires the file handle to be closed before deletion");
        removed.push(file);
        callback();
      },
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(require.resolve("../src/phone-drop.js"), "utf8"), {
      module, URL, Buffer, setTimeout, clearTimeout,
      require(name) {
        if (name === "http") return { createServer(callback) { handler = callback; return server; } };
        if (name === "fs") return fakeFs;
        if (name === "os") return { networkInterfaces: () => ({ Ethernet: [{ family: "IPv4", internal: false, address: "192.168.1.2" }] }) };
        return require(name);
      },
    });
    const pd = module.exports;
    try {
      const url = new URL(await pd.start({ dir: "uploads", shelf: () => [], onFile() { published++; } }));
      const target = `${url.pathname}up?name=test.txt`, nonce = "1".repeat(32);
      const req = new EventEmitter();
      Object.assign(req, {
        method: "POST", url: target,
        headers: { "content-length": "100", "x-islet-nonce": nonce, "x-islet-proof": pd.proof(url.hash.slice(1), nonce, "POST", target) },
        pipe() {}, unpipe() {},
      });
      const res = Object.assign(new EventEmitter(), { writeHead() {}, end() {} });
      handler(req, res);
      req.emit("aborted");
      req.emit("error", new Error("connection reset"));
      assert.equal(out.destroyed, true);
      assert.equal(removed.length, alreadyClosed ? 1 : 0);
      if (!alreadyClosed) { out.closed = true; out.emit("close"); }
      assert.equal(removed.length, 1);
      assert.match(removed[0], /\.part$/);
      assert.equal(published, 0);
    } finally { pd.stop(); }
  });
}
