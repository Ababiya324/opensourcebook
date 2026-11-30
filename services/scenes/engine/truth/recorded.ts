// Steps recorded from a real run in any language. The agent runs its own program (Python, C, Java, anything its shell
// can run), records each step it wants shown, and passes them in: the line about to run, every variable in reach
// then, the calls in progress and what was printed. They become the same events the JavaScript tracer makes, so the
// trace draws them the same way.
import { TRACE_LIMITS, type Frame, type TraceEvent } from "./tracer.ts";

const KEYS = ["line", "vars", "out", "stack", "returns"];
export const RECORDED_EXAMPLE = `steps=[{"line":1,"vars":{}},{"line":2,"vars":{"total":0}},{"line":3,"vars":{"total":3},"out":"3"}]`;

// A value reads as it was recorded: strings as written (so a run's own text, such as [3, 5, 2] or 'hi', shows as is),
// numbers and true/false as themselves, lists and records as a debugger prints them.
function shown(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === null) return "null";
  if (Array.isArray(v)) return `[${v.map(shown).join(", ")}]`;
  if (typeof v === "object") return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${shown(x)}`).join(", ")}}`;
  return String(v);
}

// A call reads as name(args), as the JavaScript tracer shows it; a bare name is a call with nothing passed.
function frameOf(text: string): Frame {
  const m = /^\s*([^()]+?)\s*\((.*)\)\s*$/.exec(text);
  return m ? { name: m[1]!, args: m[2]!, line: 0 } : { name: text.trim(), args: "", line: 0 };
}

export function recorded(raw: unknown, lineCount: number): TraceEvent[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error(`steps= is the list of steps recorded from your own run, one record per step, as in ${RECORDED_EXAMPLE}`);
  if (raw.length > TRACE_LIMITS.events) throw new Error(`a trace shows at most ${TRACE_LIMITS.events} recorded steps, not ${raw.length}; record a smaller input`);
  const events: TraceEvent[] = [];
  const output: string[] = [];
  raw.forEach((s, i) => {
    const n = i + 1;
    if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error(`recorded step ${n} must be a record such as {"line":2,"vars":{"total":0}}`);
    const step = s as Record<string, unknown>;
    for (const k of Object.keys(step)) if (!KEYS.includes(k)) throw new Error(`recorded step ${n} has "${k}"; a step takes ${KEYS.join(", ")}`);
    const line = step.line;
    if (!Number.isInteger(line) || (line as number) < 1 || (line as number) > lineCount) throw new Error(`recorded step ${n} needs line=, the line about to run, a whole number from 1 to ${lineCount}, not ${JSON.stringify(line)}`);
    const vars = step.vars ?? events.at(-1)?.vars.reduce<Record<string, string>>((o, v) => ({ ...o, [v.name]: v.value }), {}) ?? {};
    if (typeof vars !== "object" || vars === null || Array.isArray(vars)) throw new Error(`recorded step ${n}: vars is a record of every variable in reach and its value, such as {"total":8,"xs":"[3, 5, 2]"}`);
    const out = step.out === undefined ? [] : Array.isArray(step.out) ? step.out.map(shown) : shown(step.out).split("\n");
    output.push(...out);
    if (output.length > 200) throw new Error(`the recorded run printed more than 200 lines by step ${n}`);
    if (step.stack !== undefined && !Array.isArray(step.stack)) throw new Error(`recorded step ${n}: stack is the list of calls in progress, outermost first, such as ["total(xs=[3, 5, 2])"]`);
    const calls = ((step.stack as unknown[] | undefined) ?? []).map((f) => frameOf(shown(f))).filter((f) => f.name !== "program");
    events.push({
      type: step.returns === undefined ? "line" : "return",
      line: line as number,
      stack: [{ name: "program", args: "", line: 0 }, ...calls],
      vars: Object.entries(vars as Record<string, unknown>).map(([name, v]) => ({ name, value: shown(v) })),
      output: [...output],
      ...(step.returns === undefined ? {} : { returned: shown(step.returns) }),
    });
  });
  const last = events.at(-1)!;
  events.push({ type: "end", line: last.line, stack: [last.stack[0]!], vars: last.vars, output: [...output] });
  return events;
}
