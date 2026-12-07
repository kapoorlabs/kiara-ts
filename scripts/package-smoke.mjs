// Packs the package, installs the tarball into a scratch consumer project, and
// verifies that both CommonJS require() and ESM import resolve and search
// correctly against the published artifact. Run after `npm run build`.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf-8",
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with exit code ${result.status}`,
    );
  }
  return result;
}

const workspace = mkdtempSync(join(tmpdir(), "kiara-package-smoke-"));

try {
  const pack = run("npm", ["pack", "--json", "--pack-destination", workspace], {
    cwd: root,
  });
  const packedJson = JSON.parse(pack.stdout);
  // npm < 11 returns an array; npm >= 11 returns an object keyed by package name.
  const packed = Array.isArray(packedJson) ? packedJson : Object.values(packedJson);
  const tarball = join(workspace, packed[0].filename);

  const consumer = join(workspace, "consumer");
  mkdirSync(consumer, { recursive: true });
  writeFileSync(
    join(consumer, "package.json"),
    `${JSON.stringify(
      { name: "kiara-package-smoke", private: true, version: "0.0.0" },
      null,
      2,
    )}\n`,
  );
  run("npm", ["install", tarball, "--no-audit", "--no-fund", "--loglevel", "error"], {
    cwd: consumer,
  });

  const installedDist = join(consumer, "node_modules", ...pkg.name.split("/"), "dist");
  if (
    !existsSync(join(installedDist, "index.js")) ||
    !existsSync(join(installedDist, "cjs", "index.js"))
  ) {
    throw new Error("Packed package is missing the ESM or CommonJS entry point");
  }

  const cjsRunner = join(consumer, "smoke.cjs");
  writeFileSync(
    cjsRunner,
    `const assert = require("node:assert");
const kiara = require("${pkg.name}");
const store = new kiara.Store(
  kiara.defineSchema([kiara.textField("title", { caseInsensitive: true })]),
);
store.loadRows([{ title: "Cast Away" }, { title: "Apollo 13" }]);
store.prepare();
const rows = store.search([
  kiara.createCondition({
    field: "title",
    operator: kiara.Operator.CONTAINS_EITHER,
    values: ["cast away"],
  }),
]);
assert.deepStrictEqual(
  rows.map((row) => row.title),
  ["Cast Away"],
);
console.log("cjs smoke ok");
`,
  );

  const esmRunner = join(consumer, "smoke.mjs");
  writeFileSync(
    esmRunner,
    `import assert from "node:assert";
import {
  Store,
  defineSchema,
  textField,
  createCondition,
  Operator,
} from "${pkg.name}";
const store = new Store(defineSchema([textField("title", { caseInsensitive: true })]));
store.loadRows([{ title: "Cast Away" }, { title: "Apollo 13" }]);
store.prepare();
const rows = store.search([
  createCondition({
    field: "title",
    operator: Operator.CONTAINS_EITHER,
    values: ["apollo 13"],
  }),
]);
assert.deepStrictEqual(
  rows.map((row) => row.title),
  ["Apollo 13"],
);
console.log("esm smoke ok");
`,
  );

  run("node", [cjsRunner], { cwd: consumer });
  run("node", [esmRunner], { cwd: consumer });
  console.log(
    "Package smoke passed: CommonJS require() and ESM import both resolve and search correctly.",
  );
} finally {
  rmSync(workspace, { recursive: true, force: true });
}