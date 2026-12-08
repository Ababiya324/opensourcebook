/**
 * A short report of an error, for a new issue on GitHub that the person opens in their own browser. It holds only
 * the app's version, the operating system's name, the agent's name and version, the error's code and, for a failure
 * about one agent (installing it, signing in to it), that agent's id: never a file
 * name, a source's title, a prompt, a path or any text the person or their sources wrote, so never the error's own
 * message, which can hold those. Open Sourcebook sends nothing itself.
 */
import { ApiError } from "../api/errors";
import type { Providers } from "../api/types";

export const REPORT_REPO = "Mikiyas-Meles-Assefa/opensourcebook";

export interface ErrorReport {
  version: string;
  os: string;
  agent: string;
  code: string;
  /** The agent a failure was about, by its id, when it was about one. */
  about?: string;
}

/**
 * A failure the app names itself, with no error from the engine behind it: a code it chose (`agent_install_offline`)
 * and the id of the agent it was about. Only these go in a report, never what the failing program said.
 */
export class Failure {
  constructor(
    readonly code: string,
    readonly agent?: string,
  ) {}
}

const UNKNOWN = "unknown";
/** A code is an identifier the engine or the app chose (`project_busy`); anything else is left out. */
const CODE = /^[a-z][a-z0-9_.-]{0,63}$/i;
const SAFE = /^[A-Za-z0-9 ._()+-]{1,40}$/;

/** Only the code of an error, with its status when it came from the engine: never its message. */
export function errorCode(error: unknown): string {
  if (error instanceof Failure) return CODE.test(error.code) ? error.code : UNKNOWN;
  if (error instanceof ApiError) {
    const code = CODE.test(error.code) ? error.code : UNKNOWN;
    return error.status ? `${code} (${error.status})` : code;
  }
  return "app_error";
}

/** The operating system's name only, from what the browser says; never the rest of what it says. */
export function osName(nav: { userAgent?: string; platform?: string } = typeof navigator === "undefined" ? {} : navigator): string {
  const said = `${nav.platform ?? ""} ${nav.userAgent ?? ""}`;
  if (/iPhone|iPad|iPod/i.test(said)) return "iOS";
  if (/Android/i.test(said)) return "Android";
  if (/Mac/i.test(said)) return "macOS";
  if (/Win/i.test(said)) return "Windows";
  if (/CrOS/i.test(said)) return "ChromeOS";
  if (/Linux/i.test(said)) return "Linux";
  return UNKNOWN;
}

/** The agent that answers a chat that picked none: its id and version, each kept only when it is a plain name. */
export function agentName(providers: Providers | undefined): string {
  const list = providers?.providers ?? [];
  const agent = list.find((p) => p.default && p.enabled) ?? list.find((p) => p.enabled && p.state === "ready");
  if (!agent || !SAFE.test(agent.id)) return "none";
  return agent.version && SAFE.test(agent.version) ? `${agent.id} ${agent.version}` : agent.id;
}

export function buildReport(input: { error: unknown; version?: string | undefined; providers?: Providers | undefined; nav?: { userAgent?: string; platform?: string } }): ErrorReport {
  const version = input.version && SAFE.test(input.version) ? input.version : UNKNOWN;
  const about = input.error instanceof Failure && input.error.agent && SAFE.test(input.error.agent) ? { about: input.error.agent } : {};
  return { version, os: osName(input.nav), agent: agentName(input.providers), code: errorCode(input.error), ...about };
}

/** The report as it will read on GitHub. */
export function reportBody(report: ErrorReport): string {
  return [
    "Open Sourcebook showed an error.",
    "",
    `- App version: ${report.version}`,
    `- Operating system: ${report.os}`,
    `- Agent: ${report.agent}`,
    `- Error code: ${report.code}`,
    ...(report.about ? [`- About agent: ${report.about}`] : []),
    "",
    "What I was doing (optional):",
    "",
  ].join("\n");
}

export function reportTitle(report: ErrorReport): string {
  return `Error: ${report.code}`;
}

/** A new issue, filled in with the report, for the person to read, change and send themselves. */
export function reportUrl(report: ErrorReport): string {
  const q = new URLSearchParams({ title: reportTitle(report), body: reportBody(report) });
  return `https://github.com/${REPORT_REPO}/issues/new?${q.toString()}`;
}
