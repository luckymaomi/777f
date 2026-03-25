import fs from "node:fs";

import { describe, expect, it } from "vitest";

import { walkFiles } from "../helpers/fs-collect.mjs";
import { collectLocalAssetPaths } from "../helpers/html.mjs";
import { resolveFromRoot } from "../helpers/paths.mjs";

describe("all tool html pages", () => {
  const htmlFiles = [
    resolveFromRoot("tool", "index.html"),
    ...walkFiles(resolveFromRoot("tool", "app"), [".html"])
  ];

  it("reference existing local assets", () => {
    htmlFiles.forEach((htmlFilePath) => {
      const assetPaths = collectLocalAssetPaths(htmlFilePath);

      assetPaths.forEach((assetPath) => {
        expect(
          fs.existsSync(assetPath),
          `${htmlFilePath} references missing asset: ${assetPath}`
        ).toBe(true);
      });
    });
  });
});

