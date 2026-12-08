/**
 * Open Sourcebook on a phone: the switch, the door and the QR code.
 *
 * By default Open Sourcebook listens on this computer only. The person turns the phone on (`opensourcebook start --phone`, or "Open on
 * your phone" in Settings); the launcher remembers the choice in `.opensourcebook/phone.json` until it is turned off
 * (`--no-phone`, or Settings). While it is on, the door (door.ts) listens on the home network and the terminal shows a
 * QR code with a one-time pairing code.
 *
 * The web app manages it through a small control server on 127.0.0.1 that answers only with the shared PHONE_TOKEN,
 * which the web app's proxy adds (web/worker/proxy.ts) and the browser never holds:
 *
 *   GET    /phone               { on, address?, code?: { url, expiresAt, svg }, devices }
 *   POST   /phone/on            turns it on (remembered) and makes a code
 *   POST   /phone/off           turns it off (remembered); paired devices stay paired
 *   POST   /phone/code          a new code (the old one stops working)
 *   DELETE /phone/devices/:id   unpairs a device
 *
 * And what the web app asks of the launcher alone, through `/api/launcher/...` (cli/voice.ts, cli/backups.ts):
 *
 *   GET    /launcher/voices/:id               how installing a voice that runs here is going
 *   POST   /launcher/voices/:id/install       installs it
 *   GET    /launcher/agents/:id/sign-in       how signing in to an agent from the setup screen is going
 *   POST   /launcher/agents/:id/sign-in       starts the agent's own sign-in, which opens the browser; `{ choice }` picks one of its ways
 *   GET    /launcher/agents/:id/install       how installing an agent is going, its install line, and whether it is found now;
 *                                             a failed one says why as a code and gives the last lines the installer printed
 *   POST   /launcher/agents/:id/install       runs the agent's own install line, with the yes to it (cli/agent-install.ts)
 *   GET    /launcher/api-key                  the providers an API key can be for, which one is kept, and setting up what runs it (cli/apikey.ts)
 *   POST   /launcher/api-key                  { provider, key? }: keeps the key (never sent back) and sets up what runs it
 *   DELETE /launcher/api-key                  forgets the key
 *   POST   /launcher/api-key/install          sets up what runs it again, after a try that failed
 *   GET    /launcher/backups                  the weekly backup: on or off, how many are kept, the last one (cli/backups.ts)
 *   POST   /launcher/backups/on|off           turns it on (backing up now when one is due) or off
 *   POST   /launcher/backups/keep/:n          keeps the newest n
 *   GET    /launcher/updates                  this copy's version and what the last look for a newer one found (cli/updates.ts)
 *   POST   /launcher/updates/check            looks now; the answer says "checking" until the look is done
 *   POST   /launcher/updates/apply            updates and restarts Open Sourcebook (409 when it cannot, with why)
 *   POST   /launcher/updates/auto/on|off      turns Check for updates automatically on or off (cli/update-settings.ts)
 *
 * The same control server lets this computer's browser in (opener.ts): the web app's proxy asks it whether a code
 * someone opened is one the launcher made, and `opensourcebook open` asks it for a new code.
 *
 *   POST   /browser/code        { code, expiresAt }: a one-time code for /api/open
 *   POST   /browser/redeem      { code } -> 200 { ok: true } once for a right code, else 403
 */
import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import type { Device } from "./devices.ts";
import { DeviceStore } from "./devices.ts";
import { openDoor, type Door } from "./door.ts";
import type { OpenCodes, RunKeys } from "./opener.ts";
import type { SetupRow } from "./check.ts";
import { keepOf, MAX_KEEP, type BackupSchedule } from "./backups.ts";
import { UnknownAgent, UnknownChoice, type AgentSignIns } from "./signin.ts";
import { NotConfirmed, type AgentInstalls } from "./agent-install.ts";
import { BadKey, type ApiKeys } from "./apikey.ts";
import type { VoiceInstalls } from "./voice.ts";
import { CannotUpdate, type Updates } from "./updates.ts";
import { PairingCodes } from "./pairing.ts";
import { encodeQr, svgQr, terminalQr } from "./qr.ts";
import { writePrivate } from "./secrets.ts";

export const PHONE_FILE = "phone.json";
export const DEVICES_FILE = "devices.json";

/** Whether the person turned the phone on, as remembered. Off when never chosen. */
export function phoneChoice(home: string): boolean {
  const file = join(home, PHONE_FILE);
  if (!existsSync(file)) return false;
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { on?: unknown }).on === true;
  } catch {
    return false;
  }
}

export function rememberPhone(home: string, on: boolean): void {
  writePrivate(join(home, PHONE_FILE), `${JSON.stringify({ on }, null, 2)}\n`);
}

/**
 * This computer's address on the home network: a private IPv4 address of a network card, preferring Wi-Fi and
 * Ethernet over tunnels and virtual ones. Undefined when it has none (no network).
 */
export function homeAddress(interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()): string | undefined {
  const found: Array<{ name: string; address: string }> = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const i of list ?? []) {
      if (i.family !== "IPv4" || i.internal) continue;
      if (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) continue;
      found.push({ name, address: i.address });
    }
  }
  const rank = (name: string) => (/^(en|eth|wl)/.test(name) ? 0 : /^(utun|tun|tap|wg|bridge|docker|vmnet|veth|llw|awdl)/.test(name) ? 2 : 1);
  found.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  return found[0]?.address;
}

export interface PhoneOptions {
  home: string;
  /** The web app's port on 127.0.0.1. */
  webPort: number;
  /** The door's port on the network. */
  doorPort: number;
  /** The control server's port on 127.0.0.1. */
  controlPort: number;
  token: string;
  say: (line?: string) => void;
  /** Whether the terminal shows colour (the QR code is drawn black on white). */
  ansi: boolean;
  address?: () => string | undefined;
  /** Where the door listens: every address, unless a test says otherwise. */
  listenHost?: string;
  /** This run's keys: the door marks what it passes on with the door key. */
  keys?: RunKeys;
  /** The one-time codes that let this computer's browser in. */
  openCodes?: OpenCodes;
  /** The installs of voices that run on this computer, which the voice screen's button starts (cli/voice.ts). */
  voices?: VoiceInstalls;
  /** The agents' own sign-ins, which the setup screen's button starts (cli/signin.ts). */
  signIns?: AgentSignIns;
  /** The agents' own install lines, which the setup screen's and Settings' button runs (cli/agent-install.ts). */
  installs?: AgentInstalls;
  /** An API key the person pastes in, and setting up what runs it (cli/apikey.ts). */
  apiKeys?: ApiKeys;
  /** What this computer has and lacks, for first-time setup (cli/check.ts); read only. */
  check?: () => Promise<SetupRow[]>;
  /** The weekly backup into the library (cli/backups.ts), which Settings › Backups turns on and off. */
  backups?: BackupSchedule;
  /** Which version this copy is, a newer one, and "Update and restart" (cli/updates.ts), for Settings and the Update available button. */
  updates?: Updates;
  /** Opens a fresh opening address for `to` in this computer's browser, for a tab left from an earlier run (OpenGate). */
  reopen?: (to: string) => boolean;
}

/** A tab from an earlier run may ask for a fresh page at most this often. */
const REOPEN_EVERY_MS = 5_000;

export interface PhoneStatus {
  on: boolean;
  address?: string;
  code?: { url: string; expiresAt: string; svg: string };
  devices: Device[];
}

export class Phone {
  readonly store: DeviceStore;
  readonly codes = new PairingCodes();
  private door: Door | undefined;
  private control: Server | undefined;
  private current: { url: string; expiresAt: number } | undefined;
  private readonly o: PhoneOptions;
  private reopenedAt = 0;
  /** The control server's port, once it listens. */
  controlPort = 0;

  constructor(options: PhoneOptions) {
    this.o = options;
    this.store = new DeviceStore(join(options.home, DEVICES_FILE));
  }

  private address(): string | undefined {
    return (this.o.address ?? homeAddress)();
  }

  private base(): string | undefined {
    const ip = this.address();
    return ip ? `http://${ip}:${this.door?.port ?? this.o.doorPort}` : undefined;
  }

  get on(): boolean {
    return this.door !== undefined;
  }

  /** Starts the control server, and the door when the person turned the phone on. */
  async start(on: boolean): Promise<void> {
    this.control = await this.listenControl();
    if (on) await this.turnOn({ remember: false, show: true });
  }

  async turnOn({ remember = true, show = false }: { remember?: boolean; show?: boolean } = {}): Promise<PhoneStatus> {
    if (remember) rememberPhone(this.o.home, true);
    if (!this.door) {
      this.door = await openDoor({
        upstreamPort: this.o.webPort,
        port: this.o.doorPort,
        ...(this.o.listenHost ? { listenHost: this.o.listenHost } : {}),
        store: this.store,
        codes: this.codes,
        ...(this.o.keys ? { key: this.o.keys.door } : {}),
        onPaired: (device) => this.o.say(`  Paired ${device.name}. See paired devices with "npm run devices", or in Settings.`),
      });
      this.o.say(`  Open on your phone is on: phones on this network that you pair can use Open Sourcebook. Turn it off in Settings, or with "opensourcebook start --no-phone".`);
    }
    this.newCode();
    if (show) this.show();
    return this.status();
  }

  async turnOff(): Promise<PhoneStatus> {
    rememberPhone(this.o.home, false);
    this.codes.close();
    this.current = undefined;
    const door = this.door;
    this.door = undefined;
    if (door) {
      door.server.closeAllConnections();
      await door.close();
      this.o.say("  Open on your phone is off: Open Sourcebook listens on this computer only.");
    }
    return this.status();
  }

  newCode(): PhoneStatus {
    const base = this.base();
    if (!this.door || !base) return this.status();
    const { code, expiresAt } = this.codes.issue();
    this.current = { url: `${base}/pair#${code}`, expiresAt };
    return this.status();
  }

  /** Draws the open code in the terminal, with the address and what to do. */
  show(): void {
    const say = this.o.say;
    const base = this.base();
    if (!base) {
      say("  This computer is on no home network now, so a phone can't reach it. Join a Wi-Fi network and start Open Sourcebook again.");
      return;
    }
    if (!this.current || !this.codes.openUntil()) this.newCode();
    say();
    say("  Scan this with your phone's camera (same Wi-Fi as this computer):");
    for (const line of terminalQr(encodeQr(this.current!.url), this.o.ansi)) say(`  ${line}`);
    say(`  Open Sourcebook on your phone: ${base}`);
    say(`  The code works once, for ten minutes. For another device, choose Open on your phone in Settings.`);
    say(`  Plain HTTP on your home network: not encrypted, so use it on a network you trust.`);
  }

  status(): PhoneStatus {
    const until = this.codes.openUntil();
    const address = this.on ? this.base() : undefined;
    return {
      on: this.on,
      ...(address ? { address } : {}),
      ...(this.current && until ? { code: { url: this.current.url, expiresAt: new Date(until).toISOString(), svg: svgQr(encodeQr(this.current.url)) } } : {}),
      devices: this.store.list(),
    };
  }

  async stop(): Promise<void> {
    const door = this.door;
    this.door = undefined;
    door?.server.closeAllConnections();
    await Promise.all([door?.close(), new Promise<void>((resolve) => (this.control ? this.control.close(() => resolve()) : resolve()))]);
  }

  private listenControl(): Promise<Server> {
    const server = createServer((req, res) => void this.answer(req, res));
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: this.o.controlPort }, () => {
        const a = server.address();
        if (a && typeof a === "object") this.controlPort = a.port;
        resolve(server);
      });
    });
  }

  private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number, body: unknown) => {
      const text = JSON.stringify(body);
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(text) });
      res.end(text);
    };
    const host = (req.headers.host ?? "").toLowerCase();
    if (host !== `127.0.0.1:${this.controlPort}` && host !== `localhost:${this.controlPort}`) return reply(421, { error: "wrong_host", message: "This address is not this computer." });
    if (!sameToken(req.headers["x-phone-token"], this.o.token)) return reply(401, { error: "unauthorized", message: "The phone token is missing or wrong." });
    const path = (req.url ?? "/").split("?")[0]!;
    try {
      if (req.method === "GET" && path === "/phone") return reply(200, this.status());
      if (req.method === "POST" && path === "/phone/on") return reply(200, await this.turnOn());
      if (req.method === "POST" && path === "/phone/off") return reply(200, await this.turnOff());
      if (req.method === "POST" && path === "/phone/code") {
        if (!this.on) return reply(409, { error: "phone_off", message: "Turn Open on your phone on first." });
        return reply(200, this.newCode());
      }
      const opener = this.o.openCodes;
      if (req.method === "POST" && path === "/browser/code" && opener) {
        const { code, expiresAt } = opener.issue();
        return reply(200, { code, expiresAt: new Date(expiresAt).toISOString() });
      }
      if (req.method === "POST" && path === "/browser/reopen" && this.o.reopen) {
        const text = await readSmall(req, 2048);
        let to = "/";
        try {
          const asked = (JSON.parse(text ?? "{}") as { to?: unknown }).to;
          if (typeof asked === "string" && asked.startsWith("/") && !asked.startsWith("//") && !asked.includes("\\")) to = asked;
        } catch {
          // The home page.
        }
        if (Date.now() - this.reopenedAt < REOPEN_EVERY_MS) return reply(429, { error: "too_soon", message: "A fresh page was opened a moment ago; look for it among the browser's tabs." });
        this.reopenedAt = Date.now();
        return this.o.reopen(to) ? reply(200, { opened: true }) : reply(500, { error: "not_opened", message: "Open Sourcebook could not open the browser. Use its shortcut, or run \"opensourcebook open\"." });
      }
      if (req.method === "POST" && path === "/browser/redeem" && opener) {
        const text = await readSmall(req, 1024);
        let code: unknown;
        try {
          code = (JSON.parse(text ?? "") as { code?: unknown }).code;
        } catch {
          return reply(400, { error: "bad_request", message: "Send the code as JSON." });
        }
        return opener.redeem(code) ? reply(200, { ok: true }) : reply(403, { error: "wrong_code", message: "That address was used or has run out." });
      }
      // What this computer has and lacks, for first-time setup: asked fresh each time, changes nothing.
      if (req.method === "GET" && path === "/launcher/setup-check" && this.o.check) return reply(200, { rows: await this.o.check() });
      // A voice that runs on this computer, installed from the voice screen: its state, and a start.
      const voice = /^\/launcher\/voices\/([a-z0-9-]{1,40})(\/install)?$/.exec(path);
      const voices = this.o.voices;
      if (voice && voices) {
        const id = voice[1]!;
        if (!voices.has(id)) return reply(404, { error: "not_found", message: `"${id}" is not a voice that runs on this computer.` });
        if (req.method === "GET" && !voice[2]) return reply(200, { voice: id, ...voices.state(id) });
        if (req.method === "POST" && voice[2]) return reply(202, { voice: id, ...voices.start(id) });
      }
      // Signing in to an agent from the setup screen: where it stands, and a start of the agent's own sign-in.
      const signin = /^\/launcher\/agents\/([a-z0-9-]{1,40})\/sign-in$/.exec(path);
      const signIns = this.o.signIns;
      if (signin && signIns && (req.method === "GET" || req.method === "POST")) {
        try {
          if (req.method === "GET") return reply(200, await signIns.state(signin[1]!));
          // The way picked, when the agent offers several: `{ choice }`, one of the ids it offers.
          let choice: string | undefined;
          try {
            const asked = (JSON.parse((await readSmall(req, 1024)) ?? "") as { choice?: unknown }).choice;
            if (typeof asked === "string") choice = asked;
          } catch {
            // None picked.
          }
          const answer = await signIns.start(signin[1]!, choice);
          return reply(answer.state === "waiting" ? 202 : 200, answer);
        } catch (error) {
          if (error instanceof UnknownAgent) return reply(404, { error: "not_found", message: error.message });
          if (error instanceof UnknownChoice) return reply(400, { error: "bad_choice", message: error.message });
          throw error;
        }
      }
      // Installing an agent from the setup screen or Settings: where it stands, and a run of its own install line.
      const install = /^\/launcher\/agents\/([a-z0-9-]{1,40})\/install$/.exec(path);
      const installs = this.o.installs;
      if (install && installs && (req.method === "GET" || req.method === "POST")) {
        try {
          if (req.method === "GET") return reply(200, await installs.state(install[1]!));
          // The person's yes travels with the ask: `{ confirm: true, command }`, the exact line they were shown.
          let yes: string | undefined;
          try {
            const body = JSON.parse((await readSmall(req, 4096)) ?? "") as { confirm?: unknown; command?: unknown };
            if (body.confirm === true && typeof body.command === "string") yes = body.command;
          } catch {
            // No yes.
          }
          const answer = await installs.start(install[1]!, yes);
          return reply(answer.state === "installing" ? 202 : 200, answer);
        } catch (error) {
          if (error instanceof UnknownAgent) return reply(404, { error: "not_found", message: error.message });
          if (error instanceof NotConfirmed) return reply(400, { error: "not_confirmed", message: error.message });
          throw error;
        }
      }
      // An API key pasted into the app: which provider it is for (never the key), keeping or forgetting it, and setting up what runs it.
      const apiKeys = this.o.apiKeys;
      if (apiKeys && path === "/launcher/api-key") {
        if (req.method === "GET") return reply(200, await apiKeys.view());
        if (req.method === "DELETE") return reply(200, await apiKeys.remove());
        if (req.method === "POST") {
          const text = await readSmall(req, 4096);
          let body: unknown;
          try {
            body = JSON.parse(text ?? "");
          } catch {
            return reply(400, { error: "bad_request", message: "Send the key as JSON." });
          }
          try {
            return reply(200, await apiKeys.save(body));
          } catch (error) {
            if (error instanceof BadKey) return reply(400, { error: "bad_key", message: error.message });
            throw error;
          }
        }
      }
      if (apiKeys && path === "/launcher/api-key/install" && req.method === "POST") {
        await apiKeys.settle(true);
        return reply(202, await apiKeys.view());
      }
      // The weekly backup: its setting and the last one, and turning it on or off.
      const backups = this.o.backups;
      if (backups && path === "/launcher/backups" && req.method === "GET") return reply(200, backups.view());
      const backup = /^\/launcher\/backups\/(on|off|keep\/(\d{1,3}))$/.exec(path);
      if (backups && backup && req.method === "POST") {
        if (backup[2] === undefined) return reply(200, backups.set({ on: backup[1] === "on" }));
        const keep = keepOf(backup[2]);
        if (keep === undefined) return reply(400, { error: "bad_request", message: `Keep from 1 to ${MAX_KEEP} backups.` });
        return reply(200, backups.set({ keep }));
      }
      // Updates: what this copy is and what the last look found, a look now, and Update and restart.
      const updates = this.o.updates;
      if (updates && path === "/launcher/updates" && req.method === "GET") return reply(200, updates.view());
      if (updates && path === "/launcher/updates/check" && req.method === "POST") return reply(202, updates.startCheck());
      const auto = /^\/launcher\/updates\/auto\/(on|off)$/.exec(path);
      if (updates && auto && req.method === "POST") return reply(200, updates.setAuto(auto[1] === "on"));
      if (updates && path === "/launcher/updates/apply" && req.method === "POST") {
        try {
          return reply(202, updates.apply());
        } catch (error) {
          if (error instanceof CannotUpdate) return reply(409, { error: "cannot_update", message: error.message });
          throw error;
        }
      }
      const device = /^\/phone\/devices\/([0-9a-f]{1,32})$/.exec(path);
      if (req.method === "DELETE" && device) {
        if (!this.store.remove(device[1]!)) return reply(404, { error: "not_found", message: "No such device." });
        return reply(200, this.status());
      }
      return reply(404, { error: "not_found", message: "No such route." });
    } catch (error) {
      return reply(500, { error: "phone_failed", message: error instanceof Error ? error.message : String(error) });
    }
  }
}

function readSmall(req: IncomingMessage, limit: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > limit) {
        resolve(undefined);
        req.destroy();
      }
    });
    req.on("end", () => resolve(text));
    req.on("error", () => resolve(undefined));
  });
}

function sameToken(given: string | string[] | undefined, token: string): boolean {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
