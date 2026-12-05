/**
 * What the planner model is told. The plan model (stages, items, branches,
 * edges) is described in general terms only. Which formats exist, their
 * settings, what their results report, which condition kinds a branch
 * may use and which kinds of link join items are read from the registries
 * at run time (`catalog`), so nothing here names a format, a condition kind,
 * a link kind, a subject or a plan shape.
 */
import type { ConditionRegistry } from "../../studio/conditions";
import { createDefaultEdgeKinds, type EdgeKindRegistry } from "../../studio/edge-kinds";
import type { FormatRegistry } from "../../studio/registry";
import type { SettingField, SettingOption } from "../../studio/types";
import { formatLine } from "../about-opensourcebook";

/**
 * How a plan is written down, for the person's agent that plans. Only the shape and the contract live here: what a
 * plan is made of, where labels go, what may be used. How to think about a
 * plan (who the person is, how big, which shape, how long, how to write a
 * brief) is the planner's skill (skills/planner, `plannerGuide`), read on
 * every turn by every planner, so there is one truth.
 */
export const PLAN_RULES = `How a plan is written down:
- Stages run one after another. Items in the same stage sit side by side: they cannot assume each other, and two may cover the same thing from different angles on purpose. An item may assume everything in earlier stages.
- A branch is an item that runs only when a condition on an earlier item's result holds. Its parent must be in an earlier stage.
- An item may be linked to earlier items by the kinds of link you are given: building on them, or reading them as inputs (their output and the result the person recorded). Use a listed kind; another kind of input may be named by a short word in lower_snake_case.
- Each item has one format from the list you are given, a title, a brief, settings from that format's own settings, and its sources: whole, or a run of passages.
- Every brief starts with one short plain sentence the person reads on the plan card: what this item does for them, and why it is this shape. The rest of the brief is for the item's maker.
- Write each brief in its own format's terms, as the format's description says it is. Never make an item material for something Open Sourcebook can't make (a script to record, narration to read out, slides for another tool).
- Source labels (S1) and passage numbers go only in the "sources" field. Never put them in a brief, a title or your reply: the item's maker and the person never see them.
- Use only the formats listed as able to be made now, and only the settings, condition kinds and sources you are given. If the person asks for something Open Sourcebook cannot make now, say so plainly in a sentence, as "Open Sourcebook can't make <it> yet" (never words like declared, registry or available), and plan what Open Sourcebook can make.
- No days, dates or schedule in a plan: the person goes through it at their own pace.
- Write titles, briefs and your reply in the language the person writes in.`;

/** The formats, condition kinds and link kinds the planner may use, read from the registries now. */
export function catalog(registry: FormatRegistry, conditions: ConditionRegistry, edgeKinds: EdgeKindRegistry = createDefaultEdgeKinds()): string {
  const notYet = registry.views().filter((format) => !format.ready).map(formatLine);
  const formats = registry.ready().map((id) => {
    const descriptor = registry.descriptor(id)!;
    const lines = [`- ${descriptor.id} ("${descriptor.label}")${descriptor.about ? `: ${descriptor.about}` : ""}`];
    const shown = descriptor.settings.filter((field) => !field.hidden);
    const notNow = unreadyOptions(registry, id);
    if (shown.length > 0) lines.push(`  settings: ${shown.map((field) => describeSetting(field, notNow)).join("; ")}`);
    lines.push(`  defaults: ${JSON.stringify(descriptor.defaults)}`);
    const parsedDefaults = registry.get(id)?.parseSettings(descriptor.defaults);
    const notices = parsedDefaults?.ok ? (registry.get(id)?.itemNotices?.(parsedDefaults.settings) ?? []) : [];
    if (notices.length) lines.push(`  what the person should know about it now: ${notices.join(" ")}`);
    if (descriptor.reports?.length) lines.push(`  its result reports: ${descriptor.reports.map((report) => `${report.metric} (${report.about})`).join(", ")}`);
    else lines.push("  its result reports no numbers");
    return lines.join("\n");
  });
  const kinds = conditions.describe().map((kind) => `- ${kind.kind}${kind.about ? `: ${kind.about}` : ""}${kind.example ? ` e.g. ${JSON.stringify(kind.example)}` : ""}`);
  const links = edgeKinds.list().map((kind) => `- ${kind.id}: ${kind.about}`);
  const declared = notYet.length ? `\n\nFormats Open Sourcebook can't make yet (never in a plan):\n${notYet.join("\n")}` : "";
  return `What Open Sourcebook can make on this computer now (facts read from its registries at the start of this turn; your guide is how to use them).\n\nFormats that can be made now, the only ones a plan may use:\n${formats.join("\n")}${declared}\n\nBranch conditions you may use:\n${kinds.join("\n")}\n\nKinds of link from an earlier item to a later one (said of the later item):\n${links.join("\n")}`;
}

function describeSetting(field: SettingField, notNow: (key: string, value: string) => string | undefined = () => undefined): string {
  const when = field.showWhen ? `, read only when ${field.showWhen.key} is ${field.showWhen.in.join(" or ")}` : "";
  const help = field.help || when ? ` (${field.help ?? ""}${field.help ? when : when.slice(2)})` : "";
  switch (field.kind) {
    case "choice":
      return `${field.key}${help}: one of ${field.options.map((option) => describeOption(option, notNow(field.key, option.value))).join(" | ")}`;
    case "choices":
      return `${field.key}${help}: a list of ${field.minItems ? `at least ${field.minItems} of ` : ""}${field.options.map((option) => describeOption(option)).join(" | ")}`;
    case "number":
      return `${field.key}: number${field.min !== undefined ? ` from ${field.min}` : ""}${field.max !== undefined ? ` to ${field.max}` : ""}${field.unit ? ` ${field.unit}` : ""}${help}${
        field.specialValues?.length ? `; ${field.specialValues.map((special) => `${special.value} means: ${special.description}`).join("; ")}` : ""
      }`;
    case "toggle":
      return `${field.key}: true or false${help}`;
    case "text":
      return `${field.key}: text${help}`;
    case "textList":
      return `${field.key}: list of text${help}`;
    case "agent":
      return `${field.key}: an agent and model pick ("agent", "agent:<provider>", or "agent:<provider>:<model>"), or leave open for default${help}`;
  }
}

/** An option as the planner writes it (its value), with what picking it does. */
function describeOption(option: SettingOption, notNow?: string): string {
  return `${option.value} (${option.description}${notNow ? ` Not ready on this computer now: ${notNow}.` : ""})`;
}

/**
 * Which picks of a format's choices cannot be made on this computer now (a
 * maker whose service is not running), from what the format last heard
 * (`itemIssues`), so the planner picks what will run.
 */
function unreadyOptions(registry: FormatRegistry, id: string): (key: string, value: string) => string | undefined {
  const definition = registry.get(id);
  const descriptor = registry.descriptor(id);
  if (!definition?.itemIssues || !descriptor) return () => undefined;
  return (key, value) => {
    if (value === "auto") return undefined;
    const parsed = definition.parseSettings({ ...descriptor.defaults, [key]: value });
    if (!parsed.ok) return undefined;
    const issues = definition.itemIssues!(parsed.settings);
    return issues.length ? issues.join("; ") : undefined;
  };
}
