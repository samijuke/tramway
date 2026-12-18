import type { Bootstrap, Config, ExportBundle, Host, ImportPreview, ImportResult, LogState, Settings, ShellProfile, Site } from "./types";

// Wails injects window.go at runtime; no generated bindings needed.
type GoApp = Record<string, (...args: any[]) => Promise<any>>;

/**
 * Every binding is reached through this proxy so a missing or not-yet-injected
 * method rejects instead of throwing synchronously — a synchronous throw inside
 * a React effect tears the whole terminal down.
 */
function go(): GoApp {
  const app = (window as any).go?.main?.App;
  return new Proxy({} as GoApp, {
    get(_t, name: string) {
      return (...args: any[]) => {
        const fn = app?.[name];
        if (typeof fn !== "function") {
          return Promise.reject(new Error(`Le pont applicatif n'expose pas « ${name} »`));
        }
        try {
          return Promise.resolve(fn(...args));
        } catch (e) {
          return Promise.reject(e);
        }
      };
    },
  });
}

/** Everything the window exposes about the Wails bridge, for diagnostics. */
export function bridgeReport(): string {
  const w = window as any;
  const related = Object.keys(w).filter((k) => /wails|^go$|runtime/i.test(k));
  return [
    `window.go            : ${typeof w.go}`,
    `window.go.main       : ${w.go ? typeof w.go.main : "—"}`,
    `window.go.main.App   : ${w.go?.main ? typeof w.go.main.App : "—"}`,
    `window.runtime       : ${typeof w.runtime}`,
    `window.wails         : ${typeof w.wails}`,
    `window.wailsbindings : ${typeof w.wailsbindings}`,
    `clés liées à Wails   : ${related.join(", ") || "aucune"}`,
    `URL                  : ${location.href}`,
    `UA                   : ${navigator.userAgent}`,
  ].join("\n");
}

export class BridgeError extends Error {
  report: string;
  constructor(message: string) {
    super(message);
    this.report = bridgeReport();
  }
}

/**
 * Wails injects window.go from its own runtime script, which may land after
 * this module. Poll for it, but give up loudly rather than hanging on a blank
 * window forever.
 */
const ready = new Promise<void>((resolve, reject) => {
  const started = Date.now();
  const check = () => {
    if ((window as any).go?.main?.App) return resolve();
    if (Date.now() - started > 6000) {
      return reject(new BridgeError("Le pont applicatif Wails n'a pas été injecté dans la page."));
    }
    setTimeout(check, 25);
  };
  check();
});

export const apiReady = ready;

export const api = {
  bootstrap: (): Promise<Bootstrap> => go().Bootstrap(),
  saveSettings: (s: Settings): Promise<Config> => go().SaveSettings(s),
  upsertSite: (s: Site): Promise<Config> => go().UpsertSite(s),
  deleteSite: (id: string): Promise<Config> => go().DeleteSite(id),
  reorderSites: (ids: string[]): Promise<Config> => go().ReorderSites(ids),
  upsertHost: (h: Host): Promise<Config> => go().UpsertHost(h),
  deleteHost: (id: string): Promise<Config> => go().DeleteHost(id),

  connect: (h: Host, secret: string, cols: number, rows: number): Promise<string> =>
    go().Connect(h, secret, cols, rows),
  listShells: (): Promise<ShellProfile[] | null> => go().ListShells(),
  openLocal: (shellId: string, cols: number, rows: number): Promise<string> => go().OpenLocal(shellId, cols, rows),
  attach: (id: string): Promise<void> => go().Attach(id),
  send: (id: string, data: string): Promise<void> => go().Send(id, data),
  resize: (id: string, cols: number, rows: number): Promise<void> => go().Resize(id, cols, rows),
  disconnect: (id: string): Promise<void> => go().Disconnect(id),
  forgetHostKey: (address: string, port: number): Promise<void> => go().ForgetHostKey(address, port),

  history: (hostId: string): Promise<string[] | null> => go().History(hostId),
  addHistory: (hostId: string, cmd: string): Promise<void> => go().AddHistory(hostId, cmd),
  clearHistory: (hostId: string): Promise<void> => go().ClearHistory(hostId),

  toggleLog: (id: string, hostName: string): Promise<LogState> => go().ToggleLog(id, hostName),
  logState: (id: string): Promise<LogState> => go().LogState(id),
  saveBuffer: (hostName: string, content: string): Promise<string> => go().SaveBuffer(hostName, content),

  exportCarnet: (includeHistory: boolean): Promise<string> => go().ExportCarnet(includeHistory),
  pickCarnet: (): Promise<ImportPreview | null> => go().PickCarnet(),
  importCarnet: (b: ExportBundle, mode: "merge" | "replace", withHistory: boolean): Promise<ImportResult> =>
    go().ImportCarnet(b, mode, withHistory),

  pickKeyFile: (): Promise<string> => go().PickKeyFile(),
  pickLogDir: (): Promise<string> => go().PickLogDir(),
  readClipboard: (): Promise<string> => go().ReadClipboard(),
  writeClipboard: (t: string): Promise<void> => go().WriteClipboard(t),
  openFolder: (p: string): Promise<void> => go().OpenFolder(p),
  getLogDir: (): Promise<string> => go().GetLogDir(),

  setWindowTheme: (t: string): Promise<void> => go().SetWindowTheme(t),
  minimise: (): Promise<void> => go().MinimiseWindow(),
  toggleMaximise: (): Promise<void> => go().ToggleMaximise(),
  close: (): Promise<void> => go().CloseWindow(),
};

/**
 * Subscribes to a backend event and returns what removes this subscription,
 * and only this one: EventsOff would drop every listener of the event, so
 * closing one tab used to leave all the others deaf to their output.
 */
export function on(event: string, cb: (data: any) => void): () => void {
  const w = window as any;
  if (!w.runtime?.EventsOn) return () => {};
  const off = w.runtime.EventsOn(event, cb);
  return typeof off === "function" ? off : () => {};
}

/** Decode the base64 payload Go sends for terminal output. */
export function decodeB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
