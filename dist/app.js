#!/usr/bin/env node
import {
  main
} from "./chunk-QZHSQ5HG.js";
import "./chunk-NIB22BW4.js";
import "./chunk-O6ZZA6O2.js";
import "./chunk-P253EVBX.js";
import "./chunk-CHXME3VB.js";
import "./chunk-3GANE45I.js";
import "./chunk-CJM6UDEI.js";
import "./chunk-E43JDYVF.js";
import "./chunk-ATAGVRHD.js";
import {
  colorEnabled,
  style
} from "./chunk-45BDD3Y3.js";
import "./chunk-5ZWVM3IA.js";
import "./chunk-YL4AI5AN.js";

// src/cli/app.tsx
var args = process.argv.slice(2);
function fail(error) {
  const color = colorEnabled(process.stderr);
  console.error(color ? `${style.red("\u2716", process.stderr)} ${style.bold("maverick:", process.stderr)} ${error.message}` : `maverick: ${error.message}`);
  if (color && /unknown command/.test(error.message)) console.error(style.gray("  Run maverick help to see every command, or maverick with no arguments for the launcher.", process.stderr));
  process.exitCode = 1;
}
async function launcher() {
  const [{ default: React }, { render }, { HomeScreen }, { projectSnapshot }] = await Promise.all([
    import("react"),
    import("ink"),
    import("./HomeScreen-G7GRD2QB.js"),
    import("./snapshot-7Z5HZSYI.js")
  ]);
  let chosen;
  const app = render(React.createElement(HomeScreen, { snapshot: await projectSnapshot(), onRun: (argv) => {
    chosen = argv;
  } }));
  await app.waitUntilExit();
  if (chosen) await main(chosen);
}
if (args.length === 0 && process.stdin.isTTY && process.stdout.isTTY && !process.env.CI) launcher().catch(fail);
else main(args).catch(fail);
