import { describe, expect, it } from "vitest";

import { walkFiles } from "../helpers/fs-collect.mjs";
import { resolveFromRoot } from "../helpers/paths.mjs";
import { assertPythonSyntax } from "../helpers/syntax.mjs";

describe("all tool Python files", () => {
  const pythonFiles = walkFiles(resolveFromRoot("tool", "app"), [".py"]);

  it("have valid syntax", () => {
    expect(() => assertPythonSyntax(pythonFiles)).not.toThrow();
  });
});
