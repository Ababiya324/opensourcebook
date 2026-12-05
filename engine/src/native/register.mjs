/**
 * Registers the native Node loader (extensionless `.ts` and `.md` as text).
 * The launcher starts the engine with `--import` pointing at this file.
 */
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
register(pathToFileURL(join(here, "node-loader.mjs")).href);
