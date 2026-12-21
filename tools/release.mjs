// A release: the manifest and download addresses put in system.json, the system zipped as Foundry installs it, and
// (with --publish) a GitHub release made of the two, for the version system.json names.
//
//   node tools/release.mjs            prepare dist/saga-edition.zip and dist/system.json
//   node tools/release.mjs --publish  the same, then a GitHub release v<version> with both files (needs gh, signed in)
//
// The repository is the git remote "origin" on GitHub. Foundry installs from the manifest address, which always
// gives the latest release's system.json; that file's download address names this version's zip.
// Shut the world down first: the packs are copied as they are on disk.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const run = (cmd, args, opts = {}) => (execFileSync(cmd, args, { cwd: root, encoding: "utf8", ...opts }) ?? "").trim();

const remote = run("git", ["remote", "get-url", "origin"]);
const repo = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/)?.[1];
if ( !repo ) throw new Error(`The git remote "origin" is not a GitHub repository: ${remote}`);

const file = path.join(root, "system.json");
const system = JSON.parse(fs.readFileSync(file, "utf8"));
const tag = `v${system.version}`, base = `https://github.com/${repo}`;
Object.assign(system, {
  url: base,
  manifest: `${base}/releases/latest/download/system.json`,
  download: `${base}/releases/download/${tag}/${system.id}.zip`
});
fs.writeFileSync(file, `${JSON.stringify(system, null, 2)}\n`);

// What Foundry needs, and nothing of the workshop: no sources, tools, notes or test files.
const leaveOut = new Set([".git", ".gitignore", "dist", "tools", "DEVELOPMENT.md", "TODO.md", "STYLE.md"]);
const outside = name => leaveOut.has(name) || /^part-\d+\.txt$/.test(name) || name.startsWith("zz");
const dist = path.join(root, "dist"), stage = path.join(dist, system.id);
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
for ( const name of fs.readdirSync(root) ) {
  if ( outside(name) ) continue;
  fs.cpSync(path.join(root, name), path.join(stage, name), { recursive: true,
    // (Packs: only the built ones, without the lock Foundry leaves.)
    filter: src => { const rel = path.relative(root, src).split(path.sep);
      return !((rel[0] === "packs") && ((rel[1] === "_source") || (rel[1] === "_built") || /\.mjs$/.test(rel[1] ?? "") || (rel[2] === "LOCK"))); } });
}
// Windows' own tar writes zip files.
const zip = path.join(dist, `${system.id}.zip`), tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
run(tar, ["-a", "-c", "-f", zip, "-C", stage, "."]);
fs.copyFileSync(file, path.join(dist, "system.json"));
fs.rmSync(stage, { recursive: true, force: true });
console.log(`${tag}: ${zip} (${(fs.statSync(zip).size / 1048576).toFixed(1)} MB)`);
console.log(`Manifest for Foundry: ${system.manifest}`);

if ( process.argv.includes("--publish") ) {
  run("gh", ["release", "create", tag, zip, path.join(dist, "system.json"), "--repo", repo, "--title", `${system.title} ${system.version}`,
    "--notes", `Install or update in Foundry with the manifest ${system.manifest}`], { stdio: "inherit" });
  console.log(`Published ${base}/releases/tag/${tag}`);
}
