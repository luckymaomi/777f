import fs from "node:fs";
import vm from "node:vm";

import { resolveFromRoot } from "./paths.mjs";

function createBaseSandbox(overrides = {}) {
  const sandbox = {
    console,
    structuredClone,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Map,
    Set,
    Date,
    Math,
    JSON,
    RegExp,
    Array,
    Object,
    Number,
    String,
    Boolean,
    URLSearchParams,
    ...overrides
  };

  sandbox.window = sandbox.window || sandbox;
  sandbox.globalThis = sandbox;
  return sandbox;
}

export function createBrowserContext(overrides = {}) {
  const sandbox = createBaseSandbox(overrides);
  vm.createContext(sandbox);
  return sandbox;
}

export function runBrowserScript(relativePath, context, trailer = "") {
  const filename = resolveFromRoot(relativePath);
  const source = fs.readFileSync(filename, "utf8");
  return vm.runInContext(`${source}\n${trailer}`, context, { filename });
}

export function loadBrowserScripts(relativePaths, overrides = {}) {
  const context = createBrowserContext(overrides);
  relativePaths.forEach((relativePath) => {
    runBrowserScript(relativePath, context);
  });
  return context;
}

export function loadToolsData() {
  const context = createBrowserContext();
  runBrowserScript("tool/tools-data.js", context, "globalThis.__tools = tools;");
  return context.__tools;
}

