/**
 * The make skill: one thing asked for on its own opens its make sheet filled
 * in, and a follow-up about something made in this chat opens the sheet for
 * a remake with the change (making/direct.ts); the person's agent does it
 * with the make_item and remake_item tools. It takes one command per format
 * that can be made now, by the format's own id, with its label and few words
 * from the format's descriptor: a new format is a new command with no change
 * here.
 */
import type { ChatSkill } from "../skills";

export function createMakeSkill(): ChatSkill {
  return {
    id: "make",
    label: "make",
    about: "Opens the make sheet for one thing from the sources (a video, a quiz, ...), filled in, with no plan to approve; and opens it to remake something made in this chat with a change.",
    commandsFor(registry) {
      // A format that cannot be made here now for a reason the person can fix keeps its command, which says that reason.
      return registry.views().flatMap((view) => {
        if (!view.ready && !view.problem) return [];
        return [{ word: view.id, title: view.label, group: "make" as const, label: view.singular ?? view.label, about: view.problem ?? view.blurb ?? view.about ?? `Makes one ${view.label} now.`, format: view.id }];
      });
    },
  };
}
