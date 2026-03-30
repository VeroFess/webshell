import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  DEFAULT_SCROLLBACK_LINES,
  type LaunchPreset,
  type SessionKind,
  type TerminalRuntimeConfig
} from '../shared/protocol.js';

interface PresetConfigEntry {
  name?: string;
  label?: string;
  description?: string;
  commandLine?: string;
}

interface TerminalConfigEntry {
  scrollback?: number;
  scrollbackLines?: number;
}

interface WebShellConfigFile {
  presets?: Partial<Record<SessionKind, PresetConfigEntry>>;
  terminal?: TerminalConfigEntry;
}

export interface LoadPresetConfigOptions {
  configPath?: string;
  required?: boolean;
}

export interface LoadedPresetConfig {
  configPath: string;
  loadedFromFile: boolean;
  presets: LaunchPreset[];
  terminal: TerminalRuntimeConfig;
}

const DEFAULT_CONFIG_PATH = 'webshell.config.json';

const DEFAULT_PRESETS: LaunchPreset[] = [
  {
    id: 'codex',
    label: 'Codex',
    description: 'Launch Codex inside a persistent interactive shell.',
    commandLine: 'codex'
  },
  {
    id: 'claude',
    label: 'Claude',
    description: 'Launch Claude CLI inside a persistent interactive shell.',
    commandLine: 'claude'
  },
  {
    id: 'shell',
    label: 'Shell',
    description: 'Plain interactive shell session for manual control.',
    commandLine: ''
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Run any command line inside a persistent interactive shell.',
    commandLine: ''
  }
];

const KNOWN_PRESET_IDS = new Set<SessionKind>(['codex', 'claude', 'shell', 'custom']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSessionKind(value: string): value is SessionKind {
  return KNOWN_PRESET_IDS.has(value as SessionKind);
}

function readOptionalTrimmedString(path: string, value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'string') {
    throw new Error(`Invalid ${path}: expected a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Invalid ${path}: expected a non-empty string`);
  }

  return trimmed;
}

function readOptionalCommandLine(path: string, value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'string') {
    throw new Error(`Invalid ${path}: expected a string`);
  }

  return value;
}

function readOptionalNonNegativeInteger(path: string, value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid ${path}: expected a non-negative integer`);
  }

  return value;
}

function mergePreset(base: LaunchPreset, overrideValue: unknown): LaunchPreset {
  if (overrideValue === undefined) {
    return { ...base };
  }

  if (!isRecord(overrideValue)) {
    throw new Error(`Invalid presets.${base.id}: expected an object`);
  }

  return {
    ...base,
    label:
      readOptionalTrimmedString(
        `presets.${base.id}.name`,
        overrideValue.name ?? overrideValue.label
      ) || base.label,
    description:
      readOptionalTrimmedString(`presets.${base.id}.description`, overrideValue.description) ||
      base.description,
    commandLine:
      readOptionalCommandLine(`presets.${base.id}.commandLine`, overrideValue.commandLine) ??
      base.commandLine
  };
}

function mergeTerminalConfig(overrideValue: unknown): TerminalRuntimeConfig {
  if (overrideValue === undefined) {
    return {
      scrollbackLines: DEFAULT_SCROLLBACK_LINES
    };
  }

  if (!isRecord(overrideValue)) {
    throw new Error('Invalid terminal: expected an object');
  }

  return {
    scrollbackLines:
      readOptionalNonNegativeInteger(
        'terminal.scrollbackLines',
        overrideValue.scrollbackLines ?? overrideValue.scrollback
      ) ?? DEFAULT_SCROLLBACK_LINES
  };
}

export function loadPresetConfig(options: LoadPresetConfigOptions = {}): LoadedPresetConfig {
  const configPath = resolve(process.cwd(), options.configPath || DEFAULT_CONFIG_PATH);

  if (!existsSync(configPath)) {
    if (options.required) {
      throw new Error(`Preset config file not found: ${configPath}`);
    }

    return {
      configPath,
      loadedFromFile: false,
      presets: DEFAULT_PRESETS.map((preset) => ({ ...preset })),
      terminal: {
        scrollbackLines: DEFAULT_SCROLLBACK_LINES
      }
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(configPath, 'utf8')) as unknown;
  } catch (error) {
    throw new Error(
      `Failed to parse preset config "${configPath}": ${
        error instanceof Error ? error.message : 'invalid JSON'
      }`
    );
  }

  if (!isRecord(parsed)) {
    throw new Error(`Invalid preset config "${configPath}": root must be an object`);
  }

  if (parsed.presets !== undefined && !isRecord(parsed.presets)) {
    throw new Error(`Invalid preset config "${configPath}": "presets" must be an object`);
  }

  const config = parsed as WebShellConfigFile;
  const presetOverrides = (config.presets ?? {}) as Partial<Record<SessionKind, PresetConfigEntry>>;
  for (const presetId of Object.keys(presetOverrides)) {
    if (!isSessionKind(presetId)) {
      throw new Error(`Invalid preset config "${configPath}": unknown preset id "${presetId}"`);
    }
  }

  return {
    configPath,
    loadedFromFile: true,
    presets: DEFAULT_PRESETS.map((preset) => mergePreset(preset, presetOverrides[preset.id])),
    terminal: mergeTerminalConfig(config.terminal)
  };
}
