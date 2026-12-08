import type { EffortWeight, Mark, Provider, ProviderModel, Providers } from "../api/types";
import { t } from "../strings";

export type TurnKind = "chat" | "work";

/** One model in the chat's picker: a provider with one of its models, or with its own default. */
export interface Choice {
  pick: string;
  provider: Provider;
  /** The model, when the pick names one of the provider's listed models. */
  model?: ProviderModel;
  label: string;
}

/** In the person's list and turned on: on the picker's rail. */
export function onRail(p: Provider): boolean {
  return p.added && p.enabled;
}

/** Can answer the chat now: in the list, turned on, and ready. */
export function usable(p: Provider): boolean {
  return onRail(p) && p.state === "ready";
}

/** The dot beside a provider: ready, needs something (or can't tell whether it is signed in), or turned off. */
export function tone(p: Provider): "on" | "warn" | "off" {
  if (!p.enabled) return "off";
  return p.state === "ready" && !p.signInUnknown ? "on" : "warn";
}

/** One line on its state: the engine's, or, when it can't tell whether it is signed in, that in the app's own words. */
export function headlineOf(p: Provider): string {
  return p.signInUnknown ? t("providers.signInUnknown") : p.headline;
}

/** What to do about its state, when there is something to do: the engine's words, or the app's own for a sign-in it can't tell. */
export function detailOf(p: Provider): string | undefined {
  return p.signInUnknown ? t("providers.signInUnknownDetail", { label: p.label }) : p.detail;
}

/** One line on a provider's state, with what to do when there is something to do. */
export function said(p: Provider): string {
  const detail = detailOf(p);
  const headline = headlineOf(p).replace(/\.$/, "");
  return detail ? `${headline}. ${detail}` : headline;
}

/** Who made a choice's model, with their logo, when its provider says. */
export function makerOf(c: Choice): { label: string; mark: Mark } | undefined {
  const id = c.model?.maker;
  return id && c.provider.makers && Object.hasOwn(c.provider.makers, id) ? c.provider.makers[id] : undefined;
}

/** A choice's logo: its model's maker's, else its provider's. */
export function choiceMark(c: Choice): Mark | undefined {
  return makerOf(c)?.mark ?? c.provider.mark;
}

/** The model a provider uses when none of its own is picked, as it lists it. */
function defaultModel(p: Provider, turnKind: TurnKind = "chat"): ProviderModel | undefined {
  const own = (turnKind === "work" ? (p.workDefaultModel ?? p.defaultModel) : p.defaultModel)?.toLowerCase();
  return own ? p.models.find((m) => m.id.toLowerCase() === own || m.label.toLowerCase() === own) : undefined;
}

/**
 * What a provider offers the picker: the models shown in Settings,
 * or its own default when it lists none or every one is hidden. A provider
 * that can't answer now offers nothing.
 */
export function choices(p: Provider): Choice[] {
  if (!usable(p)) return [];
  const models = p.models.filter((m) => m.shown).map((m) => ({ pick: m.pick, provider: p, model: m, label: m.label }));
  if (models.length > 0) return models;
  return [{ pick: p.pick, provider: p, label: p.defaultModel ?? t("providers.defaultModel") }];
}

/**
 * Who runs a turn, as the picker shows it: the explicit pick, else the default
 * provider for that turn kind (the connector's own agent when it is on, else
 * the first that can answer). A provider picked with its own default shows as
 * that model.
 */
export function shownChoice(providers: Provider[], picked: string | undefined, turnKind: TurnKind = "chat"): Choice | undefined {
  for (const p of providers) {
    const model = p.models.find((m) => m.pick === picked);
    if (model) return { pick: model.pick, provider: p, model, label: model.label };
  }
  const p =
    providers.find((x) => x.pick === picked) ??
    (turnKind === "work" ? providers.find((x) => x.workDefault && onRail(x)) : undefined) ??
    providers.find((x) => x.default && onRail(x)) ??
    providers.find(usable);
  if (!p) return undefined;
  const own = defaultModel(p, turnKind);
  const fallbackName = turnKind === "work" ? (p.workDefaultModel ?? p.defaultModel) : p.defaultModel;
  return own ? { pick: own.pick, provider: p, model: own, label: own.label } : { pick: p.pick, provider: p, label: fallbackName ?? p.label };
}

/** The effort shown for a provider: the picked one, when the provider takes it, else its default for that turn kind. */
export function shownEffort(
  p: Provider,
  picked: string | undefined,
  turnKind: TurnKind = "chat",
): { id: string; label: string; weight?: EffortWeight } | undefined {
  const fallback = turnKind === "work" ? (p.workDefaultEffort ?? p.defaultEffort) : p.defaultEffort;
  return p.efforts.find((e) => e.id === picked) ?? p.efforts.find((e) => e.id === fallback);
}

/**
 * Rough time and plan usage for longer work, driven purely by generic adapter
 * metadata (`model.tier` and `effort.weight`); never names a provider or model
 * and never shows dollar prices.
 */
export function workGuidance(
  provider: Provider | undefined,
  model: ProviderModel | undefined,
  effort: { id: string; label: string; weight?: EffortWeight } | undefined,
): string | undefined {
  if (!provider) return undefined;
  const tier = model?.tier;
  const weight = effort?.weight;
  if (tier === "fast") {
    return weight === "high" || weight === "max"
      ? t("providers.fastHigh")
      : t("providers.fast");
  }
  if (tier === "balanced") {
    if (weight === "max") return t("providers.balancedMax");
    if (weight === "high") return t("providers.balancedHigh");
    return t("providers.balanced");
  }
  if (tier === "strong") {
    return weight === "high" || weight === "max"
      ? t("providers.strongHigh")
      : t("providers.strong");
  }
  if (weight === "max") return t("providers.max");
  if (weight === "high") return t("providers.high");
  if (weight === "light") return t("providers.light");
  return t("providers.other");
}

/** Where the last agent, model and effort the person picked in any chat is kept (`agent_picks`). Never a default. */
export const LAST_CHAT_PICK = "chat.last";

/** A chat's pick and effort as the agent, model and effort they name, to keep as the last pick; undefined when the pick names no provider here. */
export function pickToKeep(providers: Providers, pick: string, effort: string | undefined): { agent: string; model: string | null; effort: string | null } | undefined {
  const c = shownChoice(providers.providers, pick, "chat");
  if (!c || (c.pick !== pick && c.provider.pick !== pick)) return undefined;
  const takes = effort && c.provider.efforts.some((e) => e.id === effort) ? effort : null;
  // A provider picked with its own default model keeps no model: whatever it defaults to then.
  return { agent: c.provider.id, model: c.provider.pick === pick ? null : (c.model?.id ?? null), effort: takes };
}

/** The pick the chat's picker shows for a chat: its own, else the default, else whoever the app falls back to. */
export function chatShownPick(providers: Providers, picked: string | undefined): string | undefined {
  return shownChoice(providers.providers.filter(onRail), picked ?? chatDefault(providers).pick, "chat")?.pick;
}

/**
 * What a new chat starts on. With a default for the chat set in Settings, nothing here: the default answers, as in
 * any chat that never picked. Without one, the last agent, model and effort the person picked in any chat, when
 * that agent can answer now and still shows that model; else nothing, and the app picks as it always has.
 */
export function newChatStart(providers: Providers | undefined): { pick?: string; effort?: string } {
  if (!providers || providers.picks?.chat?.agent) return {};
  const last = providers.picks?.[LAST_CHAT_PICK];
  const p = last?.agent ? providers.providers.find((x) => x.id === last.agent) : undefined;
  if (!p || !usable(p)) return {};
  const model = last!.model ? p.models.find((m) => m.id === last!.model) : undefined;
  if (last!.model && !model?.shown) return {};
  const effort = last!.effort && p.efforts.some((e) => e.id === last!.effort) ? last!.effort : undefined;
  return { pick: model?.pick ?? p.pick, ...(effort ? { effort } : {}) };
}

/** The chat's default from Settings, as a provider pick: what a chat that never picked is answered by. */
export function chatDefault(providers: Providers): { pick?: string; effort?: string } {
  const own = providers.picks?.chat;
  const p = own?.agent ? providers.providers.find((x) => x.id === own.agent) : undefined;
  if (!p) return {};
  const model = own!.model ? p.models.find((m) => m.id === own!.model) : undefined;
  return { pick: model?.pick ?? p.pick, ...(own!.effort ? { effort: own!.effort } : {}) };
}
