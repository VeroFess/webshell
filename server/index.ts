import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import express from 'express';
import { WebSocketServer } from 'ws';

import type {
  ApplyGeometryRequest,
  CreateSessionRequest,
  RegisterViewerSizeRequest
} from '../shared/protocol.js';
import { loadPresetConfig } from './preset-config.js';
import { SessionManager } from './session-manager.js';

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3000);
const workspaceRoot = process.env.WORKSPACE_ROOT || process.cwd();
const clientDist = process.env.WEBSHELL_CLIENT_DIST
  ? resolve(process.env.WEBSHELL_CLIENT_DIST)
  : resolve(process.cwd(), 'dist/client');
const presetConfig = loadPresetConfig({
  configPath: process.env.WEBSHELL_CONFIG,
  required: Boolean(process.env.WEBSHELL_CONFIG)
});

function resolveScrollbackLines(defaultValue: number): number {
  const rawValue = process.env.WEBSHELL_SCROLLBACK_LINES;
  if (rawValue === undefined) {
    return defaultValue;
  }

  const parsedValue = Number(rawValue);
  if (!Number.isInteger(parsedValue) || parsedValue < 0) {
    throw new Error(
      `Invalid WEBSHELL_SCROLLBACK_LINES: expected a non-negative integer, received "${rawValue}"`
    );
  }

  return parsedValue;
}

const app = express();
const manager = new SessionManager({
  workspaceRoot,
  presets: presetConfig.presets,
  terminal: {
    scrollbackLines: resolveScrollbackLines(presetConfig.terminal.scrollbackLines)
  }
});

app.use(express.json({ limit: '1mb' }));

app.get('/api/presets', (_req, res) => {
  res.json({
    presets: manager.getPresets()
  });
});

app.get('/api/sessions', (_req, res) => {
  res.json({
    sessions: manager.listSessions()
  });
});

app.get('/api/sessions/:sessionId', (req, res) => {
  const session = manager.getSession(req.params.sessionId);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }

  res.json({ session });
});

app.get('/api/fs/directories', (req, res) => {
  try {
    const listing = manager.browseDirectories(typeof req.query.path === 'string' ? req.query.path : undefined);
    res.json(listing);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to browse directories'
    });
  }
});

app.post('/api/sessions', (req, res) => {
  try {
    const session = manager.createSession(req.body as CreateSessionRequest);
    res.status(201).json({ session });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to create session'
    });
  }
});

app.post('/api/sessions/:sessionId/viewers/:viewerId/size', (req, res) => {
  try {
    const session = manager.reportViewerSize(
      req.params.sessionId,
      req.params.viewerId,
      req.body as RegisterViewerSizeRequest
    );
    res.json({ session });
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : 'Session not found'
    });
  }
});

app.post('/api/sessions/:sessionId/geometry', (req, res) => {
  try {
    const session = manager.applyGeometry(req.params.sessionId, req.body as ApplyGeometryRequest);
    res.json({ session });
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : 'Session not found'
    });
  }
});

app.post('/api/sessions/:sessionId/terminate', (req, res) => {
  try {
    const session = manager.terminateSession(req.params.sessionId);
    res.json({ session });
  } catch (error) {
    res.status(404).json({
      error: error instanceof Error ? error.message : 'Session not found'
    });
  }
});

app.delete('/api/sessions/:sessionId', (req, res) => {
  try {
    manager.removeSession(req.params.sessionId);
    res.status(204).end();
  } catch (error) {
    res.status(409).json({
      error: error instanceof Error ? error.message : 'Failed to remove session'
    });
  }
});

if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(resolve(clientDist, 'index.html'));
  });
}

const server = createServer(app);
const controlWss = new WebSocketServer({ noServer: true });
const termWss = new WebSocketServer({ noServer: true });

controlWss.on('connection', (socket) => {
  manager.attachControlClient(socket);
});

termWss.on('connection', async (socket, request) => {
  const base = `http://${request.headers.host || '127.0.0.1'}`;
  const url = new URL(request.url || '/', base);
  const sessionId = url.pathname.replace('/ws/term/', '').trim();
  const viewerId = url.searchParams.get('viewerId') || '';

  try {
    await manager.attachTerminalSocket(sessionId, viewerId, socket);
  } catch (error) {
    socket.close(4404, error instanceof Error ? error.message : 'Session not found');
  }
});

server.on('upgrade', (request, socket, head) => {
  const base = `http://${request.headers.host || '127.0.0.1'}`;
  const url = new URL(request.url || '/', base);

  if (url.pathname === '/ws/control') {
    controlWss.handleUpgrade(request, socket, head, (ws) => {
      controlWss.emit('connection', ws, request);
    });
    return;
  }

  if (url.pathname.startsWith('/ws/term/')) {
    termWss.handleUpgrade(request, socket, head, (ws) => {
      termWss.emit('connection', ws, request);
    });
    return;
  }

  socket.destroy();
});

server.listen(port, host, () => {
  console.log(`WebShell server listening on http://${host}:${port}`);
  console.log(`Workspace root: ${manager.getWorkspaceRoot()}`);
  console.log(
    `Preset config: ${presetConfig.configPath}${
      presetConfig.loadedFromFile ? '' : ' (using built-in defaults)'
    }`
  );
  console.log(`Terminal scrollback lines: ${manager.getTerminalConfig().scrollbackLines}`);
});
