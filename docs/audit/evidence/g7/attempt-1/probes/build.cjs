// Bundles independent probes against the reviewed source.
// Usage: NODE_PATH=/tmp/diary-g7-qa/node_modules node build.cjs <entry.ts> <out.cjs>
const { buildSync } = require("esbuild");
const path = require("node:path");

const entry = process.argv[2];
const out = process.argv[3];
if (!entry || !out) {
  console.error("usage: node build.cjs entry.ts out.cjs");
  process.exit(2);
}
buildSync({
  absWorkingDir: "/tmp/diary-g7-qa",
  entryPoints: [path.resolve(entry)],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: path.resolve(out),
  sourcemap: "inline",
  alias: {
    obsidian: "/tmp/diary-g7-qa/test/stubs/obsidian.ts",
  },
  logLevel: "warning",
});
console.log("built", out);
