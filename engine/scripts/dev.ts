/**
 * The engine alone on this computer while working on it: native Node 24, reloading as files change. Prefer
 * `npm start -- --dev` at the repo root so the other programs are wired in; this script is for the engine by itself.
 *
 *   node --experimental-strip-types --watch --no-warnings src/native/main.ts --ip 127.0.0.1 --port 8787 --data <folder> [--env-file <file>]
 *
 * Kept as a thin forwarder so older docs that name `scripts/dev.ts` still start the same native process.
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const engineDir = fileURLToPath(new URL("..", import.meta.url));
const register = join(engineDir, "src", "native", "register.mjs");
const main = join(engineDir, "src", "native", "main.ts");
const child = spawn(
  process.execPath,
  ["--import", register, "--experimental-strip-types", "--experimental-transform-types", "--watch", "--no-warnings", main, ...process.argv.slice(2)],
  { cwd: engineDir, stdio: "inherit", windowsHide: true },
);
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
