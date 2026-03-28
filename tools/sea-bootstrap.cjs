const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { getAsset, getAssetKeys } = require('node:sea');

const BUILD_META_KEY = 'meta/build.json';
const CONFIG_TEMPLATE_KEY = 'template/webshell.config.json';
const RUNTIME_PREFIX = 'runtime/';
const EXTRACTION_MARKER = '.webshell-sea-ready';

function getAssetBuffer(key) {
  return Buffer.from(getAsset(key));
}

function ensureParentDirectory(targetPath) {
  fs.mkdirSync(path.dirname(targetPath), {
    recursive: true
  });
}

function extractRuntimeFiles(runtimeRoot) {
  for (const assetKey of getAssetKeys()) {
    if (!assetKey.startsWith(RUNTIME_PREFIX)) {
      continue;
    }

    const relativePath = assetKey.slice(RUNTIME_PREFIX.length);
    const targetPath = path.join(runtimeRoot, relativePath);
    ensureParentDirectory(targetPath);
    fs.writeFileSync(targetPath, getAssetBuffer(assetKey));
  }
}

function ensureRuntimeExtracted(runtimeRoot, buildId) {
  const markerPath = path.join(runtimeRoot, EXTRACTION_MARKER);
  if (fs.existsSync(markerPath)) {
    return;
  }

  fs.rmSync(runtimeRoot, {
    recursive: true,
    force: true
  });
  fs.mkdirSync(runtimeRoot, {
    recursive: true
  });
  extractRuntimeFiles(runtimeRoot);
  fs.writeFileSync(markerPath, buildId, 'utf8');
}

function ensureDefaultConfig(exeDirectory) {
  const configPath = path.join(exeDirectory, 'webshell.config.json');
  if (!fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, getAssetBuffer(CONFIG_TEMPLATE_KEY));
  }

  return configPath;
}

function main() {
  const buildMeta = JSON.parse(getAsset(BUILD_META_KEY, 'utf8'));
  const exeDirectory = path.dirname(process.execPath);
  const runtimeRoot = path.join(exeDirectory, '.webshell-runtime', buildMeta.buildId);

  ensureRuntimeExtracted(runtimeRoot, buildMeta.buildId);

  if (!process.env.WORKSPACE_ROOT) {
    process.env.WORKSPACE_ROOT = exeDirectory;
  }

  process.env.WEBSHELL_CLIENT_DIST = path.join(runtimeRoot, 'dist', 'client');
  process.env.WEBSHELL_CONFIG = process.env.WEBSHELL_CONFIG || ensureDefaultConfig(exeDirectory);
  process.env.WEBSHELL_PACKAGED_EXE = '1';

  const entryPath = path.join(runtimeRoot, 'server.cjs');
  const appRequire = createRequire(entryPath);
  appRequire(entryPath);
}

main();
