import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import { api, decodeB64, on } from "../api";
import type { Host, Settings } from "../types";
import { IconClose } from "../icons";

export interface TermHandle {
  focus(): void;
  fit(): void;
  paste(): void;
  copySelection(): void;
  openFind(): void;
  clear(): void;
  bufferText(): string;
  write(data: string): void;
}

const darkTheme = {
  background: "#00000000",
  foreground: "#e2e2ea",
  cursor: "#7c9cff",
  cursorAccent: "#0d0d11",
  selectionBackground: "rgba(124,156,255,0.32)",
  black: "#1b1b22", red: "#ff6b81", green: "#5bc9a8", yellow: "#e4c15b",
  blue: "#7c9cff", magenta: "#c08cff", cyan: "#4fc3f7", white: "#c9c9d4",
  brightBlack: "#5a5a68", brightRed: "#ff8a9c", brightGreen: "#7fdcc0", brightYellow: "#f0d37a",
  brightBlue: "#9db4ff", brightMagenta: "#d0abff", brightCyan: "#7fd7ff", brightWhite: "#f2f2f7",
};

const lightTheme = {
  background: "#00000000",
  foreground: "#1d1d24",
  cursor: "#3b6bdb",
  cursorAccent: "#ffffff",
  selectionBackground: "rgba(59,107,219,0.22)",
  black: "#25252c", red: "#c73a52", green: "#117a5c", yellow: "#8a6a10",
  blue: "#2f5fd0", magenta: "#7b45c9", cyan: "#0d7597", white: "#d8d8e0",
  brightBlack: "#6d6d7a", brightRed: "#d6455c", brightGreen: "#17966f", brightYellow: "#a6801a",
  brightBlue: "#3b6bdb", brightMagenta: "#8f55e0", brightCyan: "#1188b0", brightWhite: "#101016",
};

interface Props {
  /** The backend session; it changes when the pane is reconnected. */
  sessionId: string;
  /** A local shell has its own history and line editing: leave Alt+arrows alone. */
  kind: "ssh" | "local";
  host: Host;
  settings: Settings;
  /** Resolved theme, passed down rather than read from the DOM. */
  theme: "dark" | "light";
  /** On screen (its tab is the current one). */
  visible: boolean;
  /** The pane keystrokes go to. */
  focused: boolean;
  onFocus: () => void;
  /** Enter pressed in a terminal whose session has ended. */
  onReconnect: () => void;
  onToast: (msg: string, kind?: "ok" | "error" | "info") => void;
}

const isPrintable = (d: string) => {
  if (d.length === 0) return false;
  const c = d.charCodeAt(0);
  return c >= 0x20 && c !== 0x7f;
};

const TerminalView = forwardRef<TermHandle, Props>(function TerminalView(
  { sessionId, kind, host, settings, theme, visible, focused, onFocus, onReconnect, onToast },
  ref,
) {
  const holder = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const typed = useRef("");
  const hist = useRef<string[]>([]);
  const histIdx = useRef(-1);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const findInput = useRef<HTMLInputElement>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  // The terminal effect runs once per session; the equipment can gain an id
  // later, when an ad-hoc connection is saved to the address book.
  const hostIdRef = useRef(host.id);
  hostIdRef.current = host.id;
  // The terminal outlives its sessions: handlers read the current one here.
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const closed = useRef(false);
  const localRef = useRef(kind === "local");
  localRef.current = kind === "local";
  const cb = useRef({ onFocus, onReconnect });
  cb.current = { onFocus, onReconnect };

  useImperativeHandle(ref, () => ({
    focus: () => term.current?.focus(),
    fit: () => fit.current?.fit(),
    paste: () => doPaste(),
    copySelection: () => doCopy(),
    openFind: () => { setFindOpen(true); setTimeout(() => findInput.current?.select(), 20); },
    clear: () => term.current?.clear(),
    bufferText: () => readBuffer(),
    write: (d: string) => term.current?.write(d),
  }));

  function readBuffer(): string {
    const t = term.current;
    if (!t) return "";
    const buf = t.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buf.length; i++) {
      const line = buf.getLine(i);
      if (line) lines.push(line.translateToString(true));
    }
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    return lines.join("\r\n");
  }

  async function doPaste() {
    const text = await api.readClipboard();
    if (!text) return;
    // Bracketed paste is handled by xterm's own paste path.
    term.current?.paste(text);
  }

  function doCopy() {
    const sel = term.current?.getSelection();
    if (sel) api.writeClipboard(sel);
  }

  // ---- create the terminal once per pane ----
  useEffect(() => {
    if (!holder.current) return;
    const t = new Terminal({
      allowProposedApi: true,
      allowTransparency: true,
      fontFamily: settings.fontFamily,
      fontSize: settings.fontSize,
      lineHeight: 1.18,
      letterSpacing: 0,
      scrollback: settings.scrollback,
      cursorBlink: true,
      cursorStyle: settings.cursorStyle,
      macOptionIsMeta: false,
      rightClickSelectsWord: false,
      theme: themeRef.current === "light" ? lightTheme : darkTheme,
      windowsPty: { backend: "conpty" },
    });
    const f = new FitAddon();
    const s = new SearchAddon();
    t.loadAddon(f);
    t.loadAddon(s);
    try {
      const u = new Unicode11Addon();
      t.loadAddon(u);
      t.unicode.activeVersion = "11";
    } catch { /* optional */ }
    t.open(holder.current);
    // WebGL gives a 60 fps terminal, but some older Intel drivers in the
    // field render nothing at all; localStorage flag "tramway.disableWebgl"
    // forces the DOM renderer as an escape hatch.
    let noGl = false;
    try { noGl = localStorage.getItem("tramway.disableWebgl") === "1"; } catch { /* ignore */ }
    if (!noGl) {
      try {
        const gl = new WebglAddon();
        gl.onContextLoss(() => gl.dispose());
        t.loadAddon(gl);
      } catch { /* falls back to the DOM renderer */ }
    }

    term.current = t;
    fit.current = f;
    search.current = s;

    try { f.fit(); } catch { /* not laid out yet */ }

    // ---- outgoing keystrokes ----
    t.onData((d) => {
      if (closed.current) {
        // Nothing is listening any more: Enter starts a new session in place.
        if (d === "\r") cb.current.onReconnect();
        return;
      }
      api.send(sessionRef.current, d).catch(() => {});
      if (localRef.current) return; // the shell keeps its own history
      // track the current input line so it can be stored in local history
      if (d === "\r") {
        const cmd = typed.current.trim();
        if (cmd && hostIdRef.current) api.addHistory(hostIdRef.current, cmd).catch(() => {});
        if (cmd) {
          hist.current = [...hist.current.filter((c) => c !== cmd), cmd];
        }
        typed.current = "";
        histIdx.current = -1;
      } else if (d === "\x7f" || d === "\b") {
        typed.current = typed.current.slice(0, -1);
      } else if (d === "\x15" || d === "\x03" || d === "\x1b") {
        typed.current = "";
        histIdx.current = -1;
      } else if (isPrintable(d)) {
        typed.current += d;
      }
    });

    t.onSelectionChange(() => {
      // PuTTY habit: selecting already puts the text on the clipboard
      const sel = t.getSelection();
      if (sel && sel.length > 0) api.writeClipboard(sel);
    });

    // ---- key handling ----
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;

      if (e.ctrlKey && e.shiftKey && (e.key === "C" || e.key === "c")) { doCopy(); return false; }
      if (e.ctrlKey && e.shiftKey && (e.key === "V" || e.key === "v")) { doPaste(); return false; }
      if (e.ctrlKey && (e.key === "f" || e.key === "F") && !e.shiftKey) {
        setFindOpen(true);
        setTimeout(() => findInput.current?.select(), 20);
        return false;
      }
      if (e.key === "Escape" && findOpen) { setFindOpen(false); return false; }

      // Alt + arrows: local, per-device command history
      if (e.altKey && !e.shiftKey && !localRef.current && !closed.current && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        const list = hist.current;
        if (list.length === 0) return false;
        if (e.key === "ArrowUp") {
          histIdx.current = histIdx.current < 0 ? list.length - 1 : Math.max(0, histIdx.current - 1);
        } else {
          if (histIdx.current < 0) return false;
          histIdx.current = histIdx.current + 1;
          if (histIdx.current >= list.length) {
            histIdx.current = -1;
            api.send(sessionRef.current, "\x05\x15").catch(() => {});
            typed.current = "";
            return false;
          }
        }
        const cmd = list[histIdx.current];
        // Ctrl+E then Ctrl+U clears the current line on IOS, ProCurve and readline alike
        api.send(sessionRef.current, "\x05\x15" + cmd).catch(() => {});
        typed.current = cmd;
        return false;
      }
      return true;
    });

    // right-click pastes, like PuTTY
    const el = holder.current;
    const ctx = (e: MouseEvent) => { e.preventDefault(); doPaste(); };
    el.addEventListener("contextmenu", ctx);

    // clicking into a pane makes it the one keystrokes go to
    const onTextareaFocus = () => cb.current.onFocus();
    t.textarea?.addEventListener("focus", onTextareaFocus);

    // ---- resizing ----
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        try { f.fit(); } catch { /* hidden tab */ }
      });
    });
    ro.observe(el);
    const offResize = t.onResize(({ cols, rows }) => { api.resize(sessionRef.current, cols, rows).catch(() => {}); });

    return () => {
      offResize.dispose();
      ro.disconnect(); cancelAnimationFrame(raf);
      el.removeEventListener("contextmenu", ctx);
      t.textarea?.removeEventListener("focus", onTextareaFocus);
      t.dispose();
      term.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- wire the current session ----
  const firstSession = useRef(true);
  useEffect(() => {
    const t = term.current;
    if (!t) return;
    closed.current = false;
    if (!firstSession.current) {
      const at = new Date().toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" });
      t.write(`\x1b[38;5;245m── nouvelle session · ${at} ──\x1b[0m\r\n`);
    }
    firstSession.current = false;

    const offData = on("term:data", (p: { id: string; data: string }) => {
      if (p.id !== sessionId) return;
      t.write(decodeB64(p.data));
    });
    const offStatus = on("term:status", (p: { id: string; status: string; message: string }) => {
      if (p.id !== sessionId) return;
      if (p.status === "closed") {
        if (closed.current) return;
        closed.current = true;
        const why = p.message ? ` · ${p.message}` : "";
        t.write(`\r\n\x1b[38;5;203m── session terminée${why} ──\x1b[0m\r\n\x1b[38;5;245mEntrée pour reconnecter\x1b[0m\r\n`);
      } else if (p.status === "error" && p.message) {
        onToast(p.message, "error");
      }
    });

    // Only now that the listeners are wired may the backend flush what the
    // device already sent; then tell it the real size of this pane.
    api.attach(sessionId).catch(() => {});
    api.resize(sessionId, t.cols, t.rows).catch(() => {});

    return () => { offData(); offStatus(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Local history follows the equipment: an ad-hoc session has none until it
  // is saved, and picks the saved list up as soon as it is.
  useEffect(() => {
    if (!host.id) return;
    api.history(host.id).then((h) => { hist.current = h ?? []; }).catch(() => {});
  }, [host.id]);

  // ---- live settings ----
  useEffect(() => {
    const t = term.current;
    if (!t) return;
    t.options.fontFamily = settings.fontFamily;
    t.options.fontSize = settings.fontSize;
    t.options.scrollback = settings.scrollback;
    t.options.cursorStyle = settings.cursorStyle;
    t.options.theme = theme === "light" ? lightTheme : darkTheme;
    // the WebGL renderer caches glyph colours; force a repaint of every row
    try { t.refresh(0, t.rows - 1); } catch { /* not attached */ }
    try { fit.current?.fit(); } catch { /* hidden */ }
  }, [settings.fontFamily, settings.fontSize, settings.scrollback, settings.cursorStyle, theme]);

  useEffect(() => {
    if (!visible) return;
    const id = setTimeout(() => {
      try { fit.current?.fit(); } catch { /* ignore */ }
      if (focused) term.current?.focus();
    }, 30);
    return () => clearTimeout(id);
  }, [visible, focused]);

  const runFind = (back: boolean) => {
    if (!findText) return;
    const opts = { decorations: { activeMatchBackground: "#7c9cff", matchOverviewRuler: "#7c9cff", activeMatchColorOverviewRuler: "#7c9cff" } };
    if (back) search.current?.findPrevious(findText, opts);
    else search.current?.findNext(findText, opts);
  };

  return (
    <div className="term-wrap">
      {findOpen && (
        <div className="find-bar">
          <input
            ref={findInput}
            value={findText}
            placeholder="Rechercher…"
            onChange={(e) => { setFindText(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); runFind(e.shiftKey); }
              if (e.key === "Escape") { setFindOpen(false); term.current?.focus(); }
            }}
          />
          <button onClick={() => runFind(true)} title="Précédent (Maj+Entrée)">↑</button>
          <button onClick={() => runFind(false)} title="Suivant (Entrée)">↓</button>
          <button onClick={() => { setFindOpen(false); search.current?.clearDecorations(); term.current?.focus(); }}><IconClose /></button>
        </div>
      )}
      <div ref={holder} style={{ height: "100%", width: "100%" }} />
    </div>
  );
});

export default TerminalView;
