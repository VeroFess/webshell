import {
  startTransition,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useRef,
  useState
} from 'react';

import { AttachAddon } from '@xterm/addon-attach';
import { BrowserClipboardProvider, ClipboardAddon } from '@xterm/addon-clipboard';
import { FitAddon } from '@xterm/addon-fit';
import { ImageAddon } from '@xterm/addon-image';
import { LigaturesAddon } from '@xterm/addon-ligatures';
import { ProgressAddon, type IProgressState } from '@xterm/addon-progress';
import { SearchAddon } from '@xterm/addon-search';
import { SerializeAddon } from '@xterm/addon-serialize';
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';

import type { SessionSummary, TerminalSize } from '../../shared/protocol';
import { probeTerminalFonts, TERMINAL_FONT_STACK } from '../lib/fonts';
import { createClientId } from '../lib/id';
import { useI18n } from '../lib/i18n';
import { buildWebSocketUrl, jsonRequest } from '../lib/network';

const ONE_HALF_DARK_THEME = {
  background: '#282c34',
  foreground: '#dcdfe4',
  cursor: '#61afef',
  cursorAccent: '#282c34',
  selection: '#3e4451cc',
  black: '#282c34',
  red: '#e06c75',
  green: '#98c379',
  yellow: '#e5c07b',
  blue: '#61afef',
  magenta: '#c678dd',
  cyan: '#56b6c2',
  white: '#dcdfe4',
  brightBlack: '#4f5666',
  brightRed: '#e06c75',
  brightGreen: '#98c379',
  brightYellow: '#e5c07b',
  brightBlue: '#61afef',
  brightMagenta: '#c678dd',
  brightCyan: '#56b6c2',
  brightWhite: '#ffffff',
  overviewRulerBorder: '#3a3f4b'
} as const;

const SEARCH_OPTIONS = {
  decorations: {
    matchBackground: '#35506b',
    matchBorder: '#61afef',
    matchOverviewRuler: '#61afef',
    activeMatchBackground: '#e5c07b',
    activeMatchBorder: '#d19a66',
    activeMatchColorOverviewRuler: '#e5c07b'
  }
} as const;

type ConnectionState = 'connecting' | 'live' | 'offline';
type PanelChromeMode = 'pinned' | 'floating' | 'collapsed';

const FLOATING_DORMANT_DELAY_MS = 2200;
const FLOATING_DORMANT_EXIT_DELAY_MS = 1100;

interface TerminalPanelProps {
  session: SessionSummary;
  presetLabel: string;
  scrollbackLines: number;
  onUnpin(): void;
}

function PinTopIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 3.5h11M3.5 5.5v7h9v-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="square"
      />
    </svg>
  );
}

function FloatIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 5.5h8v8h-8zM5.5 2.5h8v8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

function CollapseIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 3.5h11M2.5 12.5h11"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="square"
      />
      {collapsed ? (
        <path
          d="M5.25 9 8 6.25 10.75 9"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      ) : (
        <path
          d="M5.25 7 8 9.75 10.75 7"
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

export function TerminalPanel({
  session,
  presetLabel,
  scrollbackLines,
  onUnpin
}: TerminalPanelProps) {
  const { t, sessionStateLabel, connectionStateLabel } = useI18n();
  const chromeRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const serializeAddonRef = useRef<SerializeAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const attachAddonRef = useRef<AttachAddon | null>(null);
  const resizeTimerRef = useRef<number | null>(null);
  const settledResizeTimerRef = useRef<number | null>(null);
  const viewportFrameRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const floatingDormantTimerRef = useRef<number | null>(null);
  const reconnectEnabledRef = useRef(false);
  const viewerIdRef = useRef<string>(createClientId(session.id));
  const chromeHoverRef = useRef(false);
  const chromeFocusRef = useRef(false);

  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [chromeMode, setChromeMode] = useState<PanelChromeMode>('pinned');
  const [viewportSize, setViewportSize] = useState<TerminalSize>({
    cols: session.cols,
    rows: session.rows
  });
  const [floatingDormant, setFloatingDormant] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchStats, setSearchStats] = useState('0 / 0');
  const [progressState, setProgressState] = useState<IProgressState>({
    state: 0,
    value: 0
  });
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const displayLabel = session.label;

  const getProposedDimensions = useEffectEvent(() => {
    try {
      return fitAddonRef.current?.proposeDimensions() || null;
    } catch {
      return null;
    }
  });

  const updateViewportSize = useEffectEvent(() => {
    const proposed = getProposedDimensions();
    if (!proposed?.cols || !proposed?.rows) {
      return null;
    }

    const nextSize = {
      cols: proposed.cols,
      rows: proposed.rows
    };

    setViewportSize((current) =>
      current.cols === nextSize.cols && current.rows === nextSize.rows ? current : nextSize
    );

    return nextSize;
  });

  const syncScale = useEffectEvent(() => {
    const host = hostRef.current;
    const terminal = terminalRef.current;
    if (!host || !terminal?.element) {
      return;
    }

    const terminalElement = terminal.element;
    terminalElement.style.position = 'absolute';
    terminalElement.style.left = '0px';
    terminalElement.style.top = '0px';
    terminalElement.style.transformOrigin = 'top left';

    const rawWidth = terminalElement.offsetWidth;
    const rawHeight = terminalElement.offsetHeight;
    if (!rawWidth || !rawHeight) {
      return;
    }

    const scale = Math.min(host.clientWidth / rawWidth, host.clientHeight / rawHeight, 1);
    const offsetLeft = Math.max((host.clientWidth - rawWidth * scale) / 2, 0);
    const offsetTop = Math.max((host.clientHeight - rawHeight * scale) / 2, 0);

    terminalElement.style.left = `${offsetLeft}px`;
    terminalElement.style.top = `${offsetTop}px`;
    terminalElement.style.transform = `scale(${scale})`;
  });

  const postViewportSize = useEffectEvent(async (payload: TerminalSize) => {
    if (socketRef.current?.readyState !== WebSocket.OPEN) {
      return;
    }

    await jsonRequest<{ session: SessionSummary }>(
      `/api/sessions/${session.id}/viewers/${viewerIdRef.current}/size`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  });

  const scheduleViewportSync = useEffectEvent((shouldReport = true) => {
    if (viewportFrameRef.current) {
      window.cancelAnimationFrame(viewportFrameRef.current);
      viewportFrameRef.current = null;
    }

    viewportFrameRef.current = window.requestAnimationFrame(() => {
      viewportFrameRef.current = window.requestAnimationFrame(() => {
        viewportFrameRef.current = null;
        const nextSize = updateViewportSize();
        syncScale();
        if (shouldReport && nextSize) {
          void postViewportSize(nextSize);
        }
      });
    });
  });

  const reconnectTerminal = useEffectEvent(() => {
    if (!reconnectEnabledRef.current || socketRef.current || session.state !== 'running') {
      return;
    }

    const terminal = terminalRef.current;
    if (!terminal) {
      return;
    }

    terminal.reset();
    terminal.resize(session.cols, session.rows);
    setConnectionState('connecting');

    const socket = new WebSocket(
      buildWebSocketUrl(`/ws/term/${session.id}?viewerId=${encodeURIComponent(viewerIdRef.current)}`)
    );
    socketRef.current = socket;

    const attachAddon = new AttachAddon(socket);
    attachAddonRef.current = attachAddon;
    terminal.loadAddon(attachAddon);

    socket.addEventListener('open', () => {
      if (!reconnectEnabledRef.current || socketRef.current !== socket) {
        socket.close();
        return;
      }

      setConnectionState('live');
      scheduleViewportSync(true);
    });

    socket.addEventListener('close', () => {
      attachAddon.dispose();
      if (attachAddonRef.current === attachAddon) {
        attachAddonRef.current = null;
      }
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      if (!reconnectEnabledRef.current) {
        return;
      }

      setConnectionState('offline');

      if (session.state === 'running') {
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          reconnectTerminal();
        }, 1500);
      }
    });

    socket.addEventListener('error', () => {
      socket.close();
    });
  });

  const copySnapshot = useEffectEvent(async () => {
    const serializeAddon = serializeAddonRef.current;
    if (!serializeAddon) {
      return;
    }

    const snapshot = serializeAddon.serialize({
      scrollback: scrollbackLines
    });
    await navigator.clipboard.writeText(snapshot);
  });

  const terminateSession = useEffectEvent(async () => {
    if (!window.confirm(t('terminateSessionConfirm', { label: displayLabel }))) {
      return;
    }

    await jsonRequest<{ session: SessionSummary }>(`/api/sessions/${session.id}/terminate`, {
      method: 'POST'
    });
  });

  const removeSession = useEffectEvent(async () => {
    if (!window.confirm(t('removeSessionConfirm', { label: displayLabel }))) {
      return;
    }

    await jsonRequest<void>(`/api/sessions/${session.id}`, {
      method: 'DELETE'
    });
  });

  const searchNext = useEffectEvent(() => {
    if (!deferredSearchTerm) {
      return;
    }
    searchAddonRef.current?.findNext(deferredSearchTerm, SEARCH_OPTIONS);
  });

  const searchPrevious = useEffectEvent(() => {
    if (!deferredSearchTerm) {
      return;
    }
    searchAddonRef.current?.findPrevious(deferredSearchTerm, SEARCH_OPTIONS);
  });

  const clearFloatingDormantTimer = useEffectEvent(() => {
    if (floatingDormantTimerRef.current) {
      window.clearTimeout(floatingDormantTimerRef.current);
      floatingDormantTimerRef.current = null;
    }
  });

  const scheduleFloatingDormant = useEffectEvent((delay = FLOATING_DORMANT_DELAY_MS) => {
    clearFloatingDormantTimer();
    if (chromeMode !== 'floating') {
      return;
    }

    floatingDormantTimerRef.current = window.setTimeout(() => {
      floatingDormantTimerRef.current = null;
      if (chromeMode !== 'floating') {
        return;
      }

      if (chromeHoverRef.current || chromeFocusRef.current) {
        scheduleFloatingDormant();
        return;
      }

      setFloatingDormant(true);
    }, delay);
  });

  const wakeFloatingChrome = useEffectEvent(() => {
    if (chromeMode !== 'floating') {
      return;
    }

    setFloatingDormant(false);
    scheduleFloatingDormant();
  });

  const handleChromePointerEnter = useEffectEvent(() => {
    chromeHoverRef.current = true;
    wakeFloatingChrome();
  });

  const handleChromePointerMove = useEffectEvent(() => {
    if (chromeMode !== 'floating') {
      return;
    }

    chromeHoverRef.current = true;
    setFloatingDormant(false);
    scheduleFloatingDormant();
  });

  const handleChromePointerLeave = useEffectEvent(() => {
    chromeHoverRef.current = false;
    if (chromeMode === 'floating') {
      scheduleFloatingDormant(FLOATING_DORMANT_EXIT_DELAY_MS);
    }
  });

  const handleChromeFocusCapture = useEffectEvent(() => {
    chromeFocusRef.current = true;
    wakeFloatingChrome();
  });

  const handleChromeBlurCapture = useEffectEvent(() => {
    window.requestAnimationFrame(() => {
      chromeFocusRef.current = chromeRef.current?.contains(document.activeElement) ?? false;
      if (!chromeFocusRef.current && chromeMode === 'floating') {
        scheduleFloatingDormant(FLOATING_DORMANT_EXIT_DELAY_MS);
      }
    });
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    reconnectEnabledRef.current = true;

    const terminal = new Terminal({
      allowTransparency: true,
      cursorBlink: true,
      cursorStyle: 'bar',
      allowProposedApi: true,
      fontFamily: TERMINAL_FONT_STACK,
      fontSize: 14,
      lineHeight: 1.28,
      letterSpacing: 0.2,
      scrollback: scrollbackLines,
      theme: ONE_HALF_DARK_THEME,
      cols: session.cols,
      rows: session.rows,
      customGlyphs: true
    });

    const fitAddon = new FitAddon();
    const clipboardAddon = new ClipboardAddon(undefined, new BrowserClipboardProvider());
    const imageAddon = new ImageAddon();
    const ligaturesAddon = new LigaturesAddon();
    const progressAddon = new ProgressAddon();
    const searchAddon = new SearchAddon({
      highlightLimit: 2000
    });
    const serializeAddon = new SerializeAddon();
    const unicode11Addon = new Unicode11Addon();
    const unicodeGraphemesAddon = new UnicodeGraphemesAddon();
    const webLinksAddon = new WebLinksAddon((_event, uri) => {
      window.open(uri, '_blank', 'noopener,noreferrer');
    });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;
    serializeAddonRef.current = serializeAddon;
    searchAddonRef.current = searchAddon;

    terminal.open(host);
    terminal.resize(session.cols, session.rows);
    terminal.focus();

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(clipboardAddon);
    terminal.loadAddon(imageAddon);
    terminal.loadAddon(searchAddon);
    terminal.loadAddon(serializeAddon);
    terminal.loadAddon(progressAddon);
    terminal.loadAddon(unicode11Addon);
    terminal.loadAddon(unicodeGraphemesAddon);
    terminal.loadAddon(webLinksAddon);
    terminal.loadAddon(ligaturesAddon);

    try {
      terminal.loadAddon(new WebglAddon());
    } catch {
      // Default renderer fallback is acceptable.
    }

    progressAddon.onChange((nextState) => {
      startTransition(() => {
        setProgressState(nextState);
      });
    });

    searchAddon.onDidChangeResults(({ resultCount, resultIndex }) => {
      setSearchStats(`${resultIndex > -1 ? resultIndex + 1 : 0} / ${resultCount}`);
    });

    scheduleViewportSync(false);

    void probeTerminalFonts().then(() => {
      scheduleViewportSync(false);
    });

    const observer = new ResizeObserver(() => {
      if (resizeTimerRef.current) {
        window.clearTimeout(resizeTimerRef.current);
      }
      if (settledResizeTimerRef.current) {
        window.clearTimeout(settledResizeTimerRef.current);
      }

      resizeTimerRef.current = window.setTimeout(() => {
        resizeTimerRef.current = null;
        scheduleViewportSync(true);
      }, 80);

      settledResizeTimerRef.current = window.setTimeout(() => {
        settledResizeTimerRef.current = null;
        scheduleViewportSync(true);
      }, 220);
    });

    observer.observe(host);
    reconnectTerminal();

    return () => {
      reconnectEnabledRef.current = false;
      observer.disconnect();

      if (resizeTimerRef.current) {
        window.clearTimeout(resizeTimerRef.current);
      }
      if (settledResizeTimerRef.current) {
        window.clearTimeout(settledResizeTimerRef.current);
      }
      if (viewportFrameRef.current) {
        window.cancelAnimationFrame(viewportFrameRef.current);
        viewportFrameRef.current = null;
      }

      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }

      clearFloatingDormantTimer();

      const socket = socketRef.current;
      socketRef.current = null;
      socket?.close();

      const attachAddon = attachAddonRef.current;
      attachAddonRef.current = null;
      attachAddon?.dispose();

      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
      serializeAddonRef.current = null;
      searchAddonRef.current = null;
    };
  }, [scrollbackLines, session.id]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) {
      return;
    }

    terminal.resize(session.cols, session.rows);
    scheduleViewportSync(false);
  }, [session.cols, session.rows]);

  useEffect(() => {
    const searchAddon = searchAddonRef.current;
    if (!searchAddon) {
      return;
    }

    if (!deferredSearchTerm) {
      searchAddon.clearDecorations();
      setSearchStats('0 / 0');
      return;
    }

    searchAddon.findNext(deferredSearchTerm, SEARCH_OPTIONS);
  }, [deferredSearchTerm]);

  useEffect(() => {
    clearFloatingDormantTimer();
    chromeHoverRef.current = chromeRef.current?.matches(':hover') ?? false;
    chromeFocusRef.current = chromeRef.current?.contains(document.activeElement) ?? false;

    if (chromeMode !== 'floating') {
      setFloatingDormant(false);
      return;
    }

    scheduleFloatingDormant();

    return () => {
      clearFloatingDormantTimer();
    };
  }, [chromeMode]);

  const progressPercent =
    progressState.state === 1 || progressState.state === 2 || progressState.state === 4
      ? `${Math.max(progressState.value, 4)}%`
      : progressState.state === 3
        ? '100%'
        : '0%';

  return (
    <article className="terminal-panel">
      <div
        ref={chromeRef}
        className={`panel-chrome panel-chrome--${chromeMode}${floatingDormant ? ' panel-chrome--dormant' : ''}`}
        onPointerEnter={handleChromePointerEnter}
        onPointerMove={handleChromePointerMove}
        onPointerLeave={handleChromePointerLeave}
        onFocusCapture={handleChromeFocusCapture}
        onBlurCapture={handleChromeBlurCapture}
      >
        {chromeMode === 'floating' && floatingDormant ? (
          <button
            type="button"
            className="panel-chrome__dock"
            aria-label={t('showControlsFor', { label: displayLabel })}
            title={t('showControlsFor', { label: displayLabel })}
            onClick={wakeFloatingChrome}
            onTouchStart={wakeFloatingChrome}
          >
            <span className="panel-chrome__dock-mark" />
            <span className="panel-chrome__dock-label">{displayLabel}</span>
          </button>
        ) : (
          <>
            <header className="terminal-panel__header">
              <div>
                <div className="panel-title-row">
                  <h2>{displayLabel}</h2>
                  <span className={`pill pill--${session.state}`}>{sessionStateLabel(session.state)}</span>
                  <span className={`pill pill--${connectionState}`}>
                    {connectionStateLabel(connectionState)}
                  </span>
                  <span className="pill pill--kind">{presetLabel}</span>
                </div>
                <p className="panel-subtitle">{session.title || session.commandLine || session.cwd}</p>
              </div>

              <div className="panel-actions">
                <div className="panel-mode-actions">
                  <button
                    type="button"
                    className={`ghost-button ghost-button--icon ${chromeMode === 'pinned' ? 'ghost-button--active' : ''}`}
                    title={t('pinTerminalControls')}
                    aria-label={t('pinTerminalControls')}
                    onClick={() => {
                      setFloatingDormant(false);
                      setChromeMode('pinned');
                    }}
                  >
                    <PinTopIcon />
                  </button>
                  <button
                    type="button"
                    className={`ghost-button ghost-button--icon ${chromeMode === 'floating' ? 'ghost-button--active' : ''}`}
                    title={t('floatTerminalControls')}
                    aria-label={t('floatTerminalControls')}
                    onClick={() => {
                      setFloatingDormant(false);
                      setChromeMode('floating');
                    }}
                  >
                    <FloatIcon />
                  </button>
                  <button
                    type="button"
                    className={`ghost-button ghost-button--icon ${chromeMode === 'collapsed' ? 'ghost-button--active' : ''}`}
                    title={
                      chromeMode === 'collapsed'
                        ? t('expandTerminalControls')
                        : t('collapseTerminalControls')
                    }
                    aria-label={
                      chromeMode === 'collapsed'
                        ? t('expandTerminalControls')
                        : t('collapseTerminalControls')
                    }
                    onClick={() => {
                      setFloatingDormant(false);
                      setChromeMode((current) => (current === 'collapsed' ? 'pinned' : 'collapsed'));
                    }}
                  >
                    <CollapseIcon collapsed={chromeMode === 'collapsed'} />
                  </button>
                </div>

                <button
                  type="button"
                  className="ghost-button"
                  onClick={copySnapshot}
                  title={t('copySerializedTerminalSnapshot')}
                >
                  {t('copy')}
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={onUnpin}
                  title={t('closeThisTerminalSurface')}
                >
                  {t('close')}
                </button>
                {session.state === 'running' ? (
                  <button
                    type="button"
                    className="danger-button"
                    onClick={terminateSession}
                    title={t('terminateSessionProcess')}
                  >
                    {t('kill')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={removeSession}
                    title={t('removeTerminatedSession')}
                  >
                    {t('remove')}
                  </button>
                )}
              </div>
            </header>

            {chromeMode !== 'collapsed' ? (
              <div className="panel-chrome__body">
                <div className="panel-meta">
                  <span>{viewportSize.cols} x {viewportSize.rows}</span>
                  <span>{t('viewerCount', { count: session.viewerCount })}</span>
                  <span>{session.cwd}</span>
                </div>

                <div className="panel-search">
                  <input
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    placeholder={t('searchOutput')}
                  />
                  <button type="button" className="ghost-button" onClick={searchPrevious}>
                    {t('prev')}
                  </button>
                  <button type="button" className="ghost-button" onClick={searchNext}>
                    {t('next')}
                  </button>
                  <span>{searchStats}</span>
                </div>

                <div className="panel-progress">
                  <span
                    className={`panel-progress__bar panel-progress__bar--state-${progressState.state}`}
                    style={{ width: progressPercent }}
                  />
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="terminal-shell" ref={hostRef} />
    </article>
  );
}
