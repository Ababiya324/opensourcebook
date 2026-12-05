/**
 * The programs `opensourcebook` starts, and how each is wired to the others. A program is one entry in PROGRAMS: where it lives,
 * its usual port, how it starts, which settings it reads and which route says it is up. Everything else in the
 * launcher reads this list and names no program.
 *
 * Each program is started the way its own README starts it, with node run directly (no npm in between, so stopping
 * reaches the real process). Settings go in through the environment, under the names the programs already read.
 */
import { delimiter, join } from "node:path";
import { appDataOf, engineState } from "./app-data.ts";
import { formatEnv, namesIn, readEnvFile } from "./envfile.ts";
import { newNameOf, settingOf, underNewNames } from "./old-names.ts";
import { writePrivate, type Secrets } from "./secrets.ts";
import { existsSync, readFileSync } from "node:fs";
import type { RunKeys } from "./opener.ts";
import { keyHomeOf } from "./apikey.ts";

export interface Wiring {
  /** The repo root. */
  root: string;
  /** The launcher's own folder (`.opensourcebook/`). */
  home: string;
  /** Port per program id, and per extra port name. */
  ports: Record<string, number>;
  secrets: Secrets;
  /** The launcher's own environment, passed on to every program. */
  env: NodeJS.ProcessEnv;
  /** This run's keys (opener.ts): made at each start, never written to disk. Absent outside a running launcher. */
  keys?: RunKeys;
  /** `--dev`: start each program with its watching dev server (`start`) instead of from its build (`built`). */
  dev?: boolean;
}

/** Where the scenes service keeps its jobs and its video agent's work folders. */
export const scenesData = (w: Wiring) => w.env.SCENES_DATA_DIR?.trim() || join(w.root, "services", "scenes", ".data");
/** Where the scenes service keeps its job folders: SCENES_JOBS_DIR, else inside its data folder. */
export const scenesJobs = (w: Wiring) => w.env.SCENES_JOBS_DIR?.trim() || scenesData(w);

export interface Health {
  path: string;
  token?: string;
}

export interface Program {
  id: string;
  label: string;
  /** What it is for, in a few words a person who has never seen Open Sourcebook can follow. */
  about: string;
  /** Its folder, from the repo root. */
  dir: string;
  /** The port it uses when nobody tells it otherwise. */
  port: number;
  /** More ports it needs besides its own, by name, with the usual one. */
  extraPorts?: Array<{ name: string; port: number }>;
  /** Programs that must answer before this one starts. */
  after?: string[];
  /** How long it may take to answer after it starts. */
  readyWithinMs: number;
  /**
   * Arguments for node (run in its folder) and the settings it gets on top of the launcher's environment. For a
   * program with a `built` way this is its watching dev server, started only with `--dev`.
   */
  start(w: Wiring): { args: string[]; env: Record<string, string> };
  /** How a person runs it: built once (build.ts) into `out`, then started from there with nothing watched. */
  built?: {
    /** Folders and files, from the repo root, that the build is made from: a change in any of them builds it again. */
    inputs: string[];
    /** Node arguments for each step of the build, run in its folder in turn. */
    steps(w: Wiring, out: string): string[][];
    /** Arguments for node (run in its folder) and the settings it gets, to start it from the build in `out`. */
    serve(w: Wiring, out: string): { args: string[]; env: Record<string, string> };
  };
  health(w: Wiring): Health;
  /** One short phrase for the status line once it answers, from the health answer's JSON. */
  describe?(body: unknown): string | undefined;
}

export const url = (w: Wiring, id: string) => `http://127.0.0.1:${w.ports[id]}`;

/**
 * The engine's settings file for its Node start (`--env-file`): the person's own `engine/.dev.vars` (their own keys, if
 * any), then any setting the engine knows (named in `.dev.vars.example`) that is set in the launcher's environment,
 * then the wiring to the other programs, which always wins. Rewritten at each start, kept in `.opensourcebook/` like the
 * secrets. A setting under its name from before the rename (old-names.ts) is read and written under its new name.
 */
export function engineSettings(w: Wiring): Record<string, string> {
  const engineDir = join(w.root, "engine");
  // A person's own file may still name settings as they were before the rename; what is written has new names only.
  const own = underNewNames(readEnvFile(join(engineDir, ".dev.vars")));
  const example = join(engineDir, ".dev.vars.example");
  const known = existsSync(example) ? namesIn(readFileSync(example, "utf8")) : [];
  const fromShell: Record<string, string> = {};
  for (const listed of known) {
    const name = newNameOf(listed) ?? listed;
    const value = settingOf(w.env, name);
    if (value !== undefined) fromShell[name] = value;
  }
  return {
    ...own,
    ...fromShell,
    OPENSOURCEBOOK_CLIENT_TOKEN: w.secrets.OPENSOURCEBOOK_CLIENT_TOKEN,
    CHAT_AGENT_URL: url(w, "connector"),
    CHAT_AGENT_TOKEN: w.secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN,
    SCENES_SERVICE_URL: url(w, "scenes"),
    SCENES_SERVICE_TOKEN: w.secrets.SCENES_TOKEN,
    // The library and a linked folder's files, which the local runtime cannot read itself (local-files.ts).
    ...(w.ports.files ? { LOCAL_FILES_URL: url(w, "files"), LOCAL_FILES_TOKEN: w.secrets.FILES_TOKEN } : {}),
  };
}

/** Writes the engine's settings file into `.opensourcebook/` (private) and returns its path. */
function writeEngineSettings(w: Wiring): string {
  const settings = join(w.home, "engine.env");
  writePrivate(settings, formatEnv(engineSettings(w), "Made by the launcher at each start (cli/programs.ts). Edit engine/.dev.vars instead."));
  return settings;
}

/**
 * What the web app's Worker proxy reads, the same in the dev server and the build: the engine's address and token,
 * the launcher's phone control, and this run's keys (never written to disk: they go in through the environment).
 */
export function webSettings(w: Wiring): Record<string, string> {
  return {
    OPENSOURCEBOOK_CLIENT_TOKEN: w.secrets.OPENSOURCEBOOK_CLIENT_TOKEN,
    ENGINE_URL: url(w, "engine"),
    // Settings > Phone and letting this computer's browser in: the launcher's control (phone.ts, opener.ts),
    // which the proxy reaches with this token.
    ...(w.ports["phone-control"] ? { PHONE_URL: url(w, "phone-control"), PHONE_TOKEN: w.secrets.PHONE_TOKEN } : {}),
    // The engine only for this run's browser (its cookie) and for what the door passes on (opener.ts).
    ...(w.keys ? { OPENSOURCEBOOK_BROWSER_KEY: w.keys.browser, OPENSOURCEBOOK_DOOR_KEY: w.keys.door } : {}),
  };
}

const node = (dir: string, ...path: string[]) => join(dir, ...path);

/** Where the native engine keeps sqlite, files and its queue (`--data`). */
export function engineDataDir(w: Wiring): string {
  return appDataOf(w.env) ? engineState(join(w.root, "engine"), w.env) : join(w.root, "engine", ".wrangler", "state");
}

/** Starts the engine on native Node 24 (`src/native/main.ts`). */
function engineNativeArgs(w: Wiring, watch: boolean): { args: string[]; env: Record<string, string> } {
  const settings = writeEngineSettings(w);
  // `--import` treats a bare `src/...` as a package name; keep the leading `./` so Node loads the file.
  const register = `./${node("src", "native", "register.mjs").replace(/\\/g, "/")}`;
  return {
    args: [
      ...(watch ? ["--watch"] : []),
      "--import", register,
      "--experimental-strip-types",
      "--experimental-transform-types",
      "--no-warnings",
      node("src", "native", "main.ts"),
      "--ip", "127.0.0.1",
      "--port", String(w.ports.engine),
      "--data", engineDataDir(w),
      "--env-file", settings,
    ],
    env: {
      OPENSOURCEBOOK_ROOT: w.root,
      ...(appDataOf(w.env) ? { OPENSOURCEBOOK_APP_DATA: appDataOf(w.env)! } : {}),
    },
  };
}

export const PROGRAMS: Program[] = [
  {
    id: "connector",
    label: "Agent connector",
    about: "runs your own coding agent for the chat",
    dir: "services/agent-connector",
    port: 8650,
    readyWithinMs: 30_000,
    start: (w) => ({
      args: ["--env-file-if-exists=.env", "src/main.ts"],
      env: {
        OPENSOURCEBOOK_CONNECTOR_TOKEN: w.secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN,
        OPENSOURCEBOOK_CONNECTOR_PORT: String(w.ports.connector),
        PATH: [join(w.root, "services", "scenes", "bin"), w.env.PATH].filter(Boolean).join(delimiter),
        OPENSOURCEBOOK_USAGE_LOG: join(w.home, "logs", "usage.jsonl"),
        // The scenes service holds a narrower token: turns only in its own folder, and only its own turns.
        OPENSOURCEBOOK_CONNECTOR_SCENES_TOKEN: w.secrets.SCENES_CONNECTOR_TOKEN,
        OPENSOURCEBOOK_CONNECTOR_SCENES_ROOTS: scenesJobs(w),
        // Where an API key the person pasted in is kept, with the OpenCode it runs through (cli/apikey.ts); read at each turn.
        OPENSOURCEBOOK_KEY_HOME: keyHomeOf(w.home),
      },
    }),
    health: (w) => ({ path: "/status", token: w.secrets.OPENSOURCEBOOK_CONNECTOR_TOKEN }),
    describe: (body) => {
      const agents = (body as { agents?: Array<{ label?: string; installed?: boolean; signedIn?: boolean; unavailable?: string }> })?.agents ?? [];
      const ready = agents.filter((a) => a.installed && a.signedIn && !a.unavailable).map((a) => a.label);
      return ready.length ? `chat answered by ${ready.join(", ")}` : "no signed-in agent, the chat can't answer";
    },
  },
  {
    id: "scenes",
    label: "Video scenes",
    about: "draws and renders videos",
    dir: "services/scenes",
    port: 8670,
    after: ["connector"],
    readyWithinMs: 60_000,
    start: (w) => ({
      args: ["--experimental-strip-types", "--no-warnings", "src/main.ts"],
      env: {
        SCENES_TOKEN: w.secrets.SCENES_TOKEN,
        SCENES_CONNECTOR_TOKEN: w.secrets.SCENES_CONNECTOR_TOKEN,
        SCENES_CONNECTOR_URL: url(w, "connector"),
        SCENES_PORT: String(w.ports.scenes),
        // Where a video's job folder fetches the pictures the engine kept from its sources (docs/JOB-FOLDER.md).
        SCENES_ENGINE_URL: url(w, "engine"),
        // The voice chosen in the app and its key: a private file in Open Sourcebook's own folder, never in git.
        SCENES_VOICE_FILE: w.env.SCENES_VOICE_FILE?.trim() || join(w.home, "voice.json"),
      },
    }),
    health: (w) => ({ path: "/status", token: w.secrets.SCENES_TOKEN }),
    describe: (body) => {
      const voice = (body as { voice?: { label?: string } })?.voice?.label;
      return voice ? `voice: ${voice}` : undefined;
    },
  },
  {
    id: "engine",
    label: "Engine",
    about: "keeps your projects and makes the plans",
    dir: "engine",
    port: 8787,
    // Reserved so `--ports-from` gives every program the same port each time (no debugger on the native start).
    extraPorts: [{ name: "engine-inspector", port: 9230 }],
    readyWithinMs: 90_000,
    // No bundle: TypeScript runs under Node 24 with strip-types. A build entry stays so the launcher's "ready once"
    // path still has a key keyed on the engine sources (skills and packs included).
    built: {
      inputs: ["engine", "skills", "packs"],
      steps: (_w, out) => {
        // Writes a marker the launcher treats as "built" (isStale looks for ready.json).
        return [[join("..", "cli", "touch-ready.ts"), "--out", join(out, "ready.json")]];
      },
      serve: (w) => engineNativeArgs(w, false),
    },
    start: (w) => engineNativeArgs(w, true),
    health: () => ({ path: "/health" }),
  },
  {
    id: "web",
    label: "Web app",
    about: "the pages you open in your browser",
    dir: "web",
    port: 5173,
    after: ["engine"],
    readyWithinMs: 90_000,
    built: {
      inputs: ["web", "examples"],
      steps: (_w, out) => [
        // The app only (no Worker): the Node server serves the folder and proxies /api.
        [node("node_modules", "vite", "bin", "vite.js"), "build", "--outDir", join(out, "app"), "--emptyOutDir", "--logLevel", "warn"],
        [join("..", "cli", "touch-ready.ts"), "--out", join(out, "ready.json")],
      ],
      serve: (w, out) => {
        const settings = webSettings(w);
        return {
          args: [
            "--experimental-strip-types",
            "--no-warnings",
            join(w.root, "web", "server.ts"),
            "--root", join(out, "app"),
            "--ip", "127.0.0.1",
            "--port", String(w.ports.web),
          ],
          env: settings,
        };
      },
    },
    start: (w) => ({
      args: [node("node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(w.ports.web), "--strictPort"],
      // Native /api proxy in vite (no Miniflare): settings from the environment.
      env: {
        ...webSettings(w),
        OPENSOURCEBOOK_WEB_NATIVE: "1",
      },
    }),
    // Through the proxy to the engine: proves the web app, the token and the database together. The proxy lets in a
    // caller that already holds the engine's own token (it could call the engine itself), so the launcher can ask.
    health: (w) => ({ path: "/api/v1/projects", token: w.secrets.OPENSOURCEBOOK_CLIENT_TOKEN }),
  },
];

/** The program the person opens. */
export const FRONT = "web";

/** Programs in an order where each comes after the ones it waits for. */
export function startOrder(programs: Program[] = PROGRAMS): Program[] {
  const done = new Set<string>();
  const out: Program[] = [];
  const visit = (p: Program, seen: Set<string>) => {
    if (done.has(p.id)) return;
    if (seen.has(p.id)) throw new Error(`Programs wait for each other in a circle at ${p.id}.`);
    seen.add(p.id);
    for (const id of p.after ?? []) {
      const dep = programs.find((q) => q.id === id);
      if (dep) visit(dep, seen);
    }
    done.add(p.id);
    out.push(p);
  };
  for (const p of programs) visit(p, new Set());
  return out;
}
