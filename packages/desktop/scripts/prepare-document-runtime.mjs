// Stages Docling/MarkItDown runtime into dist-runtime/document-tools for Electron packaging.
import { cp, mkdir, readlink, readdir, rm, stat, symlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const REJECT_SEGMENT_PATTERNS = [
  /^\.env$/,
  /^__pycache__$/,
  /^\.git$/,
  /^cache$/,
  /^node_modules$/,
];

const REJECT_PATH_PATTERNS = [
  /\.pyc$/,
  /^tests?\//,
  /^test_/,
  /\.egg-info$/,
  /^\.DS_Store$/,
  /\.tmp$/,
  /\.log$/,
];

export function shouldCopyDocumentRuntimePath(relativePath) {
  const segments = relativePath.replace(/\\/g, "/").split("/");
  for (const segment of segments) {
    for (const pattern of REJECT_SEGMENT_PATTERNS) {
      if (pattern.test(segment)) return false;
    }
  }
  for (const pattern of REJECT_PATH_PATTERNS) {
    if (pattern.test(relativePath)) return false;
  }
  return true;
}

export function rewriteDocumentRuntimeSymlinkTarget(target, sourceDir, destDir, destPath) {
  if (!isAbsolute(target)) return target;

  const resolvedSourceDir = resolve(sourceDir);
  const resolvedTarget = resolve(target);
  const targetRelativeToSource = relative(resolvedSourceDir, resolvedTarget);
  if (targetRelativeToSource === ".." || targetRelativeToSource.startsWith(`..${sep}`) || isAbsolute(targetRelativeToSource)) {
    return target;
  }

  return relative(dirname(destPath), join(destDir, targetRelativeToSource)) || ".";
}

async function main() {
  const sourceDir = join(import.meta.dirname, "..", "resources", "document-tools");
  const destDir = join(import.meta.dirname, "..", "dist-runtime", "document-tools");

  let sourceStat;
  try {
    sourceStat = await stat(sourceDir);
  } catch {
    console.error(`ERROR: Document runtime source not found at ${sourceDir}`);
    console.error("Create packages/desktop/resources/document-tools/ with Docling/MarkItDown binaries.");
    process.exit(1);
  }

  if (!sourceStat.isDirectory()) {
    console.error(`ERROR: ${sourceDir} is not a directory`);
    process.exit(1);
  }

  await rm(destDir, { recursive: true, force: true });
  await mkdir(destDir, { recursive: true });

  let totalSize = 0;
  let fileCount = 0;

  async function copyTree(src, dest, relBase) {
    const entries = await readdir(src, { withFileTypes: true });
    for (const entry of entries) {
      const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (!shouldCopyDocumentRuntimePath(relPath)) {
        continue;
      }
      const srcPath = join(src, entry.name);
      const destPath = join(dest, entry.name);
      if (entry.isDirectory()) {
        await mkdir(destPath, { recursive: true });
        await copyTree(srcPath, destPath, relPath);
      } else if (entry.isFile()) {
        await cp(srcPath, destPath);
        const s = await stat(destPath);
        totalSize += s.size;
        fileCount++;
      } else if (entry.isSymbolicLink()) {
        const target = await readlink(srcPath);
        await symlink(rewriteDocumentRuntimeSymlinkTarget(target, sourceDir, destDir, destPath), destPath);
        fileCount++;
      }
    }
  }

  await copyTree(sourceDir, destDir, "");
  const sizeMb = (totalSize / (1024 * 1024)).toFixed(1);
  console.log(`Document runtime staged: ${fileCount} files, ${sizeMb} MB → ${destDir}`);
}

const isDirectRun = process.argv[1] && basename(process.argv[1]) === "prepare-document-runtime.mjs";
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
