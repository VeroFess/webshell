export const DEFAULT_SESSION_SIZE = {
  cols: 132,
  rows: 36
} as const;
export const DEFAULT_SCROLLBACK_LINES = 5000;

export type SessionKind = 'codex' | 'claude' | 'shell' | 'custom';
export type SessionState = 'starting' | 'running' | 'exited' | 'failed';

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface TerminalRuntimeConfig {
  scrollbackLines: number;
}

export interface LaunchPreset {
  id: SessionKind;
  label: string;
  description: string;
  commandLine: string;
}

export interface DirectoryEntry {
  name: string;
  path: string;
}

export interface DirectoryListing {
  workspaceRoot: string;
  currentPath: string;
  parentPath?: string;
  roots: DirectoryEntry[];
  breadcrumbs: DirectoryEntry[];
  directories: DirectoryEntry[];
}

export interface SessionSummary extends TerminalSize {
  id: string;
  label: string;
  kind: SessionKind;
  state: SessionState;
  commandLine: string;
  cwd: string;
  title: string;
  pid?: number;
  viewerCount: number;
  createdAt: string;
  updatedAt: string;
  exitCode?: number;
  exitSignal?: number;
}

export interface CreateSessionRequest extends Partial<TerminalSize> {
  presetId: SessionKind;
  label?: string;
  cwd?: string;
  commandLine?: string;
}

export interface RegisterViewerSizeRequest extends TerminalSize {}

export interface ApplyGeometryRequest extends TerminalSize {}

export interface ControlHelloMessage {
  type: 'hello';
  presets: LaunchPreset[];
  sessions: SessionSummary[];
  terminal: TerminalRuntimeConfig;
  serverTime: string;
}

export interface ControlSessionsMessage {
  type: 'sessions';
  sessions: SessionSummary[];
  serverTime: string;
}

export type ControlMessage = ControlHelloMessage | ControlSessionsMessage;
