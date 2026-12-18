import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, apiReady, bridgeReport, BridgeError, on } from "./api";
import type { Bootstrap, Config, Group, Host, Pane, Settings, ShellProfile, Site } from "./types";
import { emptyHost } from "./types";
import { leaf, leaves, measure, neighbour, removeLeaf, setRatio, splitAt } from "./layout";
import Sidebar from "./components/Sidebar";
import CommandPalette from "./components/CommandPalette";
import { ConnectDialog, HostDialog, SettingsDialog, SiteDialog } from "./components/Dialogs";
import DataDialog from "./components/DataDialog";
import TerminalView, { type TermHandle } from "./components/TerminalView";
import { DisconnectBanner, DisconnectNotice } from "./components/DisconnectNotice";
import {
  IconBookmark, IconClose, IconCopy, IconDetach, IconMaximise, IconMinimise, IconPaste, IconPlus, IconPower,
  IconRecord, IconRefresh, IconSave, IconSearch, IconSplitDown, IconSplitRight, IconTerminal, IconTram, IconTrash,
} from "./icons";

interface Toast {
  id: number;
  msg: string;
  kind: "ok" | "error" | "info";
  action?: { label: string; run: () => void };
  /** The pane a disconnection toast is about: it goes once the pane is back. */
  paneId?: string;
}

/** Where a session being opened should appear. */
type Intent =
  | { mode: "tab" }
  | { mode: "split"; paneId: string; dir: "row" | "col" }
  | { mode: "replace"; paneId: string };

/** The accent of a local shell: neutral, sites keep the colours. */
const LOCAL_ACCENT = "#94A3B8";

let paneSeq = 0;
const newPaneId = () => `p${++paneSeq}`;
const newGroupId = () => `g${++paneSeq}`;

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [panes, setPanes] = useState<Pane[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [shells, setShells] = useState<ShellProfile[]>([]);
  const [palette, setPalette] = useState<{ intent: Intent; title?: string } | null>(null);
  const [hostDialog, setHostDialog] = useState<Host | null>(null);
  // when set, the equipment saved from the dialog is bound to this open pane
  const [bindToPane, setBindToPane] = useState<string | null>(null);
  const [siteDialog, setSiteDialog] = useState<{ site: Site | null } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [connectTarget, setConnectTarget] = useState<{ host: Host; intent: Intent } | null>(null);
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [fatal, setFatal] = useState<string>("");
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");
  const [dragging, setDragging] = useState<"row" | "col" | null>(null);

  const terms = useRef(new Map<string, TermHandle>());
  const toastId = useRef(0);
  const stackRef = useRef<HTMLDivElement>(null);
  // Sessions closed on purpose (tab closed, replaced by a reconnection): their
  // "closed" event must not raise a disconnection notice.
  const expectedClose = useRef(new Set<string>());

  // Latest state for callbacks that outlive a render (event listeners, awaits).
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const activeRef = useRef(activeGroupId);
  activeRef.current = activeGroupId;

  const commitGroups = (gs: Group[], active?: string | null) => {
    groupsRef.current = gs;
    setGroups(gs);
    if (active !== undefined) {
      activeRef.current = active;
      setActiveGroupId(active);
    }
  };

  const toast = useCallback((msg: string, kind: Toast["kind"] = "info", action?: Toast["action"], paneId?: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, kind, action, paneId }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 15000 : kind === "error" ? 9000 : 4200);
  }, []);

  // ---- boot ----
  useEffect(() => {
    // The boot guard in index.html hands over once React is mounted.
    (window as any).__tramwayBootOK?.();
    apiReady
      .then(() => api.bootstrap())
      .then((b: Bootstrap) => {
        setBoot(b);
        setConfig({
          settings: b.config.settings,
          sites: Array.isArray(b.config.sites) ? b.config.sites : [],
          hosts: Array.isArray(b.config.hosts) ? b.config.hosts : [],
        });
        // detecting WSL takes a moment: do it in the background
        api.listShells().then((l) => setShells(Array.isArray(l) ? l : [])).catch(() => {});
      })
      .catch((e: unknown) => {
        const detail = e instanceof BridgeError ? e.report : bridgeReport();
        setFatal(`${(e as Error)?.message ?? String(e)}\n\n${detail}`);
      });
  }, []);

  // ---- theme ----
  const settings: Settings | null = config?.settings ?? null;
  useEffect(() => {
    if (!settings) return;
    const apply = () => {
      const sys = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
      const resolved = settings.theme === "system" ? sys : settings.theme;
      document.documentElement.dataset.theme = resolved;
      // Passed down as a prop: child effects run before the parent's, so a
      // terminal reading the DOM attribute would always get the old theme.
      setResolvedTheme(resolved);
      // keep the OS window backdrop and title bar on the same theme
      api.setWindowTheme(resolved).catch(() => {});
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settings?.theme]);

  const siteById = useMemo(() => new Map((config?.sites ?? []).map((s) => [s.id, s])), [config?.sites]);
  const paneById = useMemo(() => new Map(panes.map((p) => [p.id, p])), [panes]);
  const groupOfPane = useMemo(() => {
    const m = new Map<string, Group>();
    for (const g of groups) for (const id of leaves(g.root)) m.set(id, g);
    return m;
  }, [groups]);
  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;
  const activePane = activeGroup ? paneById.get(activeGroup.focus) ?? null : null;
  const connectedHostIds = useMemo(
    () => new Set(panes.filter((p) => p.kind === "ssh" && p.status === "connected").map((p) => p.host.id).filter(Boolean)),
    [panes],
  );
  const accentOf = (p: Pane | null | undefined) =>
    !p ? "var(--accent)" : p.kind === "local" ? LOCAL_ACCENT : siteById.get(p.host.siteId)?.color ?? "var(--accent)";

  // ---- focus ----
  const focusPane = useCallback((paneId: string) => {
    const gs = groupsRef.current;
    const g = gs.find((x) => leaves(x.root).includes(paneId));
    if (!g) return;
    if (g.focus === paneId && activeRef.current === g.id) return;
    commitGroups(gs.map((x) => (x.id === g.id ? { ...x, focus: paneId } : x)), g.id);
  }, []);

  // ---- placing a new session ----
  function placePane(p: Pane, intent: Intent) {
    setPanes((ps) => [...ps, p]);
    const gs = groupsRef.current;
    if (intent.mode === "split") {
      const g = gs.find((x) => leaves(x.root).includes(intent.paneId));
      if (g) {
        commitGroups(gs.map((x) => (x.id === g.id
          ? { ...x, root: splitAt(x.root, intent.paneId, p.id, intent.dir), focus: p.id }
          : x)), g.id);
        return;
      }
    }
    const g: Group = { id: newGroupId(), root: leaf(p.id), focus: p.id };
    commitGroups([...gs, g], g.id);
  }

  /** Puts a freshly opened session on screen, in a new pane or in place of an old one. */
  async function adopt(sessionId: string, base: Pick<Pane, "kind" | "host" | "shell" | "title">, intent: Intent) {
    const target = intent.mode === "replace" ? panesRef.current.find((p) => p.id === intent.paneId) : undefined;
    let paneId: string;
    if (target) {
      paneId = target.id;
      if (target.status !== "closed") {
        expectedClose.current.add(target.sessionId);
        api.disconnect(target.sessionId).catch(() => {});
      }
      setPanes((ps) => ps.map((p) => (p.id === paneId ? {
        ...p, ...base, sessionId, status: "connected", message: undefined,
        closedAt: undefined, noticeHidden: false, logging: false, logPath: undefined,
      } : p)));
      focusPane(paneId);
      setToasts((t) => t.filter((x) => x.paneId !== paneId));
    } else {
      paneId = newPaneId();
      placePane({ id: paneId, sessionId, ...base, status: "connected", logging: false }, intent.mode === "replace" ? { mode: "tab" } : intent);
    }
    const st = await api.logState(sessionId).catch(() => null);
    if (st?.active) setPanes((ps) => ps.map((p) => (p.id === paneId ? { ...p, logging: true, logPath: st.path } : p)));
  }

  // ---- opening SSH sessions ----
  const openConnect = (h: Host, intent: Intent) => {
    setConnectError("");
    if (h.auth === "agent" && h.username.trim()) {
      void doConnect(h, "", intent);
      return;
    }
    setConnectTarget({ host: h, intent });
  };

  async function doConnect(h: Host, secret: string, intent: Intent) {
    setConnectBusy(true);
    setConnectError("");
    try {
      const id = await api.connect(h, secret, 120, 30);
      setConnectTarget(null);
      await adopt(id, { kind: "ssh", host: h, shell: undefined, title: h.name || h.address }, intent);
    } catch (e: any) {
      setConnectError(String(e?.message ?? e));
      setConnectTarget({ host: h, intent });
    } finally {
      setConnectBusy(false);
    }
  }

  // ---- opening local shells ----
  async function openShell(sh: ShellProfile, intent: Intent) {
    try {
      const id = await api.openLocal(sh.id, 120, 30);
      const host: Host = { ...emptyHost(), name: sh.name };
      await adopt(id, { kind: "local", host, shell: sh, title: sh.name }, intent);
    } catch (e: any) {
      toast(String(e?.message ?? e), "error");
    }
  }

  async function openDefaultShell(intent: Intent) {
    let list = shells;
    if (list.length === 0) {
      list = (await api.listShells().catch(() => null)) ?? [];
      setShells(list);
    }
    const sh = list.find((x) => x.id === settings?.defaultShell) ?? list[0];
    if (!sh) { toast("Aucun terminal local trouvé sur ce poste", "error"); return; }
    void openShell(sh, intent);
  }

  // ---- reconnecting in place ----
  const reconnectPane = (paneId: string) => {
    const p = panesRef.current.find((x) => x.id === paneId);
    if (!p) return;
    focusPane(paneId);
    if (p.kind === "local") {
      if (p.shell) void openShell(p.shell, { mode: "replace", paneId });
      return;
    }
    // the entry may have been edited since the session was opened
    const h = (p.host.id && config?.hosts.find((x) => x.id === p.host.id)) || p.host;
    openConnect(h, { mode: "replace", paneId });
  };
  const reconnectRef = useRef(reconnectPane);
  reconnectRef.current = reconnectPane;

  // ---- session status ----
  useEffect(() => on("term:status", (ev: { id: string; status: Pane["status"]; message: string }) => {
    if (ev.status === "closed" && expectedClose.current.delete(ev.id)) return;
    const p = panesRef.current.find((x) => x.sessionId === ev.id);
    if (!p) return;
    if (ev.status === "closed") {
      setPanes((ps) => ps.map((x) => (x.sessionId === ev.id ? {
        ...x, status: "closed", message: ev.message, closedAt: Date.now(), noticeHidden: false, logging: false,
      } : x)));
      // A pane that is not on screen gets a toast as well: its tab is all
      // one would otherwise see of it.
      const g = groupsRef.current.find((x) => leaves(x.root).includes(p.id));
      if (g && g.id !== activeRef.current) {
        toast(
          `${p.title} : ${p.kind === "local" ? "shell terminé" : "déconnecté"}${ev.message ? ` (${ev.message})` : ""}`,
          "error",
          { label: p.kind === "local" ? "Relancer" : "Reconnecter", run: () => reconnectRef.current(p.id) },
          p.id,
        );
      }
    } else if (ev.status !== "error") {
      setPanes((ps) => ps.map((x) => (x.sessionId === ev.id ? { ...x, status: ev.status, message: ev.message } : x)));
    }
  }), [toast]);

  // ---- closing ----
  const closePane = useCallback((paneId: string) => {
    const p = panesRef.current.find((x) => x.id === paneId);
    if (p) {
      if (p.status !== "closed") expectedClose.current.add(p.sessionId);
      api.disconnect(p.sessionId).catch(() => {});
    }
    terms.current.delete(paneId);
    setPanes((ps) => ps.filter((x) => x.id !== paneId));
    setToasts((t) => t.filter((x) => x.paneId !== paneId));

    const gs = groupsRef.current;
    const idx = gs.findIndex((g) => leaves(g.root).includes(paneId));
    if (idx < 0) return;
    const g = gs[idx];
    const root = removeLeaf(g.root, paneId);
    if (!root) {
      const next = gs.filter((x) => x.id !== g.id);
      const active = activeRef.current === g.id
        ? (next[Math.max(0, idx - 1)] ?? next[0])?.id ?? null
        : activeRef.current;
      commitGroups(next, active);
      return;
    }
    const focus = g.focus === paneId
      ? (["left", "up", "right", "down"] as const).map((d) => neighbour(g.root, paneId, d)).find(Boolean) ?? leaves(root)[0]
      : g.focus;
    commitGroups(gs.map((x) => (x.id === g.id ? { ...x, root, focus: focus! } : x)));
  }, []);

  const closeGroup = (g: Group) => { for (const id of leaves(g.root)) closePane(id); };

  /** Takes the pane out of its tab and gives it a tab of its own. */
  const detachPane = (paneId: string) => {
    const gs = groupsRef.current;
    const g = gs.find((x) => leaves(x.root).includes(paneId));
    if (!g || leaves(g.root).length < 2) return;
    const root = removeLeaf(g.root, paneId)!;
    const ng: Group = { id: newGroupId(), root: leaf(paneId), focus: paneId };
    const i = gs.indexOf(g);
    const next = gs.map((x) => (x.id === g.id ? { ...x, root, focus: leaves(root)[0] } : x));
    next.splice(i + 1, 0, ng);
    commitGroups(next, ng.id);
  };

  // ---- config mutations ----
  // Defence in depth: a collection arriving as null must never reach the
  // components, which spread and iterate these arrays.
  const normalize = (c: Config): Config => ({
    // Keep the settings we already have if a response omits them: losing them
    // would drop the whole UI back to the boot screen and close every tab.
    settings: c?.settings ?? config?.settings ?? boot?.config.settings!,
    sites: Array.isArray(c?.sites) ? c.sites : [],
    hosts: Array.isArray(c?.hosts) ? c.hosts : [],
  });
  const applyConfig = (c: Config) => setConfig(normalize(c));

  const saveHost = async (h: Host) => {
    const c = await api.upsertHost(h);
    applyConfig(c);
    if (bindToPane) {
      // The session was opened ad hoc; now that it has an entry, attach the
      // pane to it so history and colour follow the saved equipment.
      const saved = (c.hosts ?? []).find(
        (x) => x.address === h.address && x.port === h.port && x.username === h.username,
      );
      if (saved) {
        setPanes((ps) => ps.map((p) => (p.id === bindToPane ? { ...p, host: saved, title: saved.name } : p)));
        toast(`« ${saved.name} » enregistré`, "ok");
      }
      setBindToPane(null);
    }
    setHostDialog(null);
  };
  const removeHost = async (id: string) => { applyConfig(await api.deleteHost(id)); setHostDialog(null); };
  const saveSite = async (s: Site) => { applyConfig(await api.upsertSite(s)); setSiteDialog(null); };
  const removeSite = async (id: string) => { applyConfig(await api.deleteSite(id)); setSiteDialog(null); };
  const toggleSite = async (s: Site) => applyConfig(await api.upsertSite({ ...s, collapsed: !s.collapsed }));
  const reorderSites = async (ids: string[]) => {
    // show the new order at once, then take the saved one
    setConfig((c) => c && {
      ...c,
      sites: c.sites.map((s) => ({ ...s, order: ids.indexOf(s.id) < 0 ? ids.length : ids.indexOf(s.id) })),
    });
    try {
      applyConfig(await api.reorderSites(ids));
    } catch (e: any) {
      toast(String(e?.message ?? e), "error");
    }
  };
  const saveSettings = async (s: Settings) => {
    applyConfig(await api.saveSettings(s));
    setSettingsOpen(false);
    toast("Réglages enregistrés", "ok");
  };

  // ---- toolbar actions ----
  const toggleLog = async () => {
    if (!activePane) return;
    try {
      const st = await api.toggleLog(activePane.sessionId, activePane.host.name || activePane.host.address);
      setPanes((ps) => ps.map((p) => (p.id === activePane.id ? { ...p, logging: st.active, logPath: st.path } : p)));
      toast(st.active ? `Journalisation activée → ${st.path}` : `Journal fermé → ${st.path}`, "ok");
    } catch (e: any) {
      toast(String(e?.message ?? e), "error");
    }
  };

  const saveBuffer = async () => {
    if (!activePane) return;
    const content = terms.current.get(activePane.id)?.bufferText() ?? "";
    if (!content.trim()) { toast("Le terminal est vide", "info"); return; }
    try {
      const p = await api.saveBuffer(activePane.host.name || activePane.host.address, content);
      if (p) toast(`Enregistré → ${p}`, "ok");
    } catch (e: any) {
      toast(String(e?.message ?? e), "error");
    }
  };

  // Turn the running ad-hoc session into a saved entry.
  const saveCurrentHost = () => {
    if (!activePane || activePane.kind !== "ssh") return;
    setBindToPane(activePane.id);
    setHostDialog({ ...activePane.host, id: "", name: activePane.host.name || activePane.host.address });
  };

  const openSplit = (dir: "row" | "col") => {
    if (!activePane) return;
    setPalette({
      intent: { mode: "split", paneId: activePane.id, dir },
      title: dir === "row" ? "Diviser à droite : que faut-il ouvrir ?" : "Diviser en dessous : que faut-il ouvrir ?",
    });
  };

  const moveFocus = (dir: "left" | "right" | "up" | "down") => {
    if (!activeGroup) return;
    const n = neighbour(activeGroup.root, activeGroup.focus, dir);
    if (n) focusPane(n);
  };

  // ---- dragging a divider ----
  const startResize = (groupId: string, path: string, dir: "row" | "col", box: { x: number; y: number; w: number; h: number }) =>
    (e: React.MouseEvent) => {
      e.preventDefault();
      const stack = stackRef.current?.getBoundingClientRect();
      if (!stack) return;
      setDragging(dir);
      const move = (ev: MouseEvent) => {
        const r = dir === "row"
          ? (ev.clientX - stack.left - box.x * stack.width) / (box.w * stack.width)
          : (ev.clientY - stack.top - box.y * stack.height) / (box.h * stack.height);
        const ratio = Math.min(0.88, Math.max(0.12, r));
        commitGroups(groupsRef.current.map((g) => (g.id === groupId ? { ...g, root: setRatio(g.root, path, ratio) } : g)));
      };
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        setDragging(null);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    };

  // ---- global shortcuts ----
  useEffect(() => {
    const anyOverlay = !!palette || !!hostDialog || !!siteDialog || settingsOpen || dataOpen || !!connectTarget;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.ctrlKey && !e.shiftKey && !e.altKey && k === "k") {
        stop();
        if (!anyOverlay) setPalette({ intent: { mode: "tab" } });
        return;
      }
      if (anyOverlay) return;

      if (e.ctrlKey && e.shiftKey && !e.altKey && k === "t") { stop(); void openDefaultShell({ mode: "tab" }); return; }
      if (e.ctrlKey && e.shiftKey && !e.altKey && k === "d") { stop(); openSplit("row"); return; }
      if (e.ctrlKey && e.shiftKey && !e.altKey && k === "b") { stop(); openSplit("col"); return; }
      if (e.altKey && e.shiftKey && !e.ctrlKey && e.key.startsWith("Arrow")) {
        stop();
        moveFocus(({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const)[e.key as "ArrowLeft"]);
        return;
      }
      if (e.ctrlKey && !e.shiftKey && k === "w" && activePane) { stop(); closePane(activePane.id); return; }
      if (e.ctrlKey && e.shiftKey && k === "l") { stop(); void toggleLog(); return; }
      if (e.ctrlKey && e.shiftKey && k === "s") { stop(); void saveBuffer(); return; }
      if (e.ctrlKey && e.shiftKey && k === "r") { stop(); if (activePane) reconnectPane(activePane.id); return; }
      if (e.ctrlKey && e.shiftKey && k === "e") {
        stop();
        if (activePane && activePane.kind === "ssh" && !activePane.host.id) saveCurrentHost();
        return;
      }
      if (e.ctrlKey && k === "tab") {
        stop();
        if (groups.length > 1 && activeGroupId) {
          const i = groups.findIndex((g) => g.id === activeGroupId);
          setActiveGroupId(groups[(i + (e.shiftKey ? -1 : 1) + groups.length) % groups.length].id);
        }
        return;
      }
      if (e.ctrlKey && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (groups[i]) { stop(); setActiveGroupId(groups[i].id); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (fatal) {
    return (
      <div className="app">
        <div className="titlebar">
          <div className="brand"><IconTram size={17} />tramway</div>
          <div className="spacer" />
          <div className="win-controls">
            <button className="close" onClick={() => window.close()} title="Fermer"><IconClose size={14} /></button>
          </div>
        </div>
        <div className="fatal">
          <b>tramway n'a pas pu s'initialiser</b>
          <pre>{fatal}</pre>
          <button className="btn ghost" onClick={() => location.reload()}>Réessayer</button>
        </div>
      </div>
    );
  }

  if (!boot || !config || !settings) {
    return (
      <div className="app">
        <div className="titlebar"><div className="brand"><IconTram size={17} />tramway</div></div>
        <div className="booting">Démarrage…</div>
      </div>
    );
  }

  const accent = accentOf(activePane);
  const activeCount = activeGroup ? leaves(activeGroup.root).length : 0;
  const layouts = new Map(groups.map((g) => [g.id, measure(g.root)]));

  return (
    <div className="app">
      <div className="titlebar">
        <div className="brand"><IconTram size={17} />tramway</div>
        <div className="spacer" />
        <div className="win-controls">
          <button onClick={() => api.minimise()} title="Réduire"><IconMinimise /></button>
          <button onClick={() => api.toggleMaximise()} title="Agrandir"><IconMaximise /></button>
          <button className="close" onClick={() => api.close()} title="Fermer"><IconClose size={14} /></button>
        </div>
      </div>

      <div className="body">
        <Sidebar
          config={config}
          connectedHostIds={connectedHostIds}
          onOpenPalette={() => setPalette({ intent: { mode: "tab" } })}
          onConnect={(h) => openConnect(h, { mode: "tab" })}
          onEditHost={(h) => setHostDialog(h)}
          onNewHost={(siteId) => setHostDialog(emptyHost(siteId))}
          onEditSite={(s) => setSiteDialog({ site: s })}
          onToggleSite={toggleSite}
          onReorderSites={reorderSites}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenLogs={() => api.openFolder(settings.logDir || boot.logDir)}
          onOpenData={() => setDataOpen(true)}
        />

        <main className="main">
          <div className="panel">
            <div className="tabs">
              {groups.map((g) => {
                const ids = leaves(g.root);
                const focus = paneById.get(g.focus);
                const down = ids.some((id) => paneById.get(id)?.status === "closed");
                const status = focus?.status === "connecting" ? "connecting" : down ? "closed" : focus?.status ?? "";
                return (
                  <div
                    key={g.id}
                    className={`tab ${g.id === activeGroupId ? "active" : ""} ${status}`}
                    style={{ ["--tab-accent" as any]: accentOf(focus) }}
                    onClick={() => setActiveGroupId(g.id)}
                    onAuxClick={(e) => { if (e.button === 1) closeGroup(g); }}
                    title={ids.map((id) => {
                      const p = paneById.get(id);
                      if (!p) return "";
                      const where = p.kind === "local" ? p.shell?.name : `${p.host.username}@${p.host.address}`;
                      return `${p.title} — ${where}${p.status === "closed" ? " (déconnecté)" : ""}`;
                    }).join("\n")}
                  >
                    <span className="t-dot" />
                    <span className="t-title">{focus?.title ?? ""}</span>
                    {ids.length > 1 && <span className="t-count">{ids.length}</span>}
                    {down && <span className="t-down">déconnecté</span>}
                    <button className="t-close" onClick={(e) => { e.stopPropagation(); closeGroup(g); }}>
                      <IconClose size={11} />
                    </button>
                  </div>
                );
              })}
              <button className="tab tab-btn" onClick={() => setPalette({ intent: { mode: "tab" } })} title="Nouvelle connexion (Ctrl+K)">
                <IconPlus size={13} />
              </button>
              <button className="tab tab-btn" onClick={() => void openDefaultShell({ mode: "tab" })} title="Terminal local (Ctrl+Maj+T)">
                <IconTerminal size={13} />
              </button>
            </div>

            <div className="toolbar">
              <button className={`tool${activePane?.logging ? " on" : ""}`} onClick={toggleLog} disabled={!activePane || activePane.status === "closed"}
                title="Journaliser la session dans un fichier (Ctrl+Maj+L)">
                <IconRecord size={14} /> {activePane?.logging ? "Journal actif" : "Journaliser"}
              </button>
              <button className="tool" onClick={saveBuffer} disabled={!activePane} title="Enregistrer le contenu du terminal (Ctrl+Maj+S)">
                <IconSave size={14} /> Enregistrer
              </button>
              <span className="sep" />
              <button className="tool" onClick={() => activePane && terms.current.get(activePane.id)?.copySelection()} disabled={!activePane} title="Copier (Ctrl+Maj+C)">
                <IconCopy />
              </button>
              <button className="tool" onClick={() => activePane && terms.current.get(activePane.id)?.paste()} disabled={!activePane} title="Coller (clic droit ou Ctrl+Maj+V)">
                <IconPaste />
              </button>
              <button className="tool" onClick={() => activePane && terms.current.get(activePane.id)?.openFind()} disabled={!activePane} title="Rechercher (Ctrl+F)">
                <IconSearch size={14} />
              </button>
              <button className="tool" onClick={() => activePane && terms.current.get(activePane.id)?.clear()} disabled={!activePane} title="Effacer l'affichage">
                <IconTrash size={14} />
              </button>
              <span className="sep" />
              <button className="tool" onClick={() => openSplit("row")} disabled={!activePane} title="Diviser à droite (Ctrl+Maj+D)">
                <IconSplitRight size={14} />
              </button>
              <button className="tool" onClick={() => openSplit("col")} disabled={!activePane} title="Diviser en dessous (Ctrl+Maj+B)">
                <IconSplitDown size={14} />
              </button>
              {activeCount > 1 && (
                <button className="tool" onClick={() => activePane && detachPane(activePane.id)} title="Déplacer ce volet dans un onglet à lui">
                  <IconDetach size={14} />
                </button>
              )}
              <span className="sep" />
              {activePane && activePane.kind === "ssh" && !activePane.host.id && (
                <>
                  <button className="tool accent" onClick={saveCurrentHost} title="Ajouter cet équipement au carnet (Ctrl+Maj+E)">
                    <IconBookmark size={14} /> Enregistrer l'équipement
                  </button>
                  <span className="sep" />
                </>
              )}
              <button className="tool" onClick={() => activePane && reconnectPane(activePane.id)} disabled={!activePane}
                title={activePane?.kind === "local" ? "Relancer le shell (Ctrl+Maj+R)" : "Reconnecter (Ctrl+Maj+R)"}>
                <IconRefresh size={14} /> {activePane?.kind === "local" ? "Relancer" : "Reconnecter"}
              </button>
              <button className="tool" onClick={() => activePane && closePane(activePane.id)} disabled={!activePane} title="Fermer ce terminal (Ctrl+W)">
                <IconPower size={14} /> Fermer
              </button>
              {activePane && (
                <span className={`status${activePane.status === "closed" ? " down" : ""}`} style={{ color: activePane.status === "closed" ? undefined : accent }}>
                  {activePane.kind === "local" ? activePane.shell?.name : `${activePane.host.username}@${activePane.host.address}`}
                  {activePane.status === "closed" ? " · déconnecté" : ""}
                  {activePane.kind === "ssh" && activePane.host.legacy ? " · legacy" : ""}
                </span>
              )}
            </div>

            <div className="term-stack" ref={stackRef}>
              {groups.length === 0 && (
                <div className="welcome">
                  <IconTerminal size={34} />
                  <h1>Prêt à vous connecter</h1>
                  <div className="hints">
                    <div><span>Ouvrir la palette</span><span className="kbd">Ctrl K</span></div>
                    <div><span>Connexion rapide, sans enregistrer</span><span className="kbd">admin@10.0.0.1</span></div>
                    <div><span>Terminal local (PowerShell, cmd, WSL)</span><span className="kbd">Ctrl Maj T</span></div>
                    <div><span>Diviser à droite / en dessous</span><span className="kbd">Ctrl Maj D / B</span></div>
                    <div><span>Passer d'un volet à l'autre</span><span className="kbd">Alt Maj ← → ↑ ↓</span></div>
                    <div><span>Coller</span><span className="kbd">Clic droit</span></div>
                    <div><span>Historique local de l'équipement</span><span className="kbd">Alt ↑ ↓</span></div>
                    <div><span>Rechercher dans le tampon</span><span className="kbd">Ctrl F</span></div>
                  </div>
                </div>
              )}

              {/* Every terminal stays mounted in one flat list, whatever tab or
                  split it belongs to: moving it never recreates it, so the
                  scrollback survives splits, detaching and reconnections. */}
              {panes.map((p) => {
                const g = groupOfPane.get(p.id);
                const r = g ? layouts.get(g.id)?.panes.get(p.id) : undefined;
                if (!g || !r) return null;
                const visible = g.id === activeGroupId;
                const multi = leaves(g.root).length > 1;
                const focused = visible && g.focus === p.id;
                return (
                  <div
                    key={p.id}
                    className={`pane-slot${visible ? "" : " hidden"}${multi ? " multi" : ""}${focused ? " focused" : ""}${p.status === "closed" ? " down" : ""}`}
                    style={{
                      left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`,
                      ["--pane-accent" as any]: accentOf(p),
                    }}
                    onMouseDown={() => focusPane(p.id)}
                  >
                    {multi && (
                      <div className="pane-head">
                        <span className="t-dot" />
                        <span className="name">{p.title}</span>
                        <button className="mini" title="Fermer ce volet (Ctrl+W)" onMouseDown={(e) => e.stopPropagation()} onClick={() => closePane(p.id)}>
                          <IconClose size={11} />
                        </button>
                      </div>
                    )}
                    {p.status === "closed" && p.noticeHidden && (
                      <DisconnectBanner pane={p} onReconnect={() => reconnectPane(p.id)} onClose={() => closePane(p.id)} />
                    )}
                    <div className="pane-body">
                      <TerminalView
                        ref={(h) => { if (h) terms.current.set(p.id, h); else terms.current.delete(p.id); }}
                        sessionId={p.sessionId}
                        kind={p.kind}
                        host={p.host}
                        settings={settings}
                        theme={resolvedTheme}
                        visible={visible}
                        focused={focused && !(p.status === "closed" && !p.noticeHidden)}
                        onFocus={() => focusPane(p.id)}
                        onReconnect={() => reconnectPane(p.id)}
                        onToast={toast}
                      />
                      {p.status === "closed" && !p.noticeHidden && visible && (
                        <DisconnectNotice
                          pane={p}
                          focused={focused}
                          onReconnect={() => reconnectPane(p.id)}
                          onClose={() => closePane(p.id)}
                          onHide={() => {
                            setPanes((ps) => ps.map((x) => (x.id === p.id ? { ...x, noticeHidden: true } : x)));
                            setTimeout(() => terms.current.get(p.id)?.focus(), 30);
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              {activeGroup && layouts.get(activeGroup.id)?.dividers.map((d) => (
                <div
                  key={d.path || "root"}
                  className={`divider ${d.dir}`}
                  style={d.dir === "row"
                    ? { left: `${(d.box.x + d.box.w * d.ratio) * 100}%`, top: `${d.box.y * 100}%`, height: `${d.box.h * 100}%` }
                    : { top: `${(d.box.y + d.box.h * d.ratio) * 100}%`, left: `${d.box.x * 100}%`, width: `${d.box.w * 100}%` }}
                  onMouseDown={startResize(activeGroup.id, d.path, d.dir, d.box)}
                  onDoubleClick={() => commitGroups(groupsRef.current.map((g) => (g.id === activeGroup.id ? { ...g, root: setRatio(g.root, d.path, 0.5) } : g)))}
                  title="Glisser pour redimensionner · double-clic pour égaliser"
                />
              ))}
              {dragging && <div className={`drag-shield ${dragging}`} />}
            </div>
          </div>
        </main>
      </div>

      {palette && (
        <CommandPalette
          config={config}
          shells={shells}
          title={palette.title}
          onClose={() => setPalette(null)}
          onPick={(h) => { const it = palette.intent; setPalette(null); openConnect(h, it); }}
          onPickShell={(sh) => { const it = palette.intent; setPalette(null); void openShell(sh, it); }}
        />
      )}

      {connectTarget && (
        <ConnectDialog
          host={connectTarget.host}
          busy={connectBusy}
          error={connectError}
          onConnect={(h, secret) => doConnect(h, secret, connectTarget.intent)}
          onClose={() => { setConnectTarget(null); setConnectError(""); }}
          onForgetKey={async (h) => {
            await api.forgetHostKey(h.address, h.port);
            setConnectError("");
            toast("Clé d'hôte oubliée — relancez la connexion", "ok");
          }}
        />
      )}

      {hostDialog && (
        <HostDialog
          host={hostDialog}
          sites={config.sites}
          onSave={saveHost}
          onDelete={hostDialog.id ? removeHost : undefined}
          onClose={() => { setHostDialog(null); setBindToPane(null); }}
        />
      )}

      {siteDialog && (
        <SiteDialog
          site={siteDialog.site}
          onSave={saveSite}
          onDelete={siteDialog.site ? removeSite : undefined}
          onClose={() => setSiteDialog(null)}
        />
      )}

      {dataOpen && (
        <DataDialog
          config={config}
          onExported={(p) => { setDataOpen(false); toast(`Carnet exporté → ${p}`, "ok"); }}
          onImported={(c, summary) => { applyConfig(c); setDataOpen(false); toast(`Carnet importé : ${summary}`, "ok"); }}
          onClose={() => setDataOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          shells={shells}
          logDir={boot.logDir}
          dataDir={boot.dataDir}
          version={boot.version}
          onSave={saveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span>{t.msg}</span>
            {t.action && (
              <button className="btn ghost toast-action" onClick={() => { t.action!.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>
                {t.action.label}
              </button>
            )}
            <button className="x" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><IconClose size={12} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
