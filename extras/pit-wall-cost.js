// Optional Claude Code status line wrapper for the Pit Wall Herdr layout.
//
// Pit Wall makes a car faster the more its agent has spent. Claude Code only
// tells the status line what a session has cost, so this script sits in front
// of your status line: it records the session's total cost under its Herdr
// terminal id (~/.claude/pit-wall-costs/<HC_TERMINAL_ID>.json), then runs your
// usual status line command with the same input, so its output is unchanged.
//
// Setup: copy this file to ~/.claude/pit-wall-cost.js and set, in
// ~/.claude/settings.json:
//   "statusLine": { "type": "command", "command": "node ~/.claude/pit-wall-cost.js \"<your status line command>\"" }
// With no command it prints the session cost, e.g. "$1.23".
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const input = fs.readFileSync(0, "utf8");
let usd;

try {
  usd = JSON.parse(input)?.cost?.total_cost_usd;
  const tid = process.env.HC_TERMINAL_ID;
  if (tid && /^[A-Za-z0-9_-]+$/.test(tid) && typeof usd === "number") {
    const dir = path.join(os.homedir(), ".claude", "pit-wall-costs");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${tid}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ usd, at: Date.now() }));
    fs.renameSync(tmp, file);
  }
} catch {
  // Never let cost tracking break the status line.
}

const next = process.argv.slice(2).join(" ").trim();
if (!next) {
  process.stdout.write(typeof usd === "number" ? `$${usd.toFixed(2)}` : "");
  process.exit(0);
}
const r = spawnSync(next, { input, shell: true, stdio: ["pipe", "inherit", "inherit"] });
process.exit(r.status ?? 0);
