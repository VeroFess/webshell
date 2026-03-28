import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode
} from 'react';

import type { SessionKind, SessionState } from '../../shared/protocol';

export type SupportedLanguage = 'en' | 'zh-CN';

type TranslationValue = string | number;
type TranslationParams = Record<string, TranslationValue | undefined>;
type TranslationEntry = string | ((params: TranslationParams) => string);

function defineMessages<T extends Record<string, TranslationEntry>>(
  nextMessages: Record<SupportedLanguage, T>
): Record<SupportedLanguage, T> {
  return nextMessages;
}

const messages = defineMessages({
  en: {
    loading: 'Loading',
    close: 'Close',
    copy: 'Copy',
    go: 'Go',
    prev: 'Prev',
    next: 'Next',
    kill: 'Kill',
    remove: 'Remove',
    launch: 'Launch',
    sessions: 'Sessions',
    preset: 'Preset',
    presetFallback: 'preset',
    label: 'Label',
    commandLine: 'Command Line',
    workingDirectory: 'Working Directory',
    serverWorkspaceRoot: 'Server workspace root',
    workspaceRoot: 'workspace root',
    workspaceRootAction: 'Workspace Root',
    useWorkspaceRoot: 'Use Workspace Root',
    labelPlaceholder: 'owner / repo / ticket',
    commandPlaceholder: 'codex --dangerously-bypass-approvals',
    closeSidebar: 'Close sidebar',
    foldSidebar: 'Fold sidebar',
    openSidebar: 'Open sidebar',
    pinSidebar: 'Pin sidebar',
    unpinSidebar: 'Unpin sidebar',
    openSidebarMenu: 'Open sidebar menu',
    all: 'All',
    open: 'Open',
    live: 'Live',
    noSessionsYet: 'No sessions yet.',
    noActiveTerminal: 'No active terminal',
    emptyStateTitle: 'No active terminal',
    emptyStateDescription: 'Launch or pin a session from the left dock.',
    serverDirectoryPicker: 'Server Directory Picker',
    chooseWorkingDirectoryOnBackendHost: 'Choose a working directory on the backend host',
    useCurrentFolder: 'Use Current Folder',
    serverPath: 'Server Path',
    serverPathPlaceholder: 'E:\\repos\\project or /srv/project',
    upOneLevel: 'Up One Level',
    roots: 'Roots',
    folders: 'Folders',
    noSubdirectories: 'No subdirectories',
    folderIsEmpty: 'This folder is currently empty.',
    loadingDirectories: 'Loading directories...',
    openServerDirectoryBrowser: 'Open the server directory browser.',
    pinTerminalControls: 'Pin terminal controls',
    floatTerminalControls: 'Float terminal controls',
    expandTerminalControls: 'Expand terminal controls',
    collapseTerminalControls: 'Collapse terminal controls',
    copySerializedTerminalSnapshot: 'Copy serialized terminal snapshot',
    closeThisTerminalSurface: 'Close this terminal surface',
    terminateSessionProcess: 'Terminate session process',
    removeTerminatedSession: 'Remove terminated session',
    searchOutput: 'search output',
    showControlsFor: ({ label }) => `Show controls for ${String(label ?? '')}`,
    terminateSessionConfirm: ({ label }) => `Terminate session "${String(label ?? '')}"?`,
    removeSessionConfirm: ({ label }) =>
      `Remove session "${String(label ?? '')}" from the control plane?`,
    sessionsCount: ({ count }) => `${String(count ?? 0)} session${Number(count) === 1 ? '' : 's'}`,
    openCount: ({ count }) => `${String(count ?? 0)} open`,
    viewerCount: ({ count }) => `${String(count ?? 0)} viewer${Number(count) === 1 ? '' : 's'}`,
    viewerCountCompact: ({ count }) => `${String(count ?? 0)}v`,
    activeTerminalCount: ({ count }) =>
      `${String(count ?? 0)} active terminal${Number(count) === 1 ? '' : 's'}`,
    runChip: ({ count }) => `run ${String(count ?? 0)}`,
    watchChip: ({ count }) => `watch ${String(count ?? 0)}`,
    sessionStateStarting: 'starting',
    sessionStateRunning: 'running',
    sessionStateExited: 'exited',
    sessionStateFailed: 'failed',
    connectionStateConnecting: 'connecting',
    connectionStateLive: 'live',
    connectionStateOffline: 'offline',
    presetCodexLabel: 'Codex',
    presetCodexDescription: 'Launch Codex inside a persistent interactive shell.',
    presetClaudeLabel: 'Claude',
    presetClaudeDescription: 'Launch Claude CLI inside a persistent interactive shell.',
    presetShellLabel: 'Shell',
    presetShellDescription: 'Plain interactive shell session for manual control.',
    presetCustomLabel: 'Custom',
    presetCustomDescription: 'Run any command line inside a persistent interactive shell.',
    errorFailedToCreateSession: 'Failed to create session',
    errorFailedToLoadDirectories: 'Failed to load directories',
    errorCustomSessionRequiresCommandLine: 'Custom sessions require a command line.',
    errorUnknownPreset: ({ preset }) => `Unknown preset: ${String(preset ?? '')}`,
    errorCwdDoesNotExist: ({ path }) => `Working directory does not exist: ${String(path ?? '')}`,
    errorDirectoryDoesNotExist: ({ path }) => `Directory does not exist: ${String(path ?? '')}`,
    errorPathIsNotDirectory: ({ path }) => `Path is not a directory: ${String(path ?? '')}`,
    errorTerminateBeforeRemoval: 'Running sessions must be terminated before removal.'
  },
  'zh-CN': {
    loading: '加载中',
    close: '关闭',
    copy: '复制',
    go: '进入',
    prev: '上一个',
    next: '下一个',
    kill: '终止',
    remove: '移除',
    launch: '启动',
    sessions: '会话',
    preset: '预设',
    presetFallback: '预设',
    label: '标签',
    commandLine: '命令行',
    workingDirectory: '工作目录',
    serverWorkspaceRoot: '服务器工作区根目录',
    workspaceRoot: '工作区根目录',
    workspaceRootAction: '工作区根目录',
    useWorkspaceRoot: '使用工作区根目录',
    labelPlaceholder: '负责人 / 仓库 / 工单',
    commandPlaceholder: 'codex --dangerously-bypass-approvals',
    closeSidebar: '关闭侧边栏',
    foldSidebar: '折叠侧边栏',
    openSidebar: '展开侧边栏',
    pinSidebar: '固定侧边栏',
    unpinSidebar: '取消固定侧边栏',
    openSidebarMenu: '打开侧边栏菜单',
    all: '全部',
    open: '打开',
    live: '运行',
    noSessionsYet: '还没有会话。',
    noActiveTerminal: '没有活动终端',
    emptyStateTitle: '没有活动终端',
    emptyStateDescription: '从左侧面板启动或固定一个会话。',
    serverDirectoryPicker: '服务器目录选择器',
    chooseWorkingDirectoryOnBackendHost: '在后端主机上选择工作目录',
    useCurrentFolder: '使用当前目录',
    serverPath: '服务器路径',
    serverPathPlaceholder: 'E:\\repos\\project 或 /srv/project',
    upOneLevel: '上一级',
    roots: '根目录',
    folders: '文件夹',
    noSubdirectories: '没有子目录',
    folderIsEmpty: '当前文件夹为空。',
    loadingDirectories: '正在加载目录...',
    openServerDirectoryBrowser: '打开服务器目录浏览器。',
    pinTerminalControls: '固定终端控制条',
    floatTerminalControls: '悬浮终端控制条',
    expandTerminalControls: '展开终端控制条',
    collapseTerminalControls: '折叠终端控制条',
    copySerializedTerminalSnapshot: '复制终端序列化快照',
    closeThisTerminalSurface: '关闭这个终端视图',
    terminateSessionProcess: '终止会话进程',
    removeTerminatedSession: '移除已结束会话',
    searchOutput: '搜索输出',
    showControlsFor: ({ label }) => `显示 ${String(label ?? '')} 的控制条`,
    terminateSessionConfirm: ({ label }) => `要终止会话“${String(label ?? '')}”吗？`,
    removeSessionConfirm: ({ label }) =>
      `要从控制平面中移除会话“${String(label ?? '')}”吗？`,
    sessionsCount: ({ count }) => `${String(count ?? 0)} 个会话`,
    openCount: ({ count }) => `展开 ${String(count ?? 0)}`,
    viewerCount: ({ count }) => `${String(count ?? 0)} 个查看端`,
    viewerCountCompact: ({ count }) => `${String(count ?? 0)} 人`,
    activeTerminalCount: ({ count }) => `${String(count ?? 0)} 个活动终端`,
    runChip: ({ count }) => `运行 ${String(count ?? 0)}`,
    watchChip: ({ count }) => `查看 ${String(count ?? 0)}`,
    sessionStateStarting: '启动中',
    sessionStateRunning: '运行中',
    sessionStateExited: '已退出',
    sessionStateFailed: '失败',
    connectionStateConnecting: '连接中',
    connectionStateLive: '在线',
    connectionStateOffline: '离线',
    presetCodexLabel: 'Codex',
    presetCodexDescription: '在常驻交互式 shell 中启动 Codex。',
    presetClaudeLabel: 'Claude',
    presetClaudeDescription: '在常驻交互式 shell 中启动 Claude CLI。',
    presetShellLabel: '终端',
    presetShellDescription: '启动一个普通交互式 shell 会话，用于手动控制。',
    presetCustomLabel: '自定义',
    presetCustomDescription: '在常驻交互式 shell 中运行任意命令行。',
    errorFailedToCreateSession: '创建会话失败',
    errorFailedToLoadDirectories: '加载目录失败',
    errorCustomSessionRequiresCommandLine: '自定义会话必须填写命令行。',
    errorUnknownPreset: ({ preset }) => `未知预设：${String(preset ?? '')}`,
    errorCwdDoesNotExist: ({ path }) => `工作目录不存在：${String(path ?? '')}`,
    errorDirectoryDoesNotExist: ({ path }) => `目录不存在：${String(path ?? '')}`,
    errorPathIsNotDirectory: ({ path }) => `路径不是目录：${String(path ?? '')}`,
    errorTerminateBeforeRemoval: '运行中的会话必须先终止后才能移除。'
  }
});

type TranslationKey = keyof typeof messages.en;

const presetLabelKeys: Record<SessionKind, TranslationKey> = {
  codex: 'presetCodexLabel',
  claude: 'presetClaudeLabel',
  shell: 'presetShellLabel',
  custom: 'presetCustomLabel'
};

const presetDescriptionKeys: Record<SessionKind, TranslationKey> = {
  codex: 'presetCodexDescription',
  claude: 'presetClaudeDescription',
  shell: 'presetShellDescription',
  custom: 'presetCustomDescription'
};

const sessionStateKeys: Record<SessionState, TranslationKey> = {
  starting: 'sessionStateStarting',
  running: 'sessionStateRunning',
  exited: 'sessionStateExited',
  failed: 'sessionStateFailed'
};

const connectionStateKeys = {
  connecting: 'connectionStateConnecting',
  live: 'connectionStateLive',
  offline: 'connectionStateOffline'
} as const;

const defaultEnglishPresetLabels: Record<SessionKind, string> = {
  codex: 'Codex',
  claude: 'Claude',
  shell: 'Shell',
  custom: 'Custom'
};

function interpolate(template: string, params: TranslationParams = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, token: string) => String(params[token] ?? ''));
}

function resolveMessage(
  language: SupportedLanguage,
  key: TranslationKey,
  params: TranslationParams = {}
): string {
  const entry = messages[language][key];
  return typeof entry === 'function' ? entry(params) : interpolate(entry, params);
}

export function detectBrowserLanguage(): SupportedLanguage {
  if (typeof navigator === 'undefined') {
    return 'en';
  }

  const candidates = [...(navigator.languages || []), navigator.language].filter(Boolean);
  for (const candidate of candidates) {
    const normalized = candidate.toLowerCase();
    if (normalized.startsWith('zh')) {
      return 'zh-CN';
    }
    if (normalized.startsWith('en')) {
      return 'en';
    }
  }

  return 'en';
}

function localizeSessionLabel(
  translatedPresetLabel: string,
  kind: SessionKind,
  label: string
): string {
  const fallbackPresetLabel = defaultEnglishPresetLabels[kind];
  if (label === fallbackPresetLabel) {
    return translatedPresetLabel;
  }

  if (label.startsWith(`${fallbackPresetLabel} `)) {
    const suffix = label.slice(fallbackPresetLabel.length);
    if (/^\s+\d{1,2}:\d{2}:\d{2}$/.test(suffix)) {
      return `${translatedPresetLabel}${suffix}`;
    }
  }

  return label;
}

function localizeErrorMessage(
  translate: (key: TranslationKey, params?: TranslationParams) => string,
  message: string
): string {
  if (message === 'Failed to create session') {
    return translate('errorFailedToCreateSession');
  }
  if (message === 'Failed to load directories') {
    return translate('errorFailedToLoadDirectories');
  }
  if (message === 'custom sessions require a command line') {
    return translate('errorCustomSessionRequiresCommandLine');
  }
  if (message === 'running sessions must be terminated before removal') {
    return translate('errorTerminateBeforeRemoval');
  }
  if (message.startsWith('unknown preset: ')) {
    return translate('errorUnknownPreset', {
      preset: message.slice('unknown preset: '.length)
    });
  }
  if (message.startsWith('cwd does not exist: ')) {
    return translate('errorCwdDoesNotExist', {
      path: message.slice('cwd does not exist: '.length)
    });
  }
  if (message.startsWith('directory does not exist: ')) {
    return translate('errorDirectoryDoesNotExist', {
      path: message.slice('directory does not exist: '.length)
    });
  }
  if (message.startsWith('path is not a directory: ')) {
    return translate('errorPathIsNotDirectory', {
      path: message.slice('path is not a directory: '.length)
    });
  }

  return message;
}

interface I18nContextValue {
  language: SupportedLanguage;
  t(key: TranslationKey, params?: TranslationParams): string;
  presetLabel(kind: SessionKind, fallback?: string): string;
  presetDescription(kind: SessionKind, fallback?: string): string;
  sessionStateLabel(state: SessionState): string;
  connectionStateLabel(state: keyof typeof connectionStateKeys): string;
  sessionLabel(kind: SessionKind, label: string): string;
  localizeError(message: string): string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const language = useMemo(detectBrowserLanguage, []);

  const value = useMemo<I18nContextValue>(() => {
    const translate = (key: TranslationKey, params?: TranslationParams) =>
      resolveMessage(language, key, params);

    return {
      language,
      t: translate,
      presetLabel: (kind, fallback) => {
        const key = presetLabelKeys[kind];
        return key ? translate(key) : fallback || '';
      },
      presetDescription: (kind, fallback) => {
        const key = presetDescriptionKeys[kind];
        return key ? translate(key) : fallback || '';
      },
      sessionStateLabel: (state) => translate(sessionStateKeys[state]),
      connectionStateLabel: (state) => translate(connectionStateKeys[state]),
      sessionLabel: (kind, label) => localizeSessionLabel(translate(presetLabelKeys[kind]), kind, label),
      localizeError: (message) => localizeErrorMessage(translate, message)
    };
  }, [language]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return context;
}
