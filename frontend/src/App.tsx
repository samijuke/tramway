import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, apiReady, bridgeReport, BridgeError, on } from "./api";
import type { Bootstrap, Config, Host, Settings, Site, Tab } from "./types";
import { emptyHost } from "./types";
import Sidebar from "./components/Sidebar";
import CommandPalette from "./components/CommandPalette";
import { ConnectDialog, HostDialog, SettingsDialog, SiteDialog } from "./components/Dialogs";
import DataDialog from "./components/DataDialog";
import TerminalView, { type TermHandle } from "./components/TerminalView";
import {
  IconBookmark, IconClose, IconCopy, IconMaximise, IconMinimise, IconPaste, IconPower,
  IconRecord, IconRefresh, IconSave, IconSearch, IconTerminal, IconTram, IconTrash,
} from "./icons";

interface Toast { id: number; msg: string; kind: "ok" | "error" | "info" }

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [hostDialog, setHostDialog] = useState<Host | null>(null);
  // when set, the equipment saved from the dialog is bound to this open tab
  const [bindToSession, setBindToSession] = useState<string | null>(null);
  const [siteDialog, setSiteDialog] = useState<{ site: Site | null } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [connectTarget, setConnectTarget] = useState<Host | null>(null);
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [fatal, setFatal] = useState<string>("");
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");

  const terms = useRef(new Map<string, TermHandle>());
  const toastId = useRef(0);

  const toast = useCallback((msg: string, kind: Toast["kind"] = "info") => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 9000 : 4200);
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
  const activeTab = tabs.find((t) => t.id === activeId) ?? null;
  const connectedHostIds = useMemo(
    () => new Set(tabs.filter((t) => t.status === "connected").map((t) => t.host.id).filter(Boolean)),
    [tabs],
  );

  // ---- session status ----
  useEffect(() => on("term:status", (p: { id: string; status: Tab["status"]; message: string }) => {
    setTabs((ts) => ts.map((t) => (t.id === p.id ? { ...t, status: p.status, message: p.message } : t)));
  }), []);

  // ---- connecting ----
  const openConnect = useCallback((h: Host) => {
    setConnectError("");
    if (h.auth === "agent" && h.username.trim()) {
      void doConnect(h, "");
      return;
    }
    setConnectTarget(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function doConnect(h: Host, secret: string) {
    setConnectBusy(true);
    setConnectError("");
    try {
      const id = await api.connect(h, secret, 120, 30);
      const site = siteById.get(h.siteId);
      setTabs((ts) => [...ts, {
        id, host: h, title: h.name || h.address, status: "connected", logging: false,
      }]);
      setActiveId(id);
      setConnectTarget(null);
      if (site) { /* accent comes from the site colour at render time */ }
      const st = await api.logState(id);
      if (st.active) setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, logging: true, logPath: st.path } : t)));
    } catch (e: any) {
      setConnectError(String(e?.message ?? e));
      setConnectTarget(h);
    } finally {
      setConnectBusy(false);
    }
  }

  const closeTab = useCallback((id: string) => {
    api.disconnect(id).catch(() => {});
    terms.current.delete(id);
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeId === id) {
      setActiveId(next.length ? (next[Math.max(0, idx - 1)] ?? next[0]).id : null);
    }
  }, [tabs, activeId]);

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
    if (bindToSession) {
      // The session was opened ad hoc; now that it has an entry, attach the
      // tab to it so history and colour follow the saved equipment.
      const saved = (c.hosts ?? []).find(
        (x) => x.address === h.address && x.port === h.port && x.username === h.username,
      );
      if (saved) {
        setTabs((ts) => ts.map((t) => (t.id === bindToSession ? { ...t, host: saved, title: saved.name } : t)));
        toast(`« ${saved.name} » enregistré`, "ok");
      }
      setBindToSession(null);
    }
    setHostDialog(null);
  };
  const removeHost = async (id: string) => { applyConfig(await api.deleteHost(id)); setHostDialog(null); };
  const saveSite = async (s: Site) => { applyConfig(await api.upsertSite(s)); setSiteDialog(null); };
  const removeSite = async (id: string) => { applyConfig(await api.deleteSite(id)); setSiteDialog(null); };
  const toggleSite = async (s: Site) => applyConfig(await api.upsertSite({ ...s, collapsed: !s.collapsed }));
  const saveSettings = async (s: Settings) => {
    applyConfig(await api.saveSettings(s));
    setSettingsOpen(false);
    toast("Réglages enregistrés", "ok");
  };

  // ---- toolbar actions ----
  const toggleLog = async () => {
    if (!activeTab) return;
    try {
      const st = await api.toggleLog(activeTab.id, activeTab.host.name || activeTab.host.address);
      setTabs((ts) => ts.map((t) => (t.id === activeTab.id ? { ...t, logging: st.active, logPath: st.path } : t)));
      toast(st.active ? `Journalisation activée → ${st.path}` : `Journal fermé → ${st.path}`, "ok");
    } catch (e: any) {
      toast(String(e?.message ?? e), "error");
    }
  };

  const saveBuffer = async () => {
    if (!activeTab) return;
    const content = terms.current.get(activeTab.id)?.bufferText() ?? "";
    if (!content.trim()) { toast("Le terminal est vide", "info"); return; }
    try {
      const p = await api.saveBuffer(activeTab.host.name || activeTab.host.address, content);
      if (p) toast(`Enregistré → ${p}`, "ok");
    } catch (e: any) {
      toast(String(e?.message ?? e), "error");
    }
  };

  // Turn the running ad-hoc session into a saved entry.
  const saveCurrentHost = () => {
    if (!activeTab) return;
    setBindToSession(activeTab.id);
    setHostDialog({ ...activeTab.host, id: "", name: activeTab.host.name || activeTab.host.address });
  };

  const reconnect = () => {
    if (!activeTab) return;
    closeTab(activeTab.id);
    openConnect(activeTab.host);
  };

  // ---- global shortcuts ----
  useEffect(() => {
    const anyOverlay = paletteOpen || !!hostDialog || !!siteDialog || settingsOpen || dataOpen || !!connectTarget;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey && !e.shiftKey && !e.altKey && k === "k") {
        e.preventDefault(); e.stopPropagation();
        if (!anyOverlay) setPaletteOpen(true);
        return;
      }
      if (anyOverlay) return;

      if (e.ctrlKey && !e.shiftKey && k === "w" && activeId) { e.preventDefault(); e.stopPropagation(); closeTab(activeId); return; }
      if (e.ctrlKey && e.shiftKey && k === "l") { e.preventDefault(); e.stopPropagation(); void toggleLog(); return; }
      if (e.ctrlKey && e.shiftKey && k === "s") { e.preventDefault(); e.stopPropagation(); void saveBuffer(); return; }
      if (e.ctrlKey && e.shiftKey && k === "r") { e.preventDefault(); e.stopPropagation(); reconnect(); return; }
      if (e.ctrlKey && e.shiftKey && k === "e") {
        e.preventDefault(); e.stopPropagation();
        if (activeTab && !activeTab.host.id) saveCurrentHost();
        return;
      }
      if (e.ctrlKey && k === "tab") {
        e.preventDefault(); e.stopPropagation();
        if (tabs.length > 1 && activeId) {
          const i = tabs.findIndex((t) => t.id === activeId);
          setActiveId(tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length].id);
        }
        return;
      }
      if (e.ctrlKey && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (tabs[i]) { e.preventDefault(); e.stopPropagation(); setActiveId(tabs[i].id); }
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

  const accent = activeTab ? siteById.get(activeTab.host.siteId)?.color ?? "var(--accent)" : "var(--accent)";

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
          onOpenPalette={() => setPaletteOpen(true)}
          onConnect={openConnect}
          onEditHost={(h) => setHostDialog(h)}
          onNewHost={(siteId) => setHostDialog(emptyHost(siteId))}
          onEditSite={(s) => setSiteDialog({ site: s })}
          onToggleSite={toggleSite}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenLogs={() => api.openFolder(settings.logDir || boot.logDir)}
          onOpenData={() => setDataOpen(true)}
        />

        <main className="main">
          <div className="panel">
            <div className="tabs">
              {tabs.map((t) => {
                const c = siteById.get(t.host.siteId)?.color ?? "var(--accent)";
                return (
                  <div
                    key={t.id}
                    className={`tab ${t.id === activeId ? "active" : ""} ${t.status}`}
                    style={{ ["--tab-accent" as any]: c }}
                    onClick={() => setActiveId(t.id)}
                    onAuxClick={(e) => { if (e.button === 1) closeTab(t.id); }}
                    title={`${t.host.username}@${t.host.address}`}
                  >
                    <span className="t-dot" />
                    <span className="t-title">{t.title}</span>
                    <button className="t-close" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>
                      <IconClose size={11} />
                    </button>
                  </div>
                );
              })}
              <button className="tab" style={{ color: "var(--text-faint)" }} onClick={() => setPaletteOpen(true)} title="Nouvelle connexion (Ctrl+K)">
                <IconTerminal size={13} />
              </button>
            </div>

            <div className="toolbar">
              <button className={`tool${activeTab?.logging ? " on" : ""}`} onClick={toggleLog} disabled={!activeTab}
                title="Journaliser la session dans un fichier (Ctrl+Maj+L)">
                <IconRecord size={14} /> {activeTab?.logging ? "Journal actif" : "Journaliser"}
              </button>
              <button className="tool" onClick={saveBuffer} disabled={!activeTab} title="Enregistrer le contenu du terminal (Ctrl+Maj+S)">
                <IconSave size={14} /> Enregistrer
              </button>
              <span className="sep" />
              <button className="tool" onClick={() => terms.current.get(activeId!)?.copySelection()} disabled={!activeTab} title="Copier (Ctrl+Maj+C)">
                <IconCopy /> Copier
              </button>
              <button className="tool" onClick={() => terms.current.get(activeId!)?.paste()} disabled={!activeTab} title="Coller (clic droit ou Ctrl+Maj+V)">
                <IconPaste /> Coller
              </button>
              <button className="tool" onClick={() => terms.current.get(activeId!)?.openFind()} disabled={!activeTab} title="Rechercher (Ctrl+F)">
                <IconSearch size={14} /> Rechercher
              </button>
              <button className="tool" onClick={() => terms.current.get(activeId!)?.clear()} disabled={!activeTab} title="Effacer l'affichage">
                <IconTrash size={14} /> Effacer
              </button>
              <span className="sep" />
              {activeTab && !activeTab.host.id && (
                <>
                  <button className="tool accent" onClick={saveCurrentHost} title="Ajouter cet équipement au carnet (Ctrl+Maj+E)">
                    <IconBookmark size={14} /> Enregistrer l'équipement
                  </button>
                  <span className="sep" />
                </>
              )}
              <button className="tool" onClick={reconnect} disabled={!activeTab} title="Reconnecter (Ctrl+Maj+R)">
                <IconRefresh size={14} /> Reconnecter
              </button>
              <button className="tool" onClick={() => activeId && closeTab(activeId)} disabled={!activeTab} title="Fermer la session (Ctrl+W)">
                <IconPower size={14} /> Déconnecter
              </button>
              {activeTab && (
                <span className="status" style={{ color: accent }}>
                  {activeTab.host.username}@{activeTab.host.address}
                  {activeTab.status === "closed" ? " · fermée" : ""}
                  {activeTab.host.legacy ? " · legacy" : ""}
                </span>
              )}
            </div>

            <div className="term-stack">
              {tabs.length === 0 && (
                <div className="welcome">
                  <IconTerminal size={34} />
                  <h1>Prêt à vous connecter</h1>
                  <div className="hints">
                    <div><span>Ouvrir la palette</span><span className="kbd">Ctrl K</span></div>
                    <div><span>Connexion rapide, sans enregistrer</span><span className="kbd">admin@10.0.0.1</span></div>
                    <div><span>Coller</span><span className="kbd">Clic droit</span></div>
                    <div><span>Historique local de l'équipement</span><span className="kbd">Alt ↑ ↓</span></div>
                    <div><span>Rechercher dans le tampon</span><span className="kbd">Ctrl F</span></div>
                    <div><span>Journaliser la session</span><span className="kbd">Ctrl Maj L</span></div>
                  </div>
                </div>
              )}
              {tabs.map((t) => (
                <TerminalView
                  key={t.id}
                  ref={(h) => { if (h) terms.current.set(t.id, h); else terms.current.delete(t.id); }}
                  sessionId={t.id}
                  host={t.host}
                  settings={settings}
                  theme={resolvedTheme}
                  active={t.id === activeId}
                  onClosed={() => setTabs((ts) => ts.map((x) => (x.id === t.id ? { ...x, status: "closed", logging: false } : x)))}
                  onToast={toast}
                />
              ))}
            </div>
          </div>
        </main>
      </div>

      {paletteOpen && (
        <CommandPalette
          config={config}
          onClose={() => setPaletteOpen(false)}
          onPick={(h) => { setPaletteOpen(false); openConnect(h); }}
        />
      )}

      {connectTarget && (
        <ConnectDialog
          host={connectTarget}
          busy={connectBusy}
          error={connectError}
          onConnect={doConnect}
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
          onClose={() => { setHostDialog(null); setBindToSession(null); }}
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
            <button className="x" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><IconClose size={12} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
