export interface Settings {
  theme: "dark" | "light" | "system";
  fontFamily: string;
  fontSize: number;
  scrollback: number;
  autoLog: boolean;
  logDir: string;
  logMode: "clean" | "raw";
  keepalive: number;
  cursorStyle: "bar" | "block" | "underline";
  defaultShell: string;
}

/** A local shell detected on the machine (PowerShell, cmd, WSL…). */
export interface ShellProfile {
  id: string;
  name: string;
  command: string;
  kind: "powershell" | "cmd" | "wsl" | "bash" | "shell";
}

export interface Site {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
  order: number;
}

export interface Host {
  id: string;
  name: string;
  address: string;
  port: number;
  username: string;
  siteId: string;
  auth: "password" | "key" | "agent";
  keyPath: string;
  legacy: boolean;
  notes: string;
  order: number;
  lastUsed: number;
}

export interface Config {
  settings: Settings;
  sites: Site[];
  hosts: Host[];
}

export interface Bootstrap {
  config: Config;
  dataDir: string;
  logDir: string;
  version: string;
  platform: string;
  legacyAlgorithms: Record<string, string[]>;
}

export interface LogState {
  active: boolean;
  path: string;
}

export interface ExportBundle {
  format: string;
  version: number;
  exportedAt: string;
  appVersion: string;
  sites: Site[];
  hosts: Host[];
  history?: Record<string, string[]>;
}

export interface ImportPreview {
  path: string;
  bundle: ExportBundle;
  siteCount: number;
  hostCount: number;
  hasHistory: boolean;
}

export interface ImportResult {
  config: Config;
  sitesAdded: number;
  sitesMerged: number;
  hostsAdded: number;
  hostsSkipped: number;
  historyHosts: number;
}

/**
 * One terminal on screen. Its id is stable for as long as it is shown; the
 * backend session behind it changes when it is reconnected, so the scrollback
 * survives a reconnection.
 */
export interface Pane {
  id: string;
  sessionId: string;
  kind: "ssh" | "local";
  /** For a local shell, a stand-in carrying the shell's name. */
  host: Host;
  shell?: ShellProfile;
  title: string;
  status: "connecting" | "connected" | "closed" | "error";
  message?: string;
  /** When the session went away, for the disconnection notice. */
  closedAt?: number;
  /** The user put the disconnection notice aside to read the terminal. */
  noticeHidden?: boolean;
  logging: boolean;
  logPath?: string;
}

/** How the panes of a tab share its area: a binary tree of splits. */
export type Layout =
  | { type: "leaf"; pane: string }
  | { type: "split"; dir: "row" | "col"; ratio: number; a: Layout; b: Layout };

/** What the tab strip shows: one or more panes laid out together. */
export interface Group {
  id: string;
  root: Layout;
  /** The pane keystrokes and toolbar actions go to. */
  focus: string;
}

export const emptyHost = (siteId = ""): Host => ({
  id: "",
  name: "",
  address: "",
  port: 22,
  username: "",
  siteId,
  auth: "password",
  keyPath: "",
  legacy: false,
  notes: "",
  order: 0,
  lastUsed: 0,
});

/** Two rows of eight, by hue; any other colour can be picked by hand. */
export const SITE_COLORS = [
  "#7C9CFF", "#4FC3F7", "#2DD4BF", "#5BC9A8", "#8CC46C", "#B5D334", "#E4C15B", "#F5A15B",
  "#F07D5A", "#EF5B5B", "#E8739B", "#D96FD3", "#A78BFA", "#6E8BBF", "#B08968", "#94A3B8",
];
