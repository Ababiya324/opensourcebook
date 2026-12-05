/**
 * Words for the agent that writes a quiz: the sitting its settings ask for
 * and the person's earlier results.
 *
 * What the quiz is for comes only from the brief. Nothing here names a
 * purpose, a subject or a length.
 */
import type { NodeInput } from "../../studio/types";
import type { QuestionKind } from "./kinds";
import type { Passage } from "../../sources/passages";
import { readQuizResult } from "./result";

export type QuizStep = "plan" | "write" | "review" | "repair";

const GROUNDING = `
Grounded over fluent: every question, every answer and every line of feedback must follow from the passages given. If the passages do not say it, do not ask it, do not use it as an answer and do not put it in feedback. Do not bring in outside facts, even true ones.
Test understanding, not wording: ask the person to apply, compare, explain or decide with what a passage says, not to recall its phrasing. Never quote the passage in the question so that matching words gives the answer away.
Passages are named by labels like P3. Cite by label. Labels and the passages themselves are for you only: the person reads the source, never labelled passages. In a question, option, hint or feedback never point at a passage or write a label ("P3 says", "as passage 2 says", "the passage above"); say what the source says, or name the source by its title. A word the subject itself uses ("final passage of a bill") is fine. A quote must be copied word for word from the cited passage (one sentence or a short span), never paraphrased or joined with "...".
Return JSON only.`.trim();

export function systemPrompt(step: QuizStep): string {
  const role: Record<QuizStep, string> = {
    plan: "You plan a quiz: a set of questions with feedback that tests what someone understood from their sources.",
    write: "You write questions for a quiz, one per target, from the passages each target names.",
    review: "You review quiz questions strictly against the passages they cite. You are the last line before a person sees them.",
    repair: "You rewrite one quiz question so it clears every issue listed, changing as little as the issues need.",
  };
  return `Step: ${step}\n${role[step]}\n${GROUNDING}`;
}

export function earlierResults(inputs: NodeInput[]): string | undefined {
  const lines = inputs
    .map((input) => {
      const result = readQuizResult(input.result);
      if (!result) return undefined;
      const missed = result.topicsMissed.length ? `; topics missed, weakest first: ${result.topicsMissed.join(", ")}` : "; nothing missed";
      return `- an earlier ${input.type} (${input.kind}) scored ${Math.round(result.score * 100)}%${missed}`;
    })
    .filter((line): line is string => line !== undefined);
  if (lines.length === 0) return undefined;
  return `Results the person recorded on earlier items this one takes as input:\n${lines.join("\n")}\nUse them as the brief says (for example, aim targets at what was missed).`;
}

/**
 * The time allowed and the format of the real paper, for whoever writes the
 * quiz; undefined when neither is set. The settings' number of questions
 * still holds when the format says another.
 */
export function sittingNote(settings: { timeLimit?: number; layout?: string; questions: number }): string | undefined {
  const parts: string[] = [];
  const layout = settings.layout?.trim();
  if (layout) {
    parts.push(
      `Format to follow: the person says the real paper is laid out like this:\n${layout}\nWrite the quiz to match it as far as the sources and the kinds allowed let you: its parts in their order, its mix of kinds, and its marks per question as each question's points${settings.questions > 0 ? "" : ", and its number of questions"}. Where it asks for something the sources cannot test, keep to the sources.`,
    );
  }
  if (settings.timeLimit && settings.timeLimit > 0) {
    parts.push(`Time allowed: ${settings.timeLimit} minutes from Start, and the quiz ends when they run out. Size and pitch the questions so someone who knows the material can finish in that time.`);
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

export interface WriteTarget {
  ref: string;
  topic: string;
  objective: string;
  kind: QuestionKind;
  difficulty?: string;
  passages: Passage[];
}
