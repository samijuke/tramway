import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Host, Settings, ShellProfile, Site } from "../types";
import { SITE_COLORS } from "../types";
import { IconFolder } from "../icons";
import Select from "./Select";

/* ---------------- host ---------------- */

export function HostDialog({
  host, sites, onSave, onDelete, onClose,
}: {
  host: Host;
  sites: Site[];
  onSave: (h: Host) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [h, setH] = useState<Host>(host);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const set = <K extends keyof Host>(k: K, v: Host[K]) => setH((p) => ({ ...p, [k]: v }));
  const valid = h.address.trim() !== "" && h.username.trim() !== "";

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        className="dialog"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (valid) onSave({ ...h, name: h.name.trim() || h.address.trim() }); }}
      >
        <h2>{host.id ? "Modifier l'équipement" : "Nouvel équipement"}</h2>
        <div className="form">
          <div className="field">
            <label>Nom</label>
            <input ref={first} type="text" value={h.name} placeholder="SW-CORE-01" onChange={(e) => set("name", e.target.value)} />
          </div>
          <div className="row2">
            <div className="field">
              <label>Adresse IP ou nom d'hôte</label>
              <input type="text" value={h.address} placeholder="10.10.0.2" onChange={(e) => set("address", e.target.value)} />
            </div>
            <div className="field">
              <label>Port</label>
              <input type="number" min={1} max={65535} value={h.port} onChange={(e) => set("port", Number(e.target.value) || 22)} />
            </div>
          </div>
          <div className="row-2eq">
            <div className="field">
              <label>Utilisateur</label>
              <input type="text" value={h.username} placeholder="admin" onChange={(e) => set("username", e.target.value)} />
            </div>
            <div className="field">
              <label>Site</label>
              <Select
                value={h.siteId}
                onChange={(v) => set("siteId", v)}
                options={[{ value: "", label: "— Sans site —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]}
              />
            </div>
          </div>

          <div className="field">
            <label>Authentification</label>
            <Select<Host["auth"]>
              value={h.auth}
              onChange={(v) => set("auth", v)}
              options={[
                { value: "password", label: "Mot de passe (demandé à chaque connexion)" },
                { value: "key", label: "Clé privée" },
                { value: "agent", label: "Agent SSH de Windows" },
              ]}
            />
          </div>

          {h.auth === "key" && (
            <div className="field">
              <label>Fichier de clé privée</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input type="text" value={h.keyPath} placeholder="C:\Users\…\.ssh\id_ed25519" onChange={(e) => set("keyPath", e.target.value)} />
                <button type="button" className="btn ghost" onClick={async () => { const p = await api.pickKeyFile(); if (p) set("keyPath", p); }}>
                  <IconFolder size={14} />
                </button>
              </div>
              <div className="hint">Clé OpenSSH. Une clé PuTTY (.ppk) doit d'abord être exportée au format OpenSSH depuis PuTTYgen.</div>
            </div>
          )}

          <label className="check">
            <input type="checkbox" checked={h.legacy} onChange={(e) => set("legacy", e.target.checked)} />
            <span className="txt">
              Mode legacy
              <small>
                Autorise les algorithmes anciens (diffie-hellman-group1-sha1, ssh-rsa, aes-cbc, hmac-sha1) exigés par les
                IOS 12.x, ProCurve et autres équipements datés. À n'activer que si la connexion échoue avec
                « no common algorithm ».
              </small>
            </span>
          </label>

          <div className="field">
            <label>Notes</label>
            <textarea value={h.notes} placeholder="Baie B2, uplink fibre vers le cœur…" onChange={(e) => set("notes", e.target.value)} />
          </div>
        </div>
        <div className="foot">
          {host.id && onDelete && (
            <button type="button" className="btn danger mr" onClick={() => onDelete(host.id)}>Supprimer</button>
          )}
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn primary" disabled={!valid}>Enregistrer</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- site ---------------- */

export function SiteDialog({
  site, onSave, onDelete, onClose,
}: {
  site: Site | null;
  onSave: (s: Site) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [s, setS] = useState<Site>(
    site ?? { id: "", name: "", color: SITE_COLORS[0], collapsed: false, order: 0 },
  );
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        className="dialog"
        style={{ width: "min(420px, calc(100vw - 48px))" }}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (s.name.trim()) onSave({ ...s, name: s.name.trim() }); }}
      >
        <h2>{site ? "Modifier le site" : "Nouveau site"}</h2>
        <div className="form">
          <div className="field">
            <label>Nom du site</label>
            <input ref={first} type="text" value={s.name} placeholder="Ferme du Manoir" onChange={(e) => setS({ ...s, name: e.target.value })} />
          </div>
          <div className="field">
            <label>Couleur</label>
            <div className="swatches">
              {SITE_COLORS.map((c) => (
                <button
                  key={c} type="button"
                  className={`swatch${s.color.toUpperCase() === c ? " sel" : ""}`}
                  style={{ background: c }}
                  title={c}
                  onClick={() => setS({ ...s, color: c })}
                />
              ))}
              <label
                className={`swatch custom${SITE_COLORS.includes(s.color.toUpperCase()) ? "" : " sel"}`}
                style={SITE_COLORS.includes(s.color.toUpperCase()) ? undefined : { background: s.color }}
                title="Autre couleur…"
              >
                <input type="color" value={s.color} onChange={(e) => setS({ ...s, color: e.target.value.toUpperCase() })} />
                <span>+</span>
              </label>
            </div>
            <div className="site-preview" style={{ ["--row-accent" as any]: s.color }}>
              <span className="bullet" />
              <span className="name" style={{ color: s.color }}>{s.name.trim() || "Aperçu du site"}</span>
            </div>
          </div>
        </div>
        <div className="foot">
          {site && onDelete && <button type="button" className="btn danger mr" onClick={() => onDelete(site.id)}>Supprimer</button>}
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn primary" disabled={!s.name.trim()}>Enregistrer</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- connect ---------------- */

export function ConnectDialog({
  host, busy, error, onConnect, onClose, onForgetKey,
}: {
  host: Host;
  busy: boolean;
  error: string;
  onConnect: (h: Host, secret: string) => void;
  onClose: () => void;
  onForgetKey: (h: Host) => void;
}) {
  const [h, setH] = useState<Host>(host);
  const [secret, setSecret] = useState("");
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!h.username) userRef.current?.focus();
    else passRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const needsSecret = h.auth === "password" || h.auth === "key";
  const valid = h.username.trim() !== "" && (h.auth !== "password" || secret !== "");
  const keyChanged = error.includes("clé d'hôte");

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form
        className="dialog"
        style={{ width: "min(460px, calc(100vw - 48px))" }}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (valid && !busy) onConnect(h, secret); }}
      >
        <h2>Connexion à {h.name || h.address}</h2>
        <div className="sub">{h.address}:{h.port} · {h.auth === "agent" ? "agent SSH" : h.auth === "key" ? "clé privée" : "mot de passe"}{h.legacy ? " · legacy" : ""}</div>
        <div className="form">
          {!host.username && (
            <div className="field">
              <label>Utilisateur</label>
              <input ref={userRef} type="text" value={h.username} placeholder="admin" onChange={(e) => setH({ ...h, username: e.target.value })} />
            </div>
          )}
          {needsSecret && (
            <div className="field">
              <label>{h.auth === "key" ? "Phrase secrète de la clé (si protégée)" : "Mot de passe"}</label>
              <input ref={passRef} type="password" value={secret} autoComplete="off" onChange={(e) => setSecret(e.target.value)} />
              <div className="hint">Utilisé pour cette connexion uniquement — rien n'est écrit sur le disque.</div>
            </div>
          )}
          {!host.id && (
            <label className="check">
              <input type="checkbox" checked={h.legacy} onChange={(e) => setH({ ...h, legacy: e.target.checked })} />
              <span className="txt">Mode legacy<small>Pour les équipements anciens qui refusent les algorithmes modernes.</small></span>
            </label>
          )}
          {error && <div className="err">{error}</div>}
        </div>
        <div className="foot">
          {keyChanged && (
            <button type="button" className="btn danger mr" onClick={() => onForgetKey(h)}>Oublier la clé connue</button>
          )}
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Annuler</button>
          <button type="submit" className="btn primary" disabled={!valid || busy}>{busy ? "Connexion…" : "Se connecter"}</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- settings ---------------- */

export function SettingsDialog({
  settings, shells, logDir, dataDir, version, onSave, onClose,
}: {
  settings: Settings;
  shells: ShellProfile[];
  logDir: string;
  dataDir: string;
  version: string;
  onSave: (s: Settings) => void;
  onClose: () => void;
}) {
  const [s, setS] = useState<Settings>(settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }));

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSave(s); }}>
        <h2>Réglages</h2>
        <div className="sub">tramway {version} · configuration dans {dataDir}</div>
        <div className="form">
          <div className="row-2eq">
            <div className="field">
              <label>Thème</label>
              <Select<Settings["theme"]>
                value={s.theme}
                onChange={(v) => set("theme", v)}
                options={[
                  { value: "dark", label: "Sombre" },
                  { value: "light", label: "Clair" },
                  { value: "system", label: "Suivre Windows" },
                ]}
              />
            </div>
            <div className="field">
              <label>Curseur</label>
              <Select<Settings["cursorStyle"]>
                value={s.cursorStyle}
                onChange={(v) => set("cursorStyle", v)}
                options={[
                  { value: "bar", label: "Barre" },
                  { value: "block", label: "Bloc" },
                  { value: "underline", label: "Souligné" },
                ]}
              />
            </div>
          </div>

          <div className="field">
            <label>Police du terminal</label>
            <input type="text" value={s.fontFamily} onChange={(e) => set("fontFamily", e.target.value)} />
          </div>

          <div className="row-2eq">
            <div className="field">
              <label>Taille</label>
              <input type="number" min={8} max={28} value={s.fontSize} onChange={(e) => set("fontSize", Number(e.target.value) || 14)} />
            </div>
            <div className="field">
              <label>Lignes d'historique</label>
              <input type="number" min={1000} max={200000} step={1000} value={s.scrollback} onChange={(e) => set("scrollback", Number(e.target.value) || 20000)} />
            </div>
          </div>

          <div className="field">
            <label>Dossier des journaux</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input type="text" value={s.logDir} placeholder={logDir} onChange={(e) => set("logDir", e.target.value)} />
              <button type="button" className="btn ghost" onClick={async () => { const p = await api.pickLogDir(); if (p) set("logDir", p); }}>
                <IconFolder size={14} />
              </button>
            </div>
          </div>

          <div className="row-2eq">
            <div className="field">
              <label>Format des journaux</label>
              <Select<Settings["logMode"]>
                value={s.logMode}
                onChange={(v) => set("logMode", v)}
                options={[
                  { value: "clean", label: "Texte lisible (codes ANSI retirés)" },
                  { value: "raw", label: "Brut (flux tel quel)" },
                ]}
              />
            </div>
            <div className="field">
              <label>Keepalive (secondes, 0 = off)</label>
              <input type="number" min={0} max={600} value={s.keepalive} onChange={(e) => set("keepalive", Number(e.target.value) || 0)} />
            </div>
          </div>

          <div className="field">
            <label>Terminal local par défaut (Ctrl+Maj+T)</label>
            <Select
              value={s.defaultShell ?? ""}
              onChange={(v) => set("defaultShell", v)}
              options={[
                { value: "", label: shells[0] ? `Automatique (${shells[0].name})` : "Automatique" },
                ...shells.map((sh) => ({ value: sh.id, label: sh.name })),
              ]}
            />
          </div>

          <label className="check">
            <input type="checkbox" checked={s.autoLog} onChange={(e) => set("autoLog", e.target.checked)} />
            <span className="txt">Journaliser automatiquement<small>Chaque nouvelle session écrit un fichier .log dès l'ouverture.</small></span>
          </label>
        </div>
        <div className="foot">
          <button type="button" className="btn ghost mr" onClick={() => api.openFolder(s.logDir || logDir)}>Ouvrir le dossier</button>
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn primary">Enregistrer</button>
        </div>
      </form>
    </div>
  );
}
