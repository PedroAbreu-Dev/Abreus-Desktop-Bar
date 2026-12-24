// Dev panel: git status of the project an agent works in, local dev servers on their ports,
// saved snippets, and decoding what's on the clipboard. Parsing is pure and tested; the few
// functions that run programs take the runner as an argument.
const fs = require("fs");
const path = require("path");
const { json: prettyJson } = require("./clip-actions");

// ---- git ----
// `git status --porcelain=v2 --branch -z` -> { branch, ahead, behind, files: [{ code, file }] }
function parseGit(text) {
  const out = { branch: "", ahead: 0, behind: 0, files: [] };
  const raw = String(text || "");
  const nulDelimited = raw.includes("\0");
  const records = nulDelimited ? raw.split("\0") : raw.split(/\r?\n/);
  for (let i = 0; i < records.length; i++) {
    const line = records[i];
    if (line.startsWith("# branch.head ")) out.branch = line.slice(14);
    else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { out.ahead = +m[1]; out.behind = +m[2]; }
    } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
      const parts = line.split(" ");
      const xy = parts[1];
      // Type 2 has a separate source record with -z; always keep the destination.
      const rename = line.startsWith("2 ");
      const names = parts.slice(rename ? 9 : 8).join(" ");
      const rest = nulDelimited ? names : names.split("\t")[0];
      if (rename && nulDelimited) i++; // consume the source path
      out.files.push({ code: xy.replace(/\./g, "").slice(0, 1) || "M", file: rest });
    } else if (line.startsWith("u ")) out.files.push({ code: "U", file: line.split(" ").slice(10).join(" ") });
    else if (line.startsWith("? ")) out.files.push({ code: "?", file: line.slice(2) });
  }
  if (out.branch === "(detached)") out.branch = "detached";
  return out;
}

// ---- ports ----
// Dev servers live on these; system services on other ports aren't shown
const DEV_PORT = p => (p >= 3000 && p <= 9999) || p === 80 || p === 443 || p === 1313 || p === 2368;
// `netstat -ano -p tcp` -> [{ port, pid }] for LISTENING sockets, one per port
function parseNetstat(text) {
  const seen = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.trim().match(/^TCP\s+\S*?[:.](\d+)\s+(?:0\.0\.0\.0:0|\[::\]:0)\s+\S+\s+(\d+)$/i);
    if (!m) continue;
    const port = +m[1], pid = +m[2];
    if (pid > 4 && DEV_PORT(port) && !seen.has(port)) seen.set(port, { port, pid });
  }
  return [...seen.values()].sort((a, b) => a.port - b.port);
}
// Windows services that happen to listen in that range
const SYSTEM_PROCESS = /^(svchost|system|lsass|wininit|services|spoolsv|searchhost|searchindexer|msmpeng|nissrv)\.exe$|^system$/i;
// `tasklist /fo csv /nh` -> Map pid -> image name
function parseTasklist(text) {
  const names = new Map();
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)"/);
    if (m) names.set(+m[2], m[1]);
  }
  return names;
}

// ---- clipboard decoding ----
const b64url = s => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const printable = s => s && !/[\u0000-\u0008\u000e-\u001f�]/.test(s);
// -> { kind, title, text } or null when there's nothing useful to say
function decode(input) {
  const s = typeof input === "string" ? input.trim() : "";
  if (!s || s.length > 200000) return null;
  // JWT: three base64url parts, the first two JSON
  const jwt = s.match(/^([A-Za-z0-9_-]{8,})\.([A-Za-z0-9_-]{8,})\.([A-Za-z0-9_-]*)$/);
  if (jwt) {
    try {
      const head = JSON.parse(b64url(jwt[1])), body = JSON.parse(b64url(jwt[2]));
      let note = "";
      if (typeof body.exp === "number") note = `\nexpires ${new Date(body.exp * 1000).toISOString()}${body.exp * 1000 < Date.now() ? " (expired)" : ""}`;
      return { kind: "jwt", title: `JWT · ${head.alg || "?"}`, text: JSON.stringify(body, null, 2) + note };
    } catch {}
  }
  // JSON object or array
  if (/^[[{]/.test(s)) {
    // prettyJson keeps each number's source text (big IDs, 1e400), unlike JSON.parse + stringify
    const text = prettyJson(s, 2);
    if (text) return { kind: "json", title: "JSON", text };
  }
  // Unix time in seconds or milliseconds (2001..2286)
  if (/^\d{10}(\d{3})?$/.test(s)) {
    const ms = s.length === 13 ? +s : +s * 1000;
    const start = Date.UTC(2001, 0, 1);
    const end = Date.UTC(2287, 0, 1);

    if (!Number.isFinite(ms) || ms < start || ms >= end) return null;
    const d = new Date(ms);
    return { kind: "time", title: "Timestamp", text: `${d.toISOString()}\n${d.toLocaleString()}` };
  }
  // ISO date -> Unix time
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !isNaN(Date.parse(s))) {
    const ms = Date.parse(s);
    return { kind: "time", title: "Date", text: `${Math.floor(ms / 1000)}\n${ms}` };
  }
  // base64 that decodes to readable text
  if (s.length >= 8 && s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s) && !/^[a-z]+$/i.test(s)) {
    const t = Buffer.from(s, "base64").toString("utf8");
    if (printable(t)) return { kind: "base64", title: "Base64", text: t };
  }
  // URL-encoded
  if (/%[0-9a-f]{2}/i.test(s)) {
    try { const t = decodeURIComponent(s.replace(/\+/g, " ")); if (t !== s) return { kind: "url", title: "URL-decoded", text: t }; } catch {}
  }
  return null;
}

// ---- snippets ----
const MAX_SNIPPETS = 40;
// Each shell gets its own line: PowerShell 5.1 has no && and no rm, and cmd.exe has no ;.
const CLEAN_INSTALL = [
  { name: "Clean install (PowerShell)", text: "Remove-Item -Recurse -Force node_modules; npm ci" },
  { name: "Clean install (cmd.exe)", text: "rmdir /s /q node_modules & npm ci" },
];
const OLD_CLEAN_INSTALL_TEXT = "rm -rf node_modules && npm ci"; // what earlier versions saved
const DEFAULT_SNIPPETS = [
  { name: "Undo last commit, keep changes", text: "git reset --soft HEAD~1" },
  { name: "Safe force push", text: "git push --force-with-lease" },
  ...CLEAN_INSTALL,
];
// A saved list still holding the old POSIX text gets that one entry replaced by the new defaults.
function upgradeSnippets(list) {
  if (!Array.isArray(list)) return list;
  return list.flatMap(x => (x && typeof x.text === "string" && x.text.trim() === OLD_CLEAN_INSTALL_TEXT) ? CLEAN_INSTALL : [x]);
}
function cleanSnippets(list) {
  if (!Array.isArray(list)) return null;
  return list
    .filter(x => x && typeof x.text === "string" && x.text.trim())
    .map(x => ({ name: String(typeof x.name === "string" && x.name.trim() ? x.name : x.text).slice(0, 80), text: x.text.slice(0, 4000) }))
    .slice(0, MAX_SNIPPETS);
}
function loadSnippets(dir) {
  try { return cleanSnippets(upgradeSnippets(JSON.parse(fs.readFileSync(path.join(dir, "snippets.json"), "utf8")))) || DEFAULT_SNIPPETS; } catch { return DEFAULT_SNIPPETS; }
}
// returns the list as stored; throws when it couldn't be written (#256). It goes to a temp file that
// is renamed over the old one, so a failed save leaves the stored snippets as they were.
function saveSnippets(dir, list) {
  const clean = cleanSnippets(list) || [];
  const f = path.join(dir, "snippets.json"), tmp = f + ".tmp";
  try { fs.writeFileSync(tmp, JSON.stringify(clean, null, 2)); fs.renameSync(tmp, f); }
  catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
  return clean;
}

module.exports = { SYSTEM_PROCESS, parseGit, parseNetstat, parseTasklist, decode, loadSnippets, saveSnippets, cleanSnippets, DEFAULT_SNIPPETS };
