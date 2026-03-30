import { startTransition, useEffect, useState } from 'react';

import {
  DEFAULT_SCROLLBACK_LINES,
  type ControlMessage,
  type CreateSessionRequest,
  type LaunchPreset,
  type SessionKind,
  type SessionSummary,
  type TerminalRuntimeConfig
} from '../shared/protocol';
import { DirectoryPicker } from './components/DirectoryPicker';
import { TerminalPanel } from './components/TerminalPanel';
import { useI18n } from './lib/i18n';
import { buildWebSocketUrl, jsonRequest } from './lib/network';

interface SessionCreateResponse {
  session: SessionSummary;
}

const STORAGE_PREFIX = 'webshell.v3';

function readStoredBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') {
    return fallback;
  }

  const stored = window.localStorage.getItem(key);
  if (stored === '1') {
    return true;
  }
  if (stored === '0') {
    return false;
  }
  return fallback;
}

function SidebarToggleIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 2.5h11v11h-11zM5.5 3.5v9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />
      {open ? (
        <path
          d="M10 5.25 7.25 8 10 10.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      ) : (
        <path
          d="M7 5.25 9.75 8 7 10.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      )}
    </svg>
  );
}

function PinIcon({ pinned }: { pinned: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6 2.5h4v2l1.75 1.75v1.5L8.75 8.5V13.5L8 14.25l-.75-.75V8.5L4.25 7.75v-1.5L6 4.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />
      {!pinned ? (
        <path
          d="M3 13 13 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="square"
        />
      ) : null}
    </svg>
  );
}

function DockIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 3.5h11M2.5 8h11M2.5 12.5h11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="square"
      />
      {open ? (
        <path
          d="M12.5 2.5v11"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="square"
        />
      ) : null}
    </svg>
  );
}

export function App() {
  const { t, sessionStateLabel, localizeError } = useI18n();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [presets, setPresets] = useState<LaunchPreset[]>([]);
  const [terminalConfig, setTerminalConfig] = useState<TerminalRuntimeConfig>({
    scrollbackLines: DEFAULT_SCROLLBACK_LINES
  });
  const [selectedPresetId, setSelectedPresetId] = useState<SessionKind>('codex');
  const [customCommandLine, setCustomCommandLine] = useState('');
  const [label, setLabel] = useState('');
  const [cwd, setCwd] = useState('');
  const [openSessionIds, setOpenSessionIds] = useState<string[]>([]);
  const [createError, setCreateError] = useState('');
  const [customCommandInitialized, setCustomCommandInitialized] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    readStoredBoolean(`${STORAGE_PREFIX}.sidebar.open`, true)
  );
  const [sidebarPinned, setSidebarPinned] = useState(() =>
    readStoredBoolean(`${STORAGE_PREFIX}.sidebar.pinned`, true)
  );

  useEffect(() => {
    let cancelled = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      socket = new WebSocket(buildWebSocketUrl('/ws/control'));

      socket.addEventListener('message', (event) => {
        const payload = JSON.parse(event.data) as ControlMessage;
        startTransition(() => {
          if (payload.type === 'hello') {
            setPresets(payload.presets);
            setTerminalConfig(payload.terminal);
          }
          setSessions(payload.sessions);
        });
      });

      socket.addEventListener('close', () => {
        if (cancelled) {
          return;
        }
        retryTimer = window.setTimeout(connect, 1500);
      });
    };

    connect();

    return () => {
      cancelled = true;
      if (retryTimer) {
        window.clearTimeout(retryTimer);
      }
      socket?.close();
    };
  }, []);

  useEffect(() => {
    if (!presets.length) {
      return;
    }

    if (!presets.some((preset) => preset.id === selectedPresetId)) {
      setSelectedPresetId(presets[0].id);
    }

    if (!customCommandInitialized) {
      const customPreset = presets.find((preset) => preset.id === 'custom');
      if (customPreset) {
        setCustomCommandLine(customPreset.commandLine);
        setCustomCommandInitialized(true);
      }
    }
  }, [customCommandInitialized, presets, selectedPresetId]);

  useEffect(() => {
    window.localStorage.setItem(`${STORAGE_PREFIX}.sidebar.open`, sidebarOpen ? '1' : '0');
  }, [sidebarOpen]);

  useEffect(() => {
    window.localStorage.setItem(`${STORAGE_PREFIX}.sidebar.pinned`, sidebarPinned ? '1' : '0');
  }, [sidebarPinned]);

  useEffect(() => {
    if (window.innerWidth <= 900) {
      setSidebarOpen(false);
    }
  }, []);

  useEffect(() => {
    setOpenSessionIds((current) =>
      current.filter((sessionId) => sessions.some((session) => session.id === sessionId))
    );
  }, [sessions]);

  useEffect(() => {
    if (openSessionIds.length || !sessions.length) {
      return;
    }

    setOpenSessionIds(
      sessions.slice(0, Math.min(2, sessions.length)).map((session) => session.id)
    );
  }, [openSessionIds.length, sessions]);

  async function createSession(): Promise<void> {
    setCreateError('');

    const request: CreateSessionRequest = {
      presetId: selectedPresetId,
      label,
      cwd
    };

    if (selectedPresetId === 'custom') {
      request.commandLine = customCommandLine;
    }

    try {
      const response = await jsonRequest<SessionCreateResponse>('/api/sessions', {
        method: 'POST',
        body: JSON.stringify(request)
      });

      setLabel('');
      setOpenSessionIds((current) => [
        response.session.id,
        ...current.filter((sessionId) => sessionId !== response.session.id)
      ]);

      if (window.innerWidth <= 900) {
        setSidebarOpen(false);
      }
    } catch (error) {
      setCreateError(
        localizeError(error instanceof Error ? error.message : t('errorFailedToCreateSession'))
      );
    }
  }

  function toggleSession(sessionId: string): void {
    setOpenSessionIds((current) => {
      if (current.includes(sessionId)) {
        return current.filter((id) => id !== sessionId);
      }
      return [sessionId, ...current];
    });

    if (window.innerWidth <= 900) {
      setSidebarOpen(false);
    }
  }

  const selectedPreset =
    presets.find((preset) => preset.id === selectedPresetId) || presets[0] || null;
  const isCustomPreset = selectedPreset?.id === 'custom';
  const selectedPresetLabel = selectedPreset?.label || t('loading');
  const selectedPresetDescription = selectedPreset?.description || '';
  const liveSessionCount = sessions.filter((session) => session.state === 'running').length;
  const viewerCount = sessions.reduce((total, session) => total + session.viewerCount, 0);
  const presetLabelsById = new Map(presets.map((preset) => [preset.id, preset.label] as const));
  const openSessions = openSessionIds
    .map((sessionId) => sessions.find((session) => session.id === sessionId))
    .filter((session): session is SessionSummary => Boolean(session));

  return (
    <div
      className={[
        'app-shell',
        sidebarPinned ? 'app-shell--sidebar-pinned' : 'app-shell--sidebar-floating',
        sidebarOpen ? 'app-shell--sidebar-open' : 'app-shell--sidebar-collapsed'
      ].join(' ')}
    >
      {!sidebarPinned && sidebarOpen ? (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label={t('closeSidebar')}
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <aside className="sidebar">
        <div className="sidebar__header">
          <div className="sidebar__identity">
            <strong className="sidebar__brand">{sidebarOpen ? 'WEBSHELL' : 'WS'}</strong>
            {sidebarOpen ? (
              <div className="sidebar__identity-meta">
                <span>{t('sessionsCount', { count: sessions.length })}</span>
                <span>{t('openCount', { count: openSessions.length })}</span>
                <span>{t('viewerCount', { count: viewerCount })}</span>
              </div>
            ) : null}
          </div>

          <div className="toolbar-actions toolbar-actions--sidebar">
            <button
              type="button"
              className="ghost-button ghost-button--icon"
              aria-label={sidebarOpen ? t('foldSidebar') : t('openSidebar')}
              title={sidebarOpen ? t('foldSidebar') : t('openSidebar')}
              onClick={() => setSidebarOpen((current) => !current)}
            >
              <SidebarToggleIcon open={sidebarOpen} />
            </button>
            <button
              type="button"
              className="ghost-button ghost-button--icon"
              aria-label={sidebarPinned ? t('unpinSidebar') : t('pinSidebar')}
              title={sidebarPinned ? t('unpinSidebar') : t('pinSidebar')}
              onClick={() => setSidebarPinned((current) => !current)}
            >
              <PinIcon pinned={sidebarPinned} />
            </button>
          </div>
        </div>

        {sidebarOpen ? (
          <div className="sidebar__content">
            <section className="dock-section dock-section--launch">
              <div className="dock-section__title-row">
                <h2>{t('launch')}</h2>
                <span className="dock-muted">{selectedPresetLabel}</span>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>{t('preset')}</span>
                  <select
                    value={selectedPresetId}
                    onChange={(event) => setSelectedPresetId(event.target.value as SessionKind)}
                  >
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>{t('label')}</span>
                  <input
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder={t('labelPlaceholder')}
                  />
                </label>

                <div className="field field--full">
                  <DirectoryPicker value={cwd} onChange={setCwd} />
                </div>

                {isCustomPreset ? (
                  <label className="field field--full">
                    <span>{t('commandLine')}</span>
                    <input
                      value={customCommandLine}
                      onChange={(event) => setCustomCommandLine(event.target.value)}
                      placeholder={t('commandPlaceholder')}
                    />
                  </label>
                ) : null}
              </div>

              {selectedPreset ? (
                <p className="micro-copy">
                  {selectedPresetDescription}
                </p>
              ) : null}

              {createError ? <p className="form-error">{createError}</p> : null}

              <div className="launch-row">
                <button type="button" className="primary-button" onClick={() => void createSession()}>
                  {t('launch')}
                </button>
                <span className="micro-copy">{cwd || t('serverWorkspaceRoot')}</span>
              </div>
            </section>

            <section className="dock-section dock-section--sessions">
              <div className="dock-section__title-row">
                <h2>{t('sessions')}</h2>
                <span className="dock-counter">{sessions.length}</span>
              </div>

              <div className="session-list__items">
                {sessions.length ? (
                  sessions.map((session) => {
                    const isOpen = openSessionIds.includes(session.id);
                    return (
                      <button
                        key={session.id}
                        type="button"
                        className={`session-list__item ${isOpen ? 'session-list__item--active' : ''}`}
                        onClick={() => toggleSession(session.id)}
                      >
                        <div className="session-list__title-row">
                          <strong>{session.label}</strong>
                          <span className={`pill pill--${session.state}`}>
                            {sessionStateLabel(session.state)}
                          </span>
                        </div>
                        <div className="session-list__meta-row">
                          <span>{presetLabelsById.get(session.kind) || session.kind}</span>
                          <span>{t('viewerCountCompact', { count: session.viewerCount })}</span>
                          <span>{session.cols}x{session.rows}</span>
                        </div>
                        <span className="session-list__path">{session.cwd}</span>
                      </button>
                    );
                  })
                ) : (
                  <div className="session-list__empty">{t('noSessionsYet')}</div>
                )}
              </div>
            </section>
          </div>
        ) : (
          <div className="sidebar__rail">
            <div className="sidebar__rail-stat">
              <strong>{sessions.length}</strong>
              <span>{t('all')}</span>
            </div>
            <div className="sidebar__rail-stat">
              <strong>{openSessions.length}</strong>
              <span>{t('open')}</span>
            </div>
            <div className="sidebar__rail-stat">
              <strong>{liveSessionCount}</strong>
              <span>{t('live')}</span>
            </div>
          </div>
        )}
      </aside>

      <main className="workspace">
        <header className="workspace-toolbar workspace-toolbar--pinned">
          <div className="workspace-toolbar__main">
            <div className="workspace-toolbar__summary">
              <button
                type="button"
                className="ghost-button ghost-button--icon"
                aria-label={sidebarOpen ? t('foldSidebar') : t('openSidebarMenu')}
                title={sidebarOpen ? t('foldSidebar') : t('openSidebarMenu')}
                onClick={() => setSidebarOpen((current) => !current)}
              >
                <DockIcon open={sidebarOpen} />
              </button>
              <strong className="workspace-toolbar__title">
                {openSessions.length
                  ? t('activeTerminalCount', { count: openSessions.length })
                  : t('noActiveTerminal')}
              </strong>
            </div>

            <div className="workspace-toolbar__chips">
              <span className="toolbar-chip">{t('runChip', { count: liveSessionCount })}</span>
              <span className="toolbar-chip">{t('watchChip', { count: viewerCount })}</span>
              <span className="toolbar-chip">
                {selectedPreset?.label || t('presetFallback')}
              </span>
              <span className="toolbar-chip toolbar-chip--path">{cwd || t('workspaceRoot')}</span>
            </div>
          </div>
        </header>

        <section
          className={[
            'terminal-grid',
            openSessions.length === 1 ? 'terminal-grid--single' : '',
            openSessions.length ? '' : 'terminal-grid--empty'
          ].join(' ')}
        >
          {openSessions.length ? (
            openSessions.map((session) => (
              <TerminalPanel
                key={session.id}
                session={session}
                presetLabel={presetLabelsById.get(session.kind) || session.kind}
                scrollbackLines={terminalConfig.scrollbackLines}
                onUnpin={() => toggleSession(session.id)}
              />
            ))
          ) : (
            <div className="empty-state">
              <div className="empty-state__panel">
                <strong>{t('emptyStateTitle')}</strong>
                <span>{t('emptyStateDescription')}</span>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
