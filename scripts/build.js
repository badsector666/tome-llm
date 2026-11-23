/** Build the publishable dist/ package: three ESM bundles + a package manifest. Requires Bun at build time only. */
import { execFileSync } from "child_process";
import { mkdirSync, writeFileSync, copyFileSync, rmSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

// Windows can hold a lock on dist/ (editor watchers); overwriting the six known outputs is enough.
try { rmSync(dist, { recursive: true, force: true }); } catch (e) { if (e?.code !== "EBUSY" && e?.code !== "EPERM") throw e; }
mkdirSync(dist, { recursive: true });

const build = (entry, outfile) => {
  execFileSync("bun", ["build", entry, "--target=bun", "--format=esm", "--outfile=" + join(dist, outfile)], { cwd: root, stdio: "inherit" });
};

build("src/index.ts", "index.js");
build("src/core/index.ts", "core.js");
build("src/cli/main.ts", "cli.js");

// The source CLI already has a `bun` shebang; keep exactly one shebang on line 1.
const cliPath = join(dist, "cli.js");
const cli = readFileSync(cliPath, "utf8").replace(/^#![^\n]*\n(?:\/\/[^\n]*\n)?/, "");
writeFileSync(cliPath, "#!/usr/bin/env bun\n" + cli);

writeFileSync(join(dist, "package.json"), JSON.stringify({
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  type: "module",
  bin: { tome: "./cli.js" },
  exports: { ".": "./index.js", "./core": "./core.js" },
  engines: { bun: ">=1.0.0" },
  keywords: pkg.keywords,
  license: pkg.license,
  files: ["index.js", "core.js", "cli.js", "README.md", "LICENSE"],
}, null, 2) + "\n");

for (const f of ["README.md", "LICENSE"]) copyFileSync(join(root, f), join(dist, f));
console.log(`built dist/ (tome ${pkg.version})`);
