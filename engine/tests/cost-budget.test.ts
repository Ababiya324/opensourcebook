/**
 * Plan budgets: Start refuses an over-budget plan, and each job is given
 * what the plan has left.
 */
import { describe, expect, it } from "vitest";
import { PlanNotRunnableError, PlanRunner } from "../src/studio/plan-runner";
import { FormatRegistry } from "../src/studio/registry";
import { createTestEngine } from "./support/engine-harness";
import { emptyLog, fakeDefinition } from "./support/fake-engine";

describe("plan budget", () => {
  async function planSetup(budgetUsd: number | undefined, estimates: number[]) {
    const registry = new FormatRegistry().register(fakeDefinition("byte", emptyLog()));
    const engine = createTestEngine({ registry });
    const { repos } = engine.deps;
    const project = await repos.projects.create({ ownerId: "owner", title: "P" });
    const { source } = await engine.deps.sources.add({ ownerId: "owner", projectId: project.id, text: "Text." });
    const plan = await repos.plans.create({ ownerId: "owner", projectId: project.id, ...(budgetUsd !== undefined ? { budgetUsd } : {}) });
    for (const [index, estCostUsd] of estimates.entries()) {
      const node = await repos.plans.addNode({ planId: plan.id, level: 0, ord: index, type: "byte", title: `Item ${index}`, estCostUsd });
      await repos.plans.setNodeSources(node.id, [{ sourceId: source.id }]);
    }
    await repos.plans.setStatus(plan.id, "approved");
    const queued: string[] = [];
    const runner = new PlanRunner({ repos, jobs: engine.deps.jobs, registry, schedule: async (id) => void queued.push(id) });
    return { engine, plan, runner, queued };
  }

  it("Start refuses a plan whose estimate is over its budget, and nothing is queued", async () => {
    const t = await planSetup(0.5, [0.3, 0.3]);
    await expect(t.runner.kickOff(t.plan.id)).rejects.toThrow(PlanNotRunnableError);
    await expect(t.runner.kickOff(t.plan.id)).rejects.toThrow(/estimated cost \$0\.60 is over the plan budget \$0\.50/);
    expect((await t.engine.deps.repos.plans.get(t.plan.id))!.status).toBe("approved");
    expect(t.queued).toEqual([]);
  });

  it("starts a plan within its budget and caps each job at what the plan has left", async () => {
    const t = await planSetup(0.5, [0.2, 0.2]);
    await t.runner.kickOff(t.plan.id);
    expect(t.queued).toHaveLength(2);
    const job = (await t.engine.deps.jobs.get(t.queued[0]))!;
    expect(job.input.budgetUSD).toBe(0.5);
  });

  it("starts a plan with no budget as before", async () => {
    const t = await planSetup(undefined, [100]);
    await t.runner.kickOff(t.plan.id);
    expect((await t.engine.deps.jobs.get(t.queued[0]))!.input.budgetUSD).toBeUndefined();
  });
});
