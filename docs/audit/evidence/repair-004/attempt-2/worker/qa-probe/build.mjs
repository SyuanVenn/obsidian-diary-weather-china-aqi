import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const repo = "/tmp/diary-repair004-w2";
const require = createRequire(repo + "/package.json");
const esbuild = require("esbuild");
const ev = "/tmp/diary-repair004-w2-evidence/qa-probe";
const template = await readFile("/tmp/diary-repair004-qa-evidence/probe-src/probe-template.ts", "utf8");
const source = template.replaceAll("__ROOT__", repo).replaceAll("__VARIANT__", "w2-fixed");
await writeFile(ev + "/entry.ts", source);
await esbuild.build({
  absWorkingDir: repo,
  entryPoints: [ev + "/entry.ts"],
  outfile: ev + "/probe.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  sourcemap: "inline",
  nodePaths: [repo + "/node_modules"],
  alias: { obsidian: repo + "/test/stubs/obsidian.ts" },
  logLevel: "warning",
});
console.log("built probe");
