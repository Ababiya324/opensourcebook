/** A draft whose agent already opened the page on designing from the idea, so its first beat is taken (test/design-page.test.ts tests the refusal). */
import { emptyMaking } from "../../src/making.ts";
import { emptyDraft, type Draft } from "../../src/tools.ts";

export const openedDraft = (): Draft => ({ ...emptyDraft(), made: { ...emptyMaking(), designPage: "read_skill" } });
