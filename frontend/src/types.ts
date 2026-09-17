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

export interface Tab {
  id: string;          // session id
  host: Host;
  title: string;
  status: "connecting" | "connected" | "closed" | "error";
  message?: string;
  logging: boolean;
  logPath?: string;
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

export const SITE_COLORS = [
  "#7C9CFF", "#5BC9A8", "#F5A15B", "#E8739B",
  "#A78BFA", "#4FC3F7", "#E4C15B", "#8CC46C",
];
