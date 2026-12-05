/**
 * A service account that is out of credit (402) or whose key is refused
 * (401, 403) fails once, in plain words, naming only the service.
 */
import { describe, expect, it } from "vitest";
import { accountProblem, accountRefusal, isFinalProviderError } from "../src/net";

class ExampleProviderError extends Error {
  override readonly name = "ExampleProviderError";
  constructor(readonly status: number) {
    super(`Example request failed (${status})`);
  }
}

describe("account errors", () => {
  it("say what happened in plain words, naming only the service", () => {
    expect(accountProblem(new ExampleProviderError(402))).toBe("The Example account is out of credit, so no model could be called. Add credit or set another provider, then try again.");
    expect(accountProblem(new ExampleProviderError(401))).toBe("The Example key was refused, so no model could be called. Check the key, then try again.");
    expect(accountProblem(new ExampleProviderError(429))).toBeUndefined();
    expect([402, 401, 403, 429].map((status) => accountRefusal(new ExampleProviderError(status)))).toEqual(["outOfCredit", "keyRefused", "keyRefused", undefined]);
    expect(isFinalProviderError(new ExampleProviderError(403))).toBe(true);
    expect(isFinalProviderError(new ExampleProviderError(503))).toBe(false);
  });
});
