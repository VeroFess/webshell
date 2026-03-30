import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { build } from 'esbuild';

const projectRoot = process.cwd();
const packageJsonPath = resolve(projectRoot, 'package.json');
const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
const nodeMajorVersion = process.versions.node.split('.')[0];

const artifactsRoot = resolve(projectRoot, '.artifacts', 'sea');
const runtimeBuildRoot = resolve(artifactsRoot, 'runtime-build');
const bundledServerPath = resolve(runtimeBuildRoot, 'server.cjs');
const seaConfigPath = resolve(artifactsRoot, 'sea-config.json');
const seaBlobPath = resolve(artifactsRoot, 'webshell.blob');
const buildMetaPath = resolve(artifactsRoot, 'build-meta.json');
const outputRoot = resolve(projectRoot, 'dist-exe', 'windows-x64');
const outputExePath = resolve(outputRoot, 'WebShell.exe');
const outputConfigPath = resolve(outputRoot, 'webshell.config.json');
const nodePtyRoot = resolve(projectRoot, 'node_modules', 'node-pty');
const nodePtyPrebuildRoot = resolve(nodePtyRoot, 'prebuilds', `win32-${process.arch}`);

function assertWindowsBuildEnvironment() {
  if (process.platform !== 'win32') {
    throw new Error('Windows SEA packaging currently only runs on win32 hosts');
  }

  if (!existsSync(nodePtyPrebuildRoot)) {
    throw new Error(`Missing node-pty prebuild for win32-${process.arch}: ${nodePtyPrebuildRoot}`);
  }
}

function collectFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(absolutePath));
      continue;
    }

    if (entry.isFile()) {
      files.push(absolutePath);
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

function addDirectoryAssets(assets, assetPrefix, directory) {
  for (const filePath of collectFiles(directory)) {
    const relativePath = relative(directory, filePath).replace(/\\/g, '/');
    assets.set(`${assetPrefix}/${relativePath}`, filePath);
  }
}

function addFileAsset(assets, assetKey, filePath) {
  assets.set(assetKey, filePath);
}

function createBuildId(assets) {
  const hash = createHash('sha256');
  for (const [assetKey, filePath] of [...assets.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    hash.update(assetKey);
    hash.update(readFileSync(filePath));
  }

  return `${packageJson.version}-${hash.digest('hex').slice(0, 12)}`;
}

function runNodeCommand(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: projectRoot,
    stdio: 'inherit'
  });

  if (result.status !== 0) {
    throw new Error(`Command failed: node ${args.join(' ')}`);
  }
}

function prepareOutputDirectories() {
  rmSync(artifactsRoot, { recursive: true, force: true });
  rmSync(outputRoot, { recursive: true, force: true });
  mkdirSync(runtimeBuildRoot, { recursive: true });
  mkdirSync(outputRoot, { recursive: true });
}

async function buildServerBundle() {
  await build({
    absWorkingDir: projectRoot,
    bundle: true,
    entryPoints: ['server/index.ts'],
    external: ['node-pty'],
    format: 'cjs',
    outfile: bundledServerPath,
    platform: 'node',
    sourcemap: false,
    target: `node${nodeMajorVersion}`
  });
}

function writeSeaConfig(assets) {
  const seaConfig = {
    main: resolve(projectRoot, 'tools', 'sea-bootstrap.cjs'),
    output: seaBlobPath,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets: Object.fromEntries(
      [...assets.entries()].sort(([left], [right]) => left.localeCompare(right))
    )
  };

  writeFileSync(seaConfigPath, `${JSON.stringify(seaConfig, null, 2)}\n`, 'utf8');
}

function injectSeaBlob() {
  copyFileSync(process.execPath, outputExePath);
  runNodeCommand([
    resolve(projectRoot, 'node_modules', 'postject', 'dist', 'cli.js'),
    outputExePath,
    'NODE_SEA_BLOB',
    seaBlobPath,
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
  ]);
}

function copyExternalConfig() {
  copyFileSync(resolve(projectRoot, 'webshell.config.json'), outputConfigPath);
}

function writePackageNote(buildId) {
  const notePath = resolve(outputRoot, 'README.txt');
  const contents = [
    'WebShell packaged executable',
    '',
    `Build: ${buildId}`,
    `Executable: ${outputExePath}`,
    '',
    'Usage:',
    '1. Edit webshell.config.json if you want to rename presets, change default commands, or tune terminal scrollback.',
    '2. Run WebShell.exe.',
    '3. Open http://127.0.0.1:3000 in your browser, or use a different PORT env var before launch.',
    '',
    'Runtime files are extracted to .webshell-runtime next to the exe on first launch.'
  ].join('\r\n');
  writeFileSync(notePath, contents, 'utf8');
}

async function main() {
  assertWindowsBuildEnvironment();
  prepareOutputDirectories();
  await buildServerBundle();

  const assets = new Map();
  addFileAsset(assets, 'runtime/server.cjs', bundledServerPath);
  addDirectoryAssets(assets, 'runtime/dist/client', resolve(projectRoot, 'dist', 'client'));
  addFileAsset(assets, 'runtime/node_modules/node-pty/package.json', resolve(nodePtyRoot, 'package.json'));
  addDirectoryAssets(assets, 'runtime/node_modules/node-pty/lib', resolve(nodePtyRoot, 'lib'));
  addDirectoryAssets(
    assets,
    `runtime/node_modules/node-pty/prebuilds/win32-${process.arch}`,
    nodePtyPrebuildRoot
  );
  addFileAsset(assets, 'template/webshell.config.json', resolve(projectRoot, 'webshell.config.json'));

  const buildId = createBuildId(assets);
  writeFileSync(
    buildMetaPath,
    `${JSON.stringify({ buildId, node: process.version, arch: process.arch }, null, 2)}\n`,
    'utf8'
  );
  addFileAsset(assets, 'meta/build.json', buildMetaPath);

  writeSeaConfig(assets);
  runNodeCommand(['--experimental-sea-config', seaConfigPath]);
  injectSeaBlob();
  copyExternalConfig();
  writePackageNote(buildId);

  const exeStats = statSync(outputExePath);
  console.log(`Built ${outputExePath} (${Math.round(exeStats.size / 1024 / 1024)} MB)`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
