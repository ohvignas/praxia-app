// Builds the local Docling/MarkItDown runtime used by Electron packaging.
import { chmod, lstat, mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";

const desktopRoot = join(import.meta.dirname, "..");
const runtimeRoot = join(desktopRoot, "resources", "document-tools");
const pythonInstallRoot = join(runtimeRoot, "python-install");
const pythonRoot = join(runtimeRoot, "python");
const binRoot = join(runtimeRoot, "bin");
const doclingModelsRoot = join(runtimeRoot, "docling-models");
const pythonVersion = process.env.PRAXIA_DOCUMENT_RUNTIME_PYTHON ?? "3.12";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: process.env,
    ...options,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function capture(command, args) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: process.env,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

function requireCommand(command, installHint) {
  const result = spawnSync(command, ["--version"], { stdio: "ignore" });
  if (result.status !== 0) {
    console.error(`ERROR: ${command} is required to provision the document runtime.`);
    console.error(installHint);
    process.exit(1);
  }
}

async function writeExecutable(name, body) {
  const target = join(binRoot, name);
  await writeFile(target, body, "utf8");
  await chmod(target, 0o755);
}

async function findPythonInterpreter(root) {
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const versionRoot = join(root, entry.name);
    if (!entry.isDirectory()) continue;

    const candidates = [
      join(versionRoot, "bin", "python3.12"),
      join(versionRoot, "bin", "python3"),
      join(versionRoot, "bin", "python"),
    ];
    for (const candidate of candidates) {
      try {
        const stat = await lstat(candidate);
        if (stat.isFile() || stat.isSymbolicLink()) return candidate;
      } catch {
        // Continue with the next candidate.
      }
    }
  }
  throw new Error(`No Python interpreter found under ${root}`);
}

async function makeRelativePythonSymlink(interpreter) {
  const pythonLink = join(pythonRoot, "bin", "python");
  await rm(pythonLink, { force: true });
  await symlink(relative(join(pythonRoot, "bin"), interpreter), pythonLink);
}

async function main() {
  requireCommand("uv", "Install uv first, then rerun: https://docs.astral.sh/uv/");

  await rm(pythonRoot, { recursive: true, force: true });
  await rm(pythonInstallRoot, { recursive: true, force: true });
  await rm(doclingModelsRoot, { recursive: true, force: true });
  await mkdir(binRoot, { recursive: true });

  run("uv", [
    "python",
    "install",
    "--managed-python",
    "--install-dir",
    pythonInstallRoot,
    pythonVersion,
  ]);

  const interpreter = await findPythonInterpreter(pythonInstallRoot);

  run("uv", [
    "venv",
    "--relocatable",
    "--clear",
    "--python",
    interpreter,
    pythonRoot,
  ]);

  await makeRelativePythonSymlink(interpreter);

  const python = join(pythonRoot, "bin", "python");
  run("uv", [
    "pip",
    "install",
    "--python",
    python,
    "--link-mode",
    "copy",
    "docling",
    "markitdown[all]",
  ]);

  run(join(pythonRoot, "bin", "docling-tools"), [
    "models",
    "download",
    "--output-dir",
    doclingModelsRoot,
    "layout",
    "rapidocr",
  ]);

  await writeExecutable("docling", `#!/usr/bin/env bash
set -euo pipefail
DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ -d "$DIR/../docling-models" ]; then
  export DOCLING_ARTIFACTS_PATH="$DIR/../docling-models"
fi
export DOCLING_DEVICE="\${DOCLING_DEVICE:-cpu}"
exec "$DIR/../python/bin/docling" --device "$DOCLING_DEVICE" "$@"
`);

  await writeExecutable("markitdown", `#!/usr/bin/env bash
set -euo pipefail
DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec "$DIR/../python/bin/markitdown" "$@"
`);

  await writeExecutable("pdftotext", `#!/usr/bin/env bash
set -euo pipefail
if command -v pdftotext >/dev/null 2>&1; then
  exec pdftotext "$@"
fi
echo "pdftotext not found on PATH" >&2
exit 127
`);

  const frozen = capture("uv", ["pip", "freeze", "--python", python]);
  await writeFile(join(runtimeRoot, "requirements.lock"), frozen, "utf8");

  console.log(`Document runtime ready: ${runtimeRoot}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
