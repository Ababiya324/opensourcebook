/** The agents this connector can run. A new agent is one adapter registered here; nothing else names one. */
import { antigravityAdapter } from "./antigravity.ts";
import { claudeAdapter } from "./claude.ts";
import { codexAdapter } from "./codex.ts";
import { cursorAdapter } from "./cursor.ts";
import { copilotAdapter } from "./copilot.ts";
import { geminiAdapter } from "./gemini.ts";
import { openCodeAdapter } from "./opencode.ts";
import { qwenAdapter } from "./qwen.ts";
import { vibeAdapter } from "./vibe.ts";
import { apiKeyAdapter } from "./apikey.ts";
import type { AgentAdapter } from "./types.ts";

export class AgentRegistry {
  private readonly agents = new Map<string, AgentAdapter>();

  register(agent: AgentAdapter): this {
    if (this.agents.has(agent.id)) throw new Error(`Agent "${agent.id}" is already registered.`);
    this.agents.set(agent.id, agent);
    return this;
  }

  get(id: string): AgentAdapter | undefined {
    return this.agents.get(id);
  }

  list(): AgentAdapter[] {
    return [...this.agents.values()];
  }
}

/**
 * API keys the person gave the connector, each for the agents of that provider.
 * Never a subscription login: those stay with each agent, which signs in to them itself.
 */
export interface AgentKeys {
  anthropic?: string;
  openai?: string;
  /** A Gemini API key, for Google's agent in the box. */
  google?: string;
}

/** Where each agent's program is, by its id, when not on the PATH under its usual name. */
export type AgentBins = Partial<Record<string, string>>;

/** Settings that change how an agent runs here, read from the connector's environment. */
export interface AgentSettings {
  /**
   * Keep each Claude Code turn's own session: its project folder stays and the turn's result carries the session id,
   * so the agent can be asked about work it finished afterwards. Testing and diagnosis only
   * (`OPENSOURCEBOOK_KEEP_AGENT_SESSIONS=1`).
   */
  keepSessions?: boolean;
  /** The folder the launcher keeps a pasted API key and its OpenCode in (`OPENSOURCEBOOK_KEY_HOME`, `./apikey.ts`). */
  keyHome?: string;
}

/** Each agent this connector can run, made with where its program is and the API keys the person gave. */
const DEFAULT_AGENTS: Array<(bin: { bin?: string }, keys: AgentKeys, settings: AgentSettings) => AgentAdapter> = [
  (bin, keys, settings) => claudeAdapter({ ...bin, ...(keys.anthropic ? { apiKey: keys.anthropic } : {}), ...(settings.keepSessions ? { keepSessions: true } : {}) }),
  (bin, keys) => codexAdapter({ ...bin, ...(keys.openai ? { apiKey: keys.openai } : {}) }),
  (bin) => openCodeAdapter(bin),
  (bin, keys) => antigravityAdapter({ ...bin, ...(keys.google ? { apiKey: keys.google } : {}) }),
  (bin) => cursorAdapter(bin),
  (bin) => copilotAdapter(bin),
  (bin) => geminiAdapter(bin),
  (bin) => qwenAdapter(bin),
  (bin) => vibeAdapter(bin),
  (bin, _keys, settings) => apiKeyAdapter({ ...bin, ...(settings.keyHome ? { home: settings.keyHome } : {}) }),
];

export function createDefaultAgents(bins: AgentBins = {}, keys: AgentKeys = {}, settings: AgentSettings = {}): AgentRegistry {
  const registry = new AgentRegistry();
  for (const make of DEFAULT_AGENTS) {
    const id = make({}, {}, {}).id;
    registry.register(make(bins[id] ? { bin: bins[id] } : {}, keys, settings));
  }
  return registry;
}

/** Where each agent's program is, from `<ID>_BIN` in the environment (`CLAUDE_BIN`, `CODEX_BIN`, …): one per registered agent. */
export function agentBins(env: NodeJS.ProcessEnv): AgentBins {
  const ids = createDefaultAgents().list().map((agent) => agent.id);
  return Object.fromEntries(ids.flatMap((id) => {
    const bin = env[`${id.toUpperCase()}_BIN`]?.trim();
    return bin ? [[id, bin]] : [];
  }));
}
