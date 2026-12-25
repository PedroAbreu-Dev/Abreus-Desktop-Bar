// Only the native folder picker can pin a project. Session folders are supplied by main.
const fs = require("node:fs/promises");
const path = require("node:path");
const { parseGit } = require("./dev-tools");

async function readStatus(cwd, run) {
  if (!cwd || !path.isAbsolute(cwd)) return null;
  const args = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C"];
  const root = (await run("git", [...args, cwd, "rev-parse", "--show-toplevel"]))?.trimEnd();
  if (!root || !path.isAbsolute(root)) return null;
  const dir = path.normalize(root);
  const out = await run("git", [...args, dir, "status", "--porcelain=v2", "--branch", "-z"]);
  if (out === null) return null;
  return { ...parseGit(out), repo: path.basename(dir), cwd: dir,
    tracked: out.split("\0").some(line => line.startsWith("# branch.upstream ")) };
}

function createDevProject(dir, run, choose) {
  const file = path.join(dir, "dev-project.json");
  let picking = false;
  async function current() {
    try {
      const { cwd } = JSON.parse(await fs.readFile(file, "utf8"));
      return typeof cwd === "string" && path.isAbsolute(cwd) ? cwd : null;
    } catch { return null; }
  }
  async function status(session, action) {
    if (action === "choose") {
      if (picking) return { cancelled: true };
      picking = true;
      try {
        const chosen = await choose();
        if (!chosen) return { cancelled: true };
        const project = await readStatus(chosen, run);
        if (!project) return { error: "invalid" };
        await fs.writeFile(file + ".tmp", JSON.stringify({ cwd: project.cwd }));
        await fs.rename(file + ".tmp", file);
        return { manual: true, project };
      } finally { picking = false; }
    }
    if (action === "auto") await fs.rm(file, { force: true });
    const pinned = await current(), cwd = pinned || session;
    if (!cwd) return { manual: false, project: null };
    const project = await readStatus(cwd, run);
    return { manual: !!pinned, project, error: project ? null : "unavailable" };
  }
  return { status };
}
module.exports = { createDevProject };
