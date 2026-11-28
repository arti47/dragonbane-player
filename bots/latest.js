/* bots/latest.js — before tests and bot runs, take the newest play-bots main (owner's choice:
   always on the latest). Installs it into node_modules only: package.json and the lock file are
   not touched (the lock's commit stays as the fallback for `npm ci`). No network → keep the
   installed copy and say so. Skip with PLAY_BOTS_LATEST=0. */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const REPO = "https://github.com/arti47/play-bots";
const root = path.resolve(__dirname, "..");
const say = (s) => console.log("[play-bots] " + s);

if (process.env.PLAY_BOTS_LATEST === "0") process.exit(0);
let installed = "";
try { installed = (JSON.parse(fs.readFileSync(path.join(root, "node_modules/.package-lock.json"), "utf8")).packages["node_modules/play-bots"] || {}).resolved || ""; } catch (_) {}
let head = "";
try { head = execSync(`git ls-remote ${REPO} refs/heads/main`, { stdio: ["ignore", "pipe", "ignore"], timeout: 20000 }).toString().split(/\s/)[0]; } catch (_) {}
if (!/^[0-9a-f]{40}$/.test(head)) { say("can't reach GitHub — using the installed copy" + (installed ? " (" + installed.slice(-7) + ")" : "")); process.exit(0); }
if (installed.endsWith(head)) { say("up to date (main " + head.slice(0, 7) + ")"); process.exit(0); }
say("taking the newest main " + head.slice(0, 7) + (installed ? " (was " + installed.slice(-7) + ")" : ""));
try { execSync(`npm install --no-save --no-audit --no-fund github:arti47/play-bots#${head}`, { cwd: root, stdio: ["ignore", "ignore", "inherit"] }); }
catch (_) { say("install failed — using the installed copy"); }
