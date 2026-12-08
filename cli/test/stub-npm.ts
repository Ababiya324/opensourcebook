// A stand-in for npm in the launcher's tests (a test fixture, not part of Open Sourcebook). Run as `npm ci` in a package
// folder, it does what STUB_NPM says: "ok" installs (npm's own record of the packages included), "fail" leaves half an
// install and exits 1, "killed" leaves half an install and is killed, "full" says what npm says on a full disk and exits 1.
// `stubNpm` puts it first on PATH, as `npm` and `npm.cmd`.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);

/** Makes `bin` hold an `npm` that runs this stub, and puts it first on PATH. */
export function stubNpm(bin: string): void {
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "npm"), `#!/bin/sh\nexec "${process.execPath}" "${self}" "$@"\n`);
  chmodSync(join(bin, "npm"), 0o755);
  writeFileSync(join(bin, "npm.cmd"), `@"${process.execPath}" "${self}" %*\r\n`);
  process.env.PATH = `${bin}${delimiter}${process.env.PATH ?? ""}`;
}

if (process.argv[1] === self) {
  const how = process.env.STUB_NPM ?? "ok";
  const modules = join(process.cwd(), "node_modules");
  mkdirSync(join(modules, "a"), { recursive: true });
  writeFileSync(join(modules, "a", "package.json"), "{}");
  process.stdout.write(`stub npm ${process.argv.slice(2).join(" ")}\n`);
  if (how === "ok") {
    writeFileSync(join(modules, ".package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: {} }));
    process.exit(0);
  } else if (how === "killed") {
    process.kill(process.pid, "SIGKILL");
  } else if (how === "full") {
    process.stderr.write("npm error code ENOSPC\nnpm error syscall write\nnpm error nospc ENOSPC: no space left on device, write\n");
    process.exit(1);
  } else process.exit(1);
}
