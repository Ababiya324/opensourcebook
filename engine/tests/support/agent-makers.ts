/**
 * Flashcards and a quiz made by the person's agent, for tests that need the
 * two shapes makeable but never run them: the connector is never asked.
 */
import { AgentWork } from "../../src/chat/agent/work";
import { createAgentFlashcardsMaker } from "../../src/engines/flashcards/agent-maker";
import { createAgentQuizMaker } from "../../src/engines/quiz/agent-maker";
import type { DefaultRegistryOptions } from "../../src/studio/default-registry";

export function agentMakers(): Required<Pick<DefaultRegistryOptions, "flashcards" | "quiz">> {
  const work = new AgentWork({ url: "http://127.0.0.1:8650", token: "connector-token", agent: "claude", timeoutMs: 60_000 }, async () => new Response(null, { status: 404 }));
  return { flashcards: { makers: [createAgentFlashcardsMaker({ work })] }, quiz: { makers: [createAgentQuizMaker({ work })] } };
}
