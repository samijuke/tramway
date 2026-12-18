import { useMemo, useState } from "react";
import type { Config, Host, Site } from "../types";
import { IconChevron, IconEdit, IconFolder, IconGrip, IconLayers, IconPlus, IconSearch, IconSettings } from "../icons";

interface Props {
  config: Config;
  connectedHostIds: Set<string>;
  onOpenPalette: () => void;
  onConnect: (h: Host) => void;
  onEditHost: (h: Host) => void;
  onNewHost: (siteId: string) => void;
  onEditSite: (s: Site | null) => void;
  onToggleSite: (s: Site) => void;
  /** The sites in their new order, after one was dragged elsewhere. */
  onReorderSites: (ids: string[]) => void;
  onOpenSettings: () => void;
  onOpenLogs: () => void;
  onOpenData: () => void;
}

const UNGROUPED = "__ungrouped__";

export default function Sidebar(p: Props) {
  const { sites, hosts } = p.config;

  const grouped = useMemo(() => {
    const byId = new Map<string, Host[]>();
    for (const h of hosts) {
      const key = sites.some((s) => s.id === h.siteId) ? h.siteId : UNGROUPED;
      if (!byId.has(key)) byId.set(key, []);
      byId.get(key)!.push(h);
    }
    for (const list of byId.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }));
    }
    return byId;
  }, [hosts, sites]);

  const ordered = useMemo(() => [...sites].sort((a, b) => a.order - b.order), [sites]);

  // ---- drag & drop of sites ----
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);

  const finishDrop = () => {
    if (dragId && drop && drop.id !== dragId) {
      const ids = ordered.map((x) => x.id).filter((id) => id !== dragId);
      const at = ids.indexOf(drop.id) + (drop.after ? 1 : 0);
      ids.splice(at, 0, dragId);
      if (ids.join() !== ordered.map((x) => x.id).join()) p.onReorderSites(ids);
    }
    setDragId(null);
    setDrop(null);
  };
  const loose = grouped.get(UNGROUPED) ?? [];

  const renderHost = (h: Host, color: string) => (
    <div
      key={h.id}
      className={`host-row${p.connectedHostIds.has(h.id) ? " connected" : ""}`}
      style={{ ["--row-accent" as any]: color }}
      onDoubleClick={() => p.onConnect(h)}
      onClick={() => p.onConnect(h)}
      title={`${h.username}@${h.address}:${h.port}`}
    >
      <span className="bullet" />
      <span className="labels">
        <div className="h-name">{h.name || h.address}</div>
        <div className="h-addr">{h.address}{h.port !== 22 ? `:${h.port}` : ""}</div>
      </span>
      {h.legacy && <span className="tag-legacy">LEG</span>}
      <button
        className="mini"
        title="Modifier"
        onClick={(e) => { e.stopPropagation(); p.onEditHost(h); }}
      >
        <IconEdit />
      </button>
    </div>
  );

  const isEmpty = hosts.length === 0 && sites.length === 0;

  return (
    <aside className="sidebar">
      <div className="quick" onClick={p.onOpenPalette}>
        <IconSearch size={14} />
        <span>Se connecter…</span>
        <span className="kbd">Ctrl K</span>
      </div>

      <div className="tree">
        {isEmpty && (
          <div className="empty-tree">
            <b>Aucun équipement</b>
            Créez un site, puis ajoutez vos switches.
            <br />
            <br />
            <button className="btn ghost" onClick={() => p.onEditSite(null)}>
              <IconPlus size={13} /> Nouveau site
            </button>
          </div>
        )}

        {ordered.map((site) => {
          const list = grouped.get(site.id) ?? [];
          return (
            <div
              key={site.id}
              className={`site-block${dragId === site.id ? " dragging" : ""}${drop?.id === site.id && dragId !== site.id ? (drop.after ? " drop-after" : " drop-before") : ""}`}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                const r = e.currentTarget.getBoundingClientRect();
                // a collapsed site is one line: its upper half means "before";
                // an open one means "before" on its heading, "after" below it
                const after = site.collapsed ? e.clientY > r.top + r.height / 2 : e.clientY > r.top + 30;
                if (drop?.id !== site.id || drop.after !== after) setDrop({ id: site.id, after });
              }}
              onDrop={(e) => { e.preventDefault(); finishDrop(); }}
            >
              <div
                className={`site-head${site.collapsed ? " collapsed" : ""}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", site.id);
                  setDragId(site.id);
                }}
                onDragEnd={() => { setDragId(null); setDrop(null); }}
                onClick={() => p.onToggleSite(site)}
                title="Glisser pour changer l'ordre des sites"
              >
                <span className="grip"><IconGrip /></span>
                <IconChevron className="chev" />
                <span className="name" style={{ color: site.color }}>{site.name}</span>
                <span className="count">{list.length}</span>
                <button className="mini" title="Ajouter un équipement" onClick={(e) => { e.stopPropagation(); p.onNewHost(site.id); }}>
                  <IconPlus size={13} />
                </button>
                <button className="mini" title="Modifier le site" onClick={(e) => { e.stopPropagation(); p.onEditSite(site); }}>
                  <IconEdit />
                </button>
              </div>
              {!site.collapsed && <div className="host-list">{list.map((h) => renderHost(h, site.color))}</div>}
            </div>
          );
        })}

        {loose.length > 0 && (
          <div>
            <div className="site-head" style={{ cursor: "default" }}>
              <span className="name" style={{ marginLeft: 4 }}>Sans site</span>
              <span className="count">{loose.length}</span>
            </div>
            <div className="host-list">{loose.map((h) => renderHost(h, "var(--text-faint)"))}</div>
          </div>
        )}

        {!isEmpty && (
          <div className="site-head" onClick={() => p.onEditSite(null)} style={{ marginTop: 10 }}>
            <IconPlus size={13} />
            <span className="name">Nouveau site</span>
          </div>
        )}
      </div>

      <div className="sidebar-foot">
        <button onClick={p.onOpenLogs} title="Ouvrir le dossier des journaux">
          <IconFolder size={14} /> Journaux
        </button>
        <button onClick={p.onOpenData} title="Importer ou exporter le carnet">
          <IconLayers size={14} /> Carnet
        </button>
        <button onClick={p.onOpenSettings} title="Préférences">
          <IconSettings size={14} /> Réglages
        </button>
      </div>
    </aside>
  );
}
