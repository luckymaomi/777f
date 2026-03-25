import { describe, expect, it } from "vitest";

import { walkFiles } from "../helpers/fs-collect.mjs";
import { collectScriptReferences } from "../helpers/html.mjs";
import { resolveFromRoot } from "../helpers/paths.mjs";
import { assertJavaScriptSyntax } from "../helpers/syntax.mjs";

describe("all tool JavaScript files", () => {
  const htmlFiles = [
    resolveFromRoot("tool", "index.html"),
    ...walkFiles(resolveFromRoot("tool", "app"), [".html"])
  ];

  const modeByScriptPath = new Map();
  htmlFiles.forEach((htmlFilePath) => {
    collectScriptReferences(htmlFilePath).forEach((item) => {
      modeByScriptPath.set(item.path, item.type);
    });
  });

  const scriptFiles = [
    resolveFromRoot("tool", "tools-data.js"),
    resolveFromRoot("tool", "tools-render.js"),
    ...walkFiles(resolveFromRoot("tool", "app"), [".js"])
  ];

  it("have valid syntax", () => {
    scriptFiles.forEach((scriptFilePath) => {
      expect(() => {
        assertJavaScriptSyntax(scriptFilePath, modeByScriptPath.get(scriptFilePath) || "auto");
      }, `invalid JavaScript syntax: ${scriptFilePath}`).not.toThrow();
    });
  });
});

