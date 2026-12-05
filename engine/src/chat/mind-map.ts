/**
 * The mind map skill: the main ideas of the person's sources, or of one
 * topic in them, laid out as a map of how they connect, each idea cited at
 * the spot that says it (a mindmap block, blocks.ts). The map is part of
 * the chat's reply: it is drawn where the person asked for it and tapping
 * an idea opens its passages, as any cite does.
 *
 * The person's agent is told how (agent/prompt.ts) and writes the block
 * with its reply tool.
 */
import type { ChatSkill } from "./skills";

/** How to draw a mind map, said once for every writer. */
export const MIND_MAP_GUIDE = `Reply with one short paragraph first: what the map shows and the one connection most worth seeing. Then one mind-map block of the main ideas the sources treat and how they connect: the central idea first, then the ideas that matter most around it (usually 6 to 12, never a node for a small detail), each named in a few words with one sentence of detail and a cite at the spot that says it. Link ideas the sources connect, with the connection in a few words read from one to the other ("causes", "is part of", "is measured by"); a connection the sources do not make is not drawn. Every idea links to the map, through others if need be.`;

export function createMindMapSkill(): ChatSkill {
  return {
    id: "mindMap",
    label: "mind map",
    command: "mindmap",
    title: "Map the ideas",
    group: "chat",
    action: "Map the ideas",
    chatOnly: true,
    about: "Lays out the main ideas in your sources and how they connect, as a map you can tap: each idea opens the spot in your sources that says it.",
  };
}
