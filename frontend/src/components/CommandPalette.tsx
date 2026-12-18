import { useEffect, useMemo, useRef, useState } from "react";
import type { Config, Host, ShellProfile } from "../types";
import { IconBolt, IconSearch, IconTerminal } from "../icons";

interface Props {
  config: Config;
  shells: ShellProfile[];
  /** Shown above the search field, e.g. when picking what goes in a new pane. */
  title?: string;
  onPick: (h: Host) => void;
  onPickShell: (s: ShellProfile) => void;
  onClose: () => void;
}

type Row = { type: "host"; host: Host } | { type: "shell"; shell: ShellProfile };

/** Subsequence match, the usual fuzzy-finder behaviour. */
function score(query: string, text: string): number {
  if (!query) return 1;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct;
  let qi = 0;
  let last = -1;
  let gaps = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      if (last >= 0) gaps += i - last - 1;
      last = i;
      qi++;
    }
  }
  return qi === q.length ? 400 - gaps : -1;
}

/** "admin@10.0.0.1:2222" typed straight into the palette. */
function parseAdhoc(q: string): Host | null {
  const m = q.trim().match(/^(?:([\w.\-\\$]+)@)?((?:\d{1,3}\.){3}\d{1,3}|[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}|[a-zA-Z0-9\-]+)(?::(\d{1,5}))?$/);
  if (!m) return null;
  const [, user, addr, port] = m;
  const looksLikeHost = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(addr) || !!user || !!port || addr.includes(".");
  if (!looksLikeHost) return null;
  return {
    id: "", name: addr, address: addr, port: port ? Number(port) : 22,
    username: user ?? "", siteId: "", auth: "password", keyPath: "",
    legacy: false, notes: "", order: 0, lastUsed: 0,
  };
}

export default function CommandPalette({ config, shells, title, onPick, onPickShell, onClose }: Props) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  const siteById = useMemo(() => new Map(config.sites.map((s) => [s.id, s])), [config.sites]);

  const results = useMemo(() => {
    const scored = config.hosts
      .map((h) => {
        const site = siteById.get(h.siteId)?.name ?? "";
        const hay = `${h.name} ${h.address} ${h.username} ${site}`;
        const raw = score(q, hay);
        // the recency bonus breaks ties; it must not turn "no match" into a match
        return { h, s: raw < 0 ? raw : raw + (h.lastUsed ? 1 : 0) };
      })
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || b.h.lastUsed - a.h.lastUsed)
      .slice(0, 40)
      .map((x) => x.h);
    return scored;
  }, [q, config.hosts, siteById]);

  // Quick connect is offered whenever what was typed looks like a host and no
  // saved equipment already carries that exact address.
  const adhoc = useMemo(() => {
    const parsed = parseAdhoc(q);
    if (!parsed) return null;
    const exact = config.hosts.some(
      (h) => h.address.toLowerCase() === parsed.address.toLowerCase() && h.port === parsed.port,
    );
    return exact && !q.includes("@") ? null : parsed;
  }, [q, config.hosts]);
  const localRows = useMemo(
    () => shells
      .map((sh) => ({ sh, s: score(q, `${sh.name} local terminal shell ${sh.kind}`) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => (q ? b.s - a.s : 0))
      .map((x) => x.sh),
    [q, shells],
  );
  const hostRows: Row[] = (adhoc ? [adhoc, ...results] : results).map((host) => ({ type: "host", host }));
  const shellRows: Row[] = localRows.map((shell) => ({ type: "shell", shell }));
  const rows: Row[] = [...hostRows, ...shellRows];
  const pick = (r: Row) => (r.type === "host" ? onPick(r.host) : onPickShell(r.shell));

  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(".pal-row.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        {title && <div className="pal-title">{title}</div>}
        <div className="search">
          <IconSearch size={17} />
          <input
            ref={input}
            value={q}
            placeholder="Nom, IP, site, PowerShell… ou admin@10.0.0.1"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); if (rows[sel]) pick(rows[sel]); }
              else if (e.key === "Escape") { e.preventDefault(); onClose(); }
            }}
          />
        </div>

        <div className="results" ref={listRef}>
          {rows.length === 0 && (
            <div className="pal-empty">
              {q.trim()
                ? "Aucun équipement ne correspond. Tapez une adresse IP ou utilisateur@adresse pour vous connecter sans enregistrer."
                : "Tapez un nom, une IP, ou utilisateur@adresse"}
            </div>
          )}
          {rows.map((r, i) => {
            const header = r.type === "shell" && i === hostRows.length
              ? <div className="group" key="local-head">Terminaux locaux</div>
              : null;
            if (r.type === "shell") {
              return [header, (
                <div
                  key={`shell-${r.shell.id}`}
                  className={`pal-row${i === sel ? " sel" : ""}`}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => pick(r)}
                >
                  <IconTerminal size={14} />
                  <span className="labels">
                    <div className="p-name">{r.shell.name}</div>
                    <div className="p-sub">{r.shell.command}</div>
                  </span>
                </div>
              )];
            }
            const h = r.host;
            const site = siteById.get(h.siteId);
            const adhocRow = h.id === "";
            return (
              <div
                key={h.id || `adhoc-${i}`}
                className={`pal-row${i === sel ? " sel" : ""}`}
                style={{ ["--row-accent" as any]: site?.color ?? "var(--accent)" }}
                onMouseEnter={() => setSel(i)}
                onClick={() => pick(r)}
              >
                {adhocRow ? <IconBolt size={14} /> : <span className="bullet" />}
                <span className="labels">
                  <div className="p-name">{adhocRow ? `Connexion rapide à ${h.address}` : h.name || h.address}</div>
                  <div className="p-sub">
                    {h.username ? `${h.username}@` : ""}{h.address}{h.port !== 22 ? `:${h.port}` : ""}
                    {site ? ` · ${site.name}` : ""}
                  </div>
                </span>
                {h.legacy && <span className="tag-legacy">LEG</span>}
              </div>
            );
          })}
        </div>

        <div className="foot">
          <span><span className="kbd">↑↓</span> naviguer</span>
          <span><span className="kbd">Entrée</span> ouvrir</span>
          <span><span className="kbd">Échap</span> fermer</span>
        </div>
      </div>
    </div>
  );
}
