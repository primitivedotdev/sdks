import { operationManifest } from "@primitivedotdev/api-core";
import { describe, expect, it } from "vitest";
import { flagForParameter } from "../../src/oclif/api-command.js";

describe("emails list --spam flag", () => {
  it("exposes spam query filter with exclude/only/include enum on listEmails", () => {
    const listEmails = operationManifest.find(
      (op) => op.operationId === "listEmails",
    );
    expect(listEmails).toBeDefined();

    const spamParam = listEmails?.queryParams.find(
      (param) => param.name === "spam",
    );
    expect(spamParam).toBeDefined();
    if (!spamParam) throw new Error("expected spam query parameter");
    expect(spamParam.enum).toEqual(["exclude", "only", "include"]);
    expect(spamParam.required).toBe(false);

    const flag = flagForParameter(spamParam) as { options?: readonly string[] };
    expect(flag.options).toEqual(["exclude", "only", "include"]);
  });
});
