import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, parse, resolve } from 'node:path';

import serializeModule from '@xterm/addon-serialize';
import headlessModule from '@xterm/headless';
import { nanoid } from 'nanoid';
import type { Terminal as HeadlessTerminalType } from '@xterm/headless';
import nodePty, { type IPty } from 'node-pty';
import { WebSocket, type RawData } from 'ws';

import {
  DEFAULT_SESSION_SIZE,
  type ControlHelloMessage,
  type ControlSessionsMessage,
  type CreateSessionRequest,
  type DirectoryEntry,
  type DirectoryListing,
  type LaunchPreset,
  type SessionKind,
  type SessionSummary,
  type TerminalRuntimeConfig,
  type TerminalSize
} from '../shared/protocol.js';

interface SessionManagerOptions {
  workspaceRoot: string;
  presets: LaunchPreset[];
  terminal: TerminalRuntimeConfig;
}

interface SpawnTarget {
  file: string;
  args: string[];
}

interface ViewerCatchupBuffer {
  viewerId: string;
  chunks: string[];
}

interface SessionInit {
  id: string;
  kind: SessionKind;
  label: string;
  cwd: string;
  commandLine: string;
  cols: number;
  rows: number;
}

const VIEWER_HEARTBEAT_INTERVAL_MS = 5000;
const { SerializeAddon } = serializeModule;
const { Terminal: HeadlessTerminal } = headlessModule;
const { spawn } = nodePty;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sanitizeSize(size?: Partial<TerminalSize>): TerminalSize {
  return {
    cols: clamp(Math.floor(size?.cols ?? DEFAULT_SESSION_SIZE.cols), 60, 320),
    rows: clamp(Math.floor(size?.rows ?? DEFAULT_SESSION_SIZE.rows), 16, 120)
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function resolveCwd(workspaceRoot: string, cwd?: string): string {
  if (!cwd?.trim()) {
    return workspaceRoot;
  }

  const trimmed = cwd.trim();
  const resolved = resolve(workspaceRoot, trimmed);
  if (!existsSync(resolved)) {
    throw new Error(`cwd does not exist: ${resolved}`);
  }
  return resolved;
}

function resolveBrowsePath(workspaceRoot: string, targetPath?: string): string {
  if (!targetPath?.trim()) {
    return workspaceRoot;
  }

  return resolve(workspaceRoot, targetPath.trim());
}

function listFilesystemRoots(): DirectoryEntry[] {
  if (process.platform !== 'win32') {
    return [{ name: '/', path: '/' }];
  }

  const roots: DirectoryEntry[] = [];
  for (let code = 65; code <= 90; code += 1) {
    const drive = String.fromCharCode(code);
    const path = `${drive}:\\`;
    if (existsSync(path)) {
      roots.push({
        name: `${drive}:`,
        path
      });
    }
  }

  return roots;
}

function buildBreadcrumbs(currentPath: string): DirectoryEntry[] {
  const { root } = parse(currentPath);
  const breadcrumbs: DirectoryEntry[] = [];

  if (!root) {
    return breadcrumbs;
  }

  const rootName = process.platform === 'win32' ? root.replace(/\\$/, '') : root;
  breadcrumbs.push({
    name: rootName || root,
    path: root
  });

  const relativePath = currentPath.slice(root.length);
  if (!relativePath) {
    return breadcrumbs;
  }

  const parts = relativePath.split(/[\\/]+/).filter(Boolean);
  let cursor = root;
  for (const part of parts) {
    cursor = resolve(cursor, part);
    breadcrumbs.push({
      name: part,
      path: cursor
    });
  }

  return breadcrumbs;
}

function getShellPath(): string {
  if (process.platform === 'win32') {
    return process.env.WEBSHELL_SHELL || 'powershell.exe';
  }
  return process.env.WEBSHELL_SHELL || process.env.SHELL || '/bin/bash';
}

function buildSpawnTarget(commandLine: string): SpawnTarget {
  const shellPath = getShellPath();

  if (process.platform === 'win32') {
    if (!commandLine) {
      return {
        file: shellPath,
        args: ['-NoLogo']
      };
    }

    return {
      file: shellPath,
      args: ['-NoLogo', '-NoExit', '-Command', commandLine]
    };
  }

  if (!commandLine) {
    return {
      file: shellPath,
      args: ['-l']
    };
  }

  return {
    file: shellPath,
    args: ['-lc', `${commandLine}; exec ${shellPath} -l`]
  };
}

export class SessionManager {
  private readonly sessions = new Map<string, TerminalSession>();
  private readonly controlClients = new Set<WebSocket>();
  private readonly presets: LaunchPreset[];

  public constructor(private readonly options: SessionManagerOptions) {
    this.presets = options.presets.map((preset) => ({ ...preset }));
  }

  public getPresets(): LaunchPreset[] {
    return this.presets;
  }

  public getTerminalConfig(): TerminalRuntimeConfig {
    return { ...this.options.terminal };
  }

  public listSessions(): SessionSummary[] {
    return [...this.sessions.values()]
      .map((session) => session.summary)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  public getSession(sessionId: string): SessionSummary | undefined {
    return this.sessions.get(sessionId)?.summary;
  }

  public createSession(request: CreateSessionRequest): SessionSummary {
    const preset = this.presets.find((candidate) => candidate.id === request.presetId);
    if (!preset) {
      throw new Error(`unknown preset: ${request.presetId}`);
    }

    const requestedSize = sanitizeSize(request);
    const cwd = resolveCwd(this.options.workspaceRoot, request.cwd);
    const commandLine = (request.commandLine ?? preset.commandLine).trim();

    if (preset.id === 'custom' && !commandLine) {
      throw new Error('custom sessions require a command line');
    }

    const label = request.label?.trim() || `${preset.label} ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
    const session = new TerminalSession(this, {
      id: nanoid(10),
      kind: preset.id,
      label,
      cwd,
      commandLine,
      cols: requestedSize.cols,
      rows: requestedSize.rows
    });

    this.sessions.set(session.id, session);
    this.broadcastSessions();
    return session.summary;
  }

  public reportViewerSize(sessionId: string, viewerId: string, size: Partial<TerminalSize>): SessionSummary {
    const session = this.requireSession(sessionId);
    session.reportViewerSize(viewerId, sanitizeSize(size));
    return session.summary;
  }

  public applyGeometry(sessionId: string, size: Partial<TerminalSize>): SessionSummary {
    const session = this.requireSession(sessionId);
    session.applyGeometry(sanitizeSize(size));
    return session.summary;
  }

  public terminateSession(sessionId: string): SessionSummary {
    const session = this.requireSession(sessionId);
    session.terminate();
    return session.summary;
  }

  public removeSession(sessionId: string): void {
    const session = this.requireSession(sessionId);
    if (session.isRunning) {
      throw new Error('running sessions must be terminated before removal');
    }
    session.dispose();
    this.sessions.delete(sessionId);
    this.broadcastSessions();
  }

  public async attachTerminalSocket(sessionId: string, viewerId: string, socket: WebSocket): Promise<void> {
    const session = this.requireSession(sessionId);
    await session.attach(socket, viewerId || nanoid(8));
  }

  public attachControlClient(socket: WebSocket): void {
    this.controlClients.add(socket);
    const helloMessage: ControlHelloMessage = {
      type: 'hello',
      presets: this.getPresets(),
      sessions: this.listSessions(),
      terminal: this.getTerminalConfig(),
      serverTime: nowIso()
    };
    socket.send(JSON.stringify(helloMessage));

    socket.on('close', () => {
      this.controlClients.delete(socket);
    });
  }

  public notifySessionChanged(): void {
    this.broadcastSessions();
  }

  public getWorkspaceRoot(): string {
    return this.options.workspaceRoot;
  }

  public browseDirectories(targetPath?: string): DirectoryListing {
    const currentPath = resolveBrowsePath(this.options.workspaceRoot, targetPath);
    if (!existsSync(currentPath)) {
      throw new Error(`directory does not exist: ${currentPath}`);
    }

    const currentStats = statSync(currentPath);
    if (!currentStats.isDirectory()) {
      throw new Error(`path is not a directory: ${currentPath}`);
    }

    const directories = readdirSync(currentPath, {
      withFileTypes: true
    })
      .filter((entry) => {
        if (entry.isDirectory()) {
          return true;
        }

        if (!entry.isSymbolicLink()) {
          return false;
        }

        try {
          return statSync(resolve(currentPath, entry.name)).isDirectory();
        } catch {
          return false;
        }
      })
      .map((entry) => ({
        name: entry.name,
        path: resolve(currentPath, entry.name)
      }))
      .sort((left, right) =>
        left.name.localeCompare(right.name, 'zh-CN', {
          numeric: true,
          sensitivity: 'base'
        })
      );

    const rootPath = parse(currentPath).root;
    const parentPath =
      rootPath && currentPath.toLowerCase() === rootPath.toLowerCase()
        ? undefined
        : dirname(currentPath);

    return {
      workspaceRoot: this.options.workspaceRoot,
      currentPath,
      parentPath,
      roots: listFilesystemRoots(),
      breadcrumbs: buildBreadcrumbs(currentPath),
      directories
    };
  }

  private requireSession(sessionId: string): TerminalSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`session not found: ${sessionId}`);
    }
    return session;
  }

  private broadcastSessions(): void {
    const payload: ControlSessionsMessage = {
      type: 'sessions',
      sessions: this.listSessions(),
      serverTime: nowIso()
    };
    const message = JSON.stringify(payload);

    for (const client of this.controlClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
        continue;
      }

      this.controlClients.delete(client);
    }
  }
}

class TerminalSession {
  public readonly id: string;
  private readonly createdAt = nowIso();
  private readonly serializer = new SerializeAddon();
  private readonly mirror: HeadlessTerminalType;
  private readonly pty: IPty;
  private readonly viewerSockets = new Set<WebSocket>();
  private readonly catchupSockets = new Map<WebSocket, ViewerCatchupBuffer>();
  private readonly viewerSocketsById = new Map<string, Set<WebSocket>>();
  private readonly viewerSizes = new Map<string, TerminalSize>();
  private readonly viewerHeartbeatTimers = new Map<WebSocket, ReturnType<typeof setInterval>>();
  private readonly viewerHeartbeatHandlers = new Map<WebSocket, () => void>();
  private writeQueue: Promise<void> = Promise.resolve();
  private exitCode?: number;
  private exitSignal?: number;
  private title: string;
  private updatedAt = this.createdAt;
  private state: SessionSummary['state'] = 'starting';
  private cols: number;
  private rows: number;
  private readonly scrollbackLines: number;

  public constructor(
    private readonly manager: SessionManager,
    private readonly init: SessionInit
  ) {
    this.id = init.id;
    this.title = init.label;
    this.cols = init.cols;
    this.rows = init.rows;
    this.scrollbackLines = manager.getTerminalConfig().scrollbackLines;

    this.mirror = new HeadlessTerminal({
      cols: init.cols,
      rows: init.rows,
      scrollback: this.scrollbackLines,
      allowProposedApi: true
    });
    this.mirror.loadAddon(this.serializer);
    this.mirror.onTitleChange((title: string) => {
      this.title = title || this.init.label;
      this.touch();
      this.manager.notifySessionChanged();
    });

    const target = buildSpawnTarget(init.commandLine);
    this.pty = spawn(target.file, target.args, {
      cols: init.cols,
      rows: init.rows,
      cwd: init.cwd,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        TERM_PROGRAM: 'webshell',
        WEBSHELL_SHARED_SESSION: '1'
      },
      name: 'xterm-256color',
      useConpty: process.platform === 'win32'
    });

    this.pty.onData((data) => {
      this.forwardData(data);
    });

    this.pty.onExit(({ exitCode, signal }) => {
      this.exitCode = exitCode;
      this.exitSignal = signal;
      this.state = 'exited';
      this.touch();

      const notice = `\r\n[webshell] session exited (code ${exitCode}${signal ? `, signal ${signal}` : ''})\r\n`;
      this.forwardData(notice);

      for (const socket of this.viewerSockets) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(1000, 'Session exited');
        }
      }

      for (const socket of this.catchupSockets.keys()) {
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(1000, 'Session exited');
        }
      }

      this.viewerSockets.clear();
      this.catchupSockets.clear();
      this.viewerSocketsById.clear();
      this.viewerSizes.clear();
      this.manager.notifySessionChanged();
    });

    this.state = 'running';
    this.touch();
  }

  public get isRunning(): boolean {
    return this.state === 'running' || this.state === 'starting';
  }

  public get summary(): SessionSummary {
    this.pruneViewerState();

    return {
      id: this.id,
      label: this.init.label,
      kind: this.init.kind,
      state: this.state,
      commandLine: this.init.commandLine,
      cwd: this.init.cwd,
      title: this.title,
      pid: this.pty.pid,
      viewerCount: this.viewerSocketsById.size,
      cols: this.cols,
      rows: this.rows,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      exitCode: this.exitCode,
      exitSignal: this.exitSignal
    };
  }

  public reportViewerSize(viewerId: string, size: TerminalSize): void {
    this.pruneViewerState();
    if (!this.viewerSocketsById.has(viewerId)) {
      return;
    }

    this.viewerSizes.set(viewerId, size);
    this.syncGeometryToViewers();
  }

  public applyGeometry(size: TerminalSize): void {
    this.resize(size);
  }

  public terminate(): void {
    if (!this.isRunning) {
      return;
    }
    this.pty.kill();
  }

  public async attach(socket: WebSocket, viewerId: string): Promise<void> {
    let cleaned = false;

    const cleanup = (): void => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      this.stopViewerHeartbeat(socket);
      this.viewerSockets.delete(socket);
      this.catchupSockets.delete(socket);
      this.unregisterViewerSocket(viewerId, socket);
      this.manager.notifySessionChanged();
    };

    this.replaceViewerSockets(viewerId, socket);
    this.registerViewerSocket(viewerId, socket);
    this.startViewerHeartbeat(socket);
    this.catchupSockets.set(socket, {
      viewerId,
      chunks: []
    });
    this.manager.notifySessionChanged();

    socket.on('message', (data) => {
      if (!this.isRunning) {
        return;
      }
      this.pty.write(this.decodeSocketData(data));
    });

    socket.on('close', cleanup);
    socket.on('error', cleanup);

    const snapshot = await this.getSerializedState();
    if (socket.readyState !== WebSocket.OPEN) {
      cleanup();
      return;
    }

    socket.send(snapshot);

    const catchup = this.catchupSockets.get(socket);
    if (catchup?.chunks.length) {
      socket.send(catchup.chunks.join(''));
    }

    this.catchupSockets.delete(socket);
    this.viewerSockets.add(socket);
  }

  public dispose(): void {
    if (this.isRunning) {
      this.pty.kill();
    }

    for (const socket of this.viewerSockets) {
      this.stopViewerHeartbeat(socket);
      socket.close(1000, 'Session removed');
    }

    for (const socket of this.catchupSockets.keys()) {
      this.stopViewerHeartbeat(socket);
      socket.close(1000, 'Session removed');
    }

    this.viewerSockets.clear();
    this.catchupSockets.clear();
    this.viewerSocketsById.clear();
    this.viewerSizes.clear();
    this.mirror.dispose();
  }

  private decodeSocketData(data: RawData): string {
    if (typeof data === 'string') {
      return data;
    }

    if (data instanceof ArrayBuffer) {
      return Buffer.from(data).toString('utf8');
    }

    if (Array.isArray(data)) {
      return Buffer.concat(data).toString('utf8');
    }

    return data.toString('utf8');
  }

  private forwardData(data: string): void {
    this.touch();
    this.writeQueue = this.writeQueue.then(
      () =>
        new Promise<void>((resolve) => {
          this.mirror.write(data, () => resolve());
        })
    );

    for (const socket of this.viewerSockets) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(data);
        continue;
      }

      this.viewerSockets.delete(socket);
    }

    for (const catchup of this.catchupSockets.values()) {
      catchup.chunks.push(data);
    }
  }

  private async getSerializedState(): Promise<string> {
    await this.writeQueue;
    return this.serializer.serialize({
      scrollback: this.scrollbackLines
    });
  }

  private replaceViewerSockets(viewerId: string, nextSocket: WebSocket): void {
    const currentSockets = this.viewerSocketsById.get(viewerId);
    if (!currentSockets?.size) {
      return;
    }

    for (const existingSocket of currentSockets) {
      if (existingSocket === nextSocket || existingSocket.readyState >= WebSocket.CLOSING) {
        continue;
      }

      existingSocket.close(1012, 'Viewer reattached');
    }
  }

  private registerViewerSocket(viewerId: string, socket: WebSocket): void {
    const currentSockets = this.viewerSocketsById.get(viewerId) || new Set<WebSocket>();
    currentSockets.add(socket);
    this.viewerSocketsById.set(viewerId, currentSockets);
  }

  private unregisterViewerSocket(viewerId: string, socket: WebSocket): void {
    const currentSockets = this.viewerSocketsById.get(viewerId);
    if (!currentSockets) {
      return;
    }

    currentSockets.delete(socket);
    if (currentSockets.size) {
      return;
    }

    this.viewerSocketsById.delete(viewerId);
    this.viewerSizes.delete(viewerId);
    this.syncGeometryToViewers();
  }

  private syncGeometryToViewers(): void {
    this.pruneViewerState();
    if (!this.viewerSizes.size) {
      return;
    }

    let cols = 0;
    let rows = 0;

    for (const size of this.viewerSizes.values()) {
      cols = Math.max(cols, size.cols);
      rows = Math.max(rows, size.rows);
    }

    this.resize({ cols, rows });
  }

  private resize(size: TerminalSize): void {
    if (size.cols === this.cols && size.rows === this.rows) {
      return;
    }

    this.cols = size.cols;
    this.rows = size.rows;
    this.pty.resize(size.cols, size.rows);
    this.mirror.resize(size.cols, size.rows);
    this.touch();
    this.manager.notifySessionChanged();
  }

  private touch(): void {
    this.updatedAt = nowIso();
  }

  private startViewerHeartbeat(socket: WebSocket): void {
    let alive = true;

    const markAlive = (): void => {
      alive = true;
    };

    socket.on('pong', markAlive);
    this.viewerHeartbeatHandlers.set(socket, markAlive);

    const timer = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }

      if (!alive) {
        socket.terminate();
        return;
      }

      alive = false;

      try {
        socket.ping();
      } catch {
        socket.terminate();
      }
    }, VIEWER_HEARTBEAT_INTERVAL_MS);

    timer.unref?.();
    this.viewerHeartbeatTimers.set(socket, timer);
  }

  private stopViewerHeartbeat(socket: WebSocket): void {
    const timer = this.viewerHeartbeatTimers.get(socket);
    if (timer) {
      clearInterval(timer);
      this.viewerHeartbeatTimers.delete(socket);
    }

    const markAlive = this.viewerHeartbeatHandlers.get(socket);
    if (markAlive) {
      socket.off('pong', markAlive);
      this.viewerHeartbeatHandlers.delete(socket);
    }
  }

  private pruneViewerState(): void {
    for (const socket of this.viewerSockets) {
      if (socket.readyState < WebSocket.CLOSING) {
        continue;
      }

      this.viewerSockets.delete(socket);
    }

    for (const socket of this.catchupSockets.keys()) {
      if (socket.readyState < WebSocket.CLOSING) {
        continue;
      }

      this.catchupSockets.delete(socket);
    }

    for (const [viewerId, sockets] of this.viewerSocketsById) {
      for (const socket of sockets) {
        if (socket.readyState < WebSocket.CLOSING) {
          continue;
        }

        sockets.delete(socket);
      }

      if (sockets.size) {
        continue;
      }

      this.viewerSocketsById.delete(viewerId);
    }

    for (const viewerId of this.viewerSizes.keys()) {
      if (this.viewerSocketsById.has(viewerId)) {
        continue;
      }

      this.viewerSizes.delete(viewerId);
    }
  }
}
