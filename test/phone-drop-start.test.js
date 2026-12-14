const test = require("node:test");
const http = require("http");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const pd = require("../src/phone-drop.js");

const lan = pd.lanAddress();
const opts = () => ({ dir: fs.mkdtempSync(os.tmpdir() + "/pds") + "/up", shelf: () => [], onFile() {} });

test("concurrent start calls share one startup and resolve to the same URL", { skip: !lan }, async () => {
  try {
    const [a, b, c] = await Promise.all([pd.start(opts()), pd.start(opts()), pd.start(opts())]);
    assert.match(a, /^http:\/\/.+:\d+\/[0-9a-f]{16}\/#(?:[0-9a-f]{64})$/);
    assert.strictEqual(b, a);
    assert.strictEqual(c, a);
    assert.strictEqual(await pd.start(opts()), a, "a later call reuses the running session");
  } finally { pd.stop(); }
});

test("stop before the server finishes binding rejects instead of publishing a URL", { skip: !lan }, async () => {
  const pending = pd.start(opts());
  pd.stop();
  await assert.rejects(pending, /stopped/);
  try {
    assert.match(await pd.start(opts()), /^http:\/\//, "a fresh session starts normally afterwards");
  } finally { pd.stop(); }
});

test("an upload still running when the lifetime ends is not cut off", { skip: !lan }, async () => {
  const dir = fs.mkdtempSync(os.tmpdir() + "/pdu") + "/up";
  const url = await pd.start({ dir, shelf: () => [], onFile() {}, lifetime: 150 });
  try {
    const m = url.match(/^http:\/\/([^:/]+):(\d+)\/([0-9a-f]{16})\/#([0-9a-f]{64})$/);
    const [, host, port, session, secret] = m;
    const target = `/${session}/up?name=big.bin`, nonce = "0123456789abcdef0123456789abcdef";
    const body = Buffer.alloc(1000, 7);
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host, port, path: target, method: "POST", headers: {
        "content-length": body.length, "x-islet-nonce": nonce, "x-islet-proof": pd.proof(secret, nonce, "POST", target) } });
      req.on("response", res => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
      req.on("error", reject);
      req.write(body.subarray(0, 100));
      setTimeout(() => { req.end(body.subarray(100)); }, 400); // the 150 ms lifetime fires mid-upload
    });
    assert.strictEqual(status, 200, "the upload finishes although the lifetime ended during it");
    assert.strictEqual(fs.statSync(dir + "/big.bin").size, 1000);
  } finally { pd.stop(); }
});
