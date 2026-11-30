// A table can take a look of its own beside its style's: no lines, ruled, a grid, striped, boxed or banded, each worked
// out from the style's palette so it fits every offered style.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { evaluate } from "../core/evaluate.ts";
import type { CompileContext, Resolved, Scene, Theme } from "../core/types.ts";
import { styleNames, themeFrom } from "../render/theme.ts";
import { contrast } from "../style/color.ts";
import { build, formatProblems } from "./build.ts";
import { TABLE_LOOKS, tableLook } from "./layout.ts";

const words = Array.from({ length: 60 }, (_, i) => ({ start: i * 0.5 }));
const ctxOf = (theme: Theme): CompileContext => ({ fps: 30, width: 1080, height: 1920, frames: 600, words, theme });
const find = (list: Resolved[], id: string): Resolved | undefined => {
  for (const r of list) {
    if (r.id === id) return r;
    const hit = find(r.children, id);
    if (hit) return hit;
  }
};
const drawn = (s: Scene, id: string) => !!find(evaluate(s, 40), id);
const offered = styleNames().filter((n) => JSON.parse(readFileSync(new URL(`../../styles/${n}.json`, import.meta.url), "utf8")).offered !== false);
const table = (look: string) => `@0\ngrid t cols=3 gap=40${look ? ` table=${look}` : ""}\n  text h1 "name"\n  text h2 "speed"\n  text h3 "cost"\n  text a1 "bike"\n  text a2 "20"\n  text a3 "low"\n  text b1 "car"\n  text b2 "90"\n  text b3 "high"\n  text c1 "train"\n  text c2 "150"\n  text c3 "mid"\n`;

test("each table look draws its own lines, stripes, band and frame", async () => {
  const theme = themeFrom(offered[0]!);
  const build1 = async (look: string) => {
    const r = await build(table(look), { ctx: ctxOf(theme) });
    assert.deepEqual(r.problems, [], `${look}: ${formatProblems(r.problems)}`);
    return r.scene!;
  };
  const plain = await build1("plain");
  assert.ok(!drawn(plain, "t.rule0") && !drawn(plain, "t.zebra2") && !drawn(plain, "t.col1"));
  const ruled = await build1("ruled");
  assert.ok(drawn(ruled, "t.rule0") && drawn(ruled, "t.rule1") && !drawn(ruled, "t.col1"));
  const grid = await build1("grid");
  assert.ok(drawn(grid, "t.col1") && drawn(grid, "t.col2") && drawn(grid, "t.rule2"));
  const striped = await build1("striped");
  assert.ok(drawn(striped, "t.rule0") && drawn(striped, "t.zebra2") && !drawn(striped, "t.rule1"));
  const boxed = await build1("boxed");
  assert.ok(drawn(boxed, "t.frame") && drawn(boxed, "t.col1"));
  const banded = await build1("banded");
  assert.ok(drawn(banded, "t.band") && drawn(banded, "t.rule1") && !drawn(banded, "t.col1"));
  // The band sits behind the header row, the frame round every row.
  const band = find(evaluate(banded, 40), "t.band")!.props;
  const h1 = find(evaluate(banded, 40), "h1")!.props;
  assert.ok(Math.abs((band.y as number) - (h1.y as number)) < 40, `band at ${band.y}, header at ${h1.y}`);
});

test("every look builds cleanly in every offered style, and its band and stripes keep the words readable", async () => {
  for (const name of offered) {
    const theme = themeFrom(name);
    for (const look of ["", ...TABLE_LOOKS]) {
      const r = await build(table(look), { ctx: ctxOf(theme) });
      assert.deepEqual(r.problems, [], `${name} ${look}: ${formatProblems(r.problems)}`);
    }
    const ink = theme.colors.ink!;
    for (const look of ["striped", "banded"]) {
      const t = tableLook(theme.design.elements.table, look, theme)!;
      const fill = look === "banded" ? t.band! : theme.colors[t.zebra] ?? t.zebra;
      assert.ok(contrast(ink, fill) >= 4.5, `${name} ${look}: ink on ${fill}`);
    }
  }
});

test("a look a table does not have is named with the ones it has", async () => {
  const r = await build(table("fancy"), { ctx: ctxOf(themeFrom(offered[0]!)) });
  assert.match(formatProblems(r.problems), /table=fancy is not a look a table has\. It takes plain, ruled, grid, striped, boxed, banded/);
});
