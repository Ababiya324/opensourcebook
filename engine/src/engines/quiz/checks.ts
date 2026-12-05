/**
 * The quiz's checks in code, for the maker that writes it (agent-maker.ts):
 * the kinds a quiz may use, a written question in the payload shape, and
 * every rule that needs no model (schema, each kind's own rules, citations
 * point at the item's passages and their quotes are in them, no duplicates).
 */
import type { EngineContext, NodeSource, ValidationIssue } from "../../studio/types";
import { PipelineError } from "../retry";
import type { QuizSettings } from "./definition";
import { createDefaultQuestionKinds } from "./default-kinds";
import { seededRandom, type QuestionKind, type QuestionKindRegistry } from "./kinds";
import { sourcePictures } from "./pictures";
import { learnerStrings, normalizeText, promptLabelLeaks, quoteInPassage, type Passage } from "../../sources/passages";
import type { WriteTarget } from "./prompts";
import { MAX_TIME_LIMIT, QUESTION_LIMITS, type QuizPayload, type QuizQuestion, type QuestionCite } from "./schema";

/** One planned question: what it tests and from which passages. */
export interface QuizTarget {
  topic: string;
  objective: string;
  kind: string;
  passageIds: string[];
  difficulty?: string;
}

export interface QuizBlueprint {
  title: string;
  targets: QuizTarget[];
  /** The fixed length asked for, 0 when the brief decided. */
  requested: number;
  /** Passages the planning prompt left out; those it showed were spread across the sources. */
  omittedPassages: number;
}

/** Prompts that share this many of their words count as the same question. */
const DUPLICATE_OVERLAP = 0.85;

export class QuizChecks {
  private readonly kinds: QuestionKindRegistry;

  constructor(options: { kinds?: QuestionKindRegistry } = {}) {
    this.kinds = options.kinds ?? createDefaultQuestionKinds();
  }

  /** Every rule that needs no model. */
  checkInCode(ctx: EngineContext<QuizSettings>, payload: QuizPayload, blueprint: QuizBlueprint, passages: Map<string, Passage>, pictures?: ReadonlySet<string>): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (!payload.title?.trim()) issues.push(error("$.title", "empty", "the quiz needs a title"));
    if (!(payload.passMark >= 0 && payload.passMark <= 1)) issues.push(error("$.passMark", "range", "passMark must be 0 to 1"));
    if (payload.timeLimit !== undefined && !(Number.isInteger(payload.timeLimit) && payload.timeLimit > 0 && payload.timeLimit <= MAX_TIME_LIMIT)) {
      issues.push(error("$.timeLimit", "range", `timeLimit must be a whole number of minutes from 1 to ${MAX_TIME_LIMIT}`));
    }
    if (payload.questions.length !== blueprint.targets.length) {
      issues.push(error("$.questions", "count", `expected ${blueprint.targets.length} questions, found ${payload.questions.length}`));
    }
    const allowed = new Set(ctx.node.settings.kinds);
    const seen: Array<{ position: number; words: Set<string>; key: string }> = [];

    payload.questions.forEach((question, position) => {
      const at = `questions[${position}]`;
      const kind = this.kinds.get(question.kind);
      if (!kind || !allowed.has(question.kind)) {
        issues.push(error(`${at}.kind`, "kind", `kind "${question.kind}" is not allowed here; use ${[...allowed].join(" or ")}`));
        return;
      }
      if (question.id !== `q${position + 1}`) issues.push(error(`${at}.id`, "id", `id must be q${position + 1}`));
      issues.push(...textIssues(question, at));
      issues.push(...leakIssues(question, at, [...passages.values()]));
      for (const problem of kind.check(question, pictures ? { pictures } : {})) issues.push(error(`${at}${problem.path}`, problem.code, problem.message));
      issues.push(...citeIssues(question.cites, at, passages));

      const key = normalizeText(`${question.prompt} ${question.display ?? ""}`);
      const words = wordSet(key);
      const earlier = seen.find((other) => other.key === key || overlap(other.words, words) >= DUPLICATE_OVERLAP);
      if (key && earlier) issues.push(error(`${at}.prompt`, "duplicate", `asks the same as questions[${earlier.position}]; test a different idea`));
      seen.push({ position, words, key });
    });

    if (blueprint.requested > 0 && blueprint.targets.length < blueprint.requested) {
      issues.push(warning("$.questions", "short", `${blueprint.requested} questions were asked for; the sources supported ${blueprint.targets.length}`));
    }
    if (blueprint.omittedPassages > 0) {
      issues.push(warning("$", "passages_omitted", `${blueprint.omittedPassages} passages were not shown to the planner; the ones it saw were taken evenly across the sources`));
    }
    return issues;
  }

  /**
   * A written question in the payload shape. Its options are shuffled with a
   * seed from the job, the position and the prompt: writers put the right
   * option first far more often than chance, and the order is fixed once the
   * quiz is stored.
   */
  toQuestion(raw: Record<string, unknown>, position: number, target: WriteTarget, passages: Map<string, Passage>, seed: string, arrange = true): QuizQuestion {
    const feedback = isRecord(raw.feedback) ? raw.feedback : {};
    const points = typeof raw.points === "number" && Number.isFinite(raw.points) && raw.points > 0 ? Math.min(raw.points, QUESTION_LIMITS.points) : 1;
    const display = str(raw.display);
    const byLabel = new Map([...passages.values()].map((passage) => [passage.label, passage]));
    const cites: QuestionCite[] = (Array.isArray(raw.cites) ? raw.cites : [])
      .filter(isRecord)
      .map((cite) => ({ passage: byLabel.get(str(cite.passage) ?? "") ?? passages.get(str(cite.passage) ?? ""), quote: str(cite.quote) ?? "" }))
      .filter((cite): cite is { passage: Passage; quote: string } => cite.passage !== undefined)
      .slice(0, QUESTION_LIMITS.cites)
      .map(({ passage, quote }) => toCite(passage, quote));
    const fields = target.kind.normalize(raw);
    const prompt = str(raw.prompt) ?? "";
    const arranged = (arrange ? target.kind.arrange?.({ ...fields, prompt } as QuizQuestion, seededRandom(`${seed}:${position}:${prompt}`)) : undefined) ?? {};
    return {
      ...fields,
      ...arranged,
      id: `q${position + 1}`,
      kind: target.kind.id,
      topic: str(raw.topic) ?? target.topic,
      prompt,
      ...(display ? { display } : {}),
      points,
      feedback: { correct: str(feedback.correct) ?? "", incorrect: str(feedback.incorrect) ?? "" },
      // With no usable citation, the target's passages stand in with no
      // quote, so validation asks for one rather than losing the link.
      cites: cites.length > 0 ? cites : target.passages.slice(0, QUESTION_LIMITS.cites).map((passage) => toCite(passage, "")),
    };
  }

  /**
   * The kinds this quiz may use: those its settings name that this engine
   * knows, without the kinds about a picture when its sources (given) hold
   * none.
   */
  allowedKinds(settings: QuizSettings, sources?: readonly NodeSource[]): QuestionKind[] {
    const known = settings.kinds.map((id) => this.kinds.get(id)).filter((kind): kind is QuestionKind => kind !== undefined);
    if (known.length === 0) throw new PipelineError("None of the quiz's question kinds is known to this engine.", "INVALID_SETTINGS");
    const kinds = sources && sourcePictures(sources).length === 0 ? known.filter((kind) => !kind.usesPicture) : known;
    if (kinds.length === 0) throw new PipelineError(`This quiz takes only questions about a picture (${known.map((kind) => kind.label.toLowerCase()).join(", ")}), and its sources have no pictures. Allow another kind of question or add a source with pictures.`, "INVALID_SETTINGS");
    return kinds;
  }

}


function textIssues(question: QuizQuestion, at: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const required: Array<[string, unknown, number]> = [
    ["topic", question.topic, QUESTION_LIMITS.topic],
    ["prompt", question.prompt, QUESTION_LIMITS.prompt],
    ["feedback.correct", question.feedback?.correct, QUESTION_LIMITS.feedback],
    ["feedback.incorrect", question.feedback?.incorrect, QUESTION_LIMITS.feedback],
  ];
  for (const [field, value, max] of required) {
    if (typeof value !== "string" || !value.trim()) issues.push(error(`${at}.${field}`, "empty", `${field} must be non-empty text`));
    else if (value.length > max) issues.push(error(`${at}.${field}`, "too_long", `${field} is at most ${max} characters`));
  }
  if (question.display !== undefined && (typeof question.display !== "string" || question.display.length > QUESTION_LIMITS.display)) {
    issues.push(error(`${at}.display`, "display", `display is text of at most ${QUESTION_LIMITS.display} characters`));
  }
  if (!(typeof question.points === "number" && question.points > 0 && question.points <= QUESTION_LIMITS.points)) {
    issues.push(error(`${at}.points`, "points", `points must be above 0 and at most ${QUESTION_LIMITS.points}`));
  }
  return issues;
}

/** Fields of a question no person reads as text. */
const NOT_SHOWN = new Set(["id", "kind", "cites", "answer", "input"]);

function leakIssues(question: QuizQuestion, at: string, passages: Passage[]): ValidationIssue[] {
  return learnerStrings(question, at, NOT_SHOWN).flatMap(({ path, text }) => {
    const leaks = promptLabelLeaks(text, passages);
    return leaks.length === 0
      ? []
      : [error(path, "names_prompt_label", `names ${leaks.map((term) => `"${term}"`).join(", ")}, words only the writer saw; the person reads the source, not labelled passages. Say what the source says instead`)];
  });
}

function citeIssues(cites: QuestionCite[] | undefined, at: string, passages: Map<string, Passage>): ValidationIssue[] {
  if (!Array.isArray(cites) || cites.length === 0) return [error(`${at}.cites`, "uncited", "every question cites the passage it tests")];
  const issues: ValidationIssue[] = [];
  if (cites.length > QUESTION_LIMITS.cites) issues.push(error(`${at}.cites`, "too_many", `at most ${QUESTION_LIMITS.cites} passages`));
  cites.forEach((cite, position) => {
    const path = `${at}.cites[${position}]`;
    const passage = passages.get(cite.passageId);
    if (!passage || passage.sourceId !== cite.sourceId) {
      issues.push(error(path, "unknown_passage", "cites a passage that is not in this item's sources"));
    } else if (!cite.quote?.trim()) {
      issues.push(error(`${path}.quote`, "no_quote", `quote the words of ${passage.label} this question tests`));
    } else if (cite.quote.length > QUESTION_LIMITS.quote) {
      issues.push(error(`${path}.quote`, "too_long", `a quote is at most ${QUESTION_LIMITS.quote} characters`));
    } else if (!quoteInPassage(cite.quote, passage)) {
      issues.push(error(`${path}.quote`, "quote_not_in_passage", `the quote is not word for word in ${passage.label}`));
    }
  });
  return issues;
}

function toCite(passage: Passage, quote: string): QuestionCite {
  return {
    passageId: passage.id,
    sourceId: passage.sourceId,
    ...(passage.chunkId ? { chunkId: passage.chunkId } : {}),
    ...(passage.locator ? { locator: passage.locator } : {}),
    quote,
  };
}

/** What later items are told this quiz covered. */
export function summarize(questions: QuizQuestion[]): string {
  const topics = [...new Set(questions.map((question) => question.topic).filter(Boolean))];
  const listed = topics.length > 4 ? `${topics.slice(0, 4).join(", ")} and ${topics.length - 4} more` : topics.join(", ");
  return `A quiz of ${questions.length} question${questions.length === 1 ? "" : "s"}${listed ? ` on ${listed}` : ""}.`;
}

function wordSet(text: string): Set<string> {
  return new Set(text.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0));
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function str(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function error(path: string, code: string, message: string): ValidationIssue {
  return { path, code, message, severity: "error" };
}

function warning(path: string, code: string, message: string): ValidationIssue {
  return { path, code, message, severity: "warning" };
}
