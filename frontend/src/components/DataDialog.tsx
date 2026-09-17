import { useState } from "react";
import { api } from "../api";
import type { Config, ImportPreview } from "../types";
import { IconFolder, IconLayers, IconSave } from "../icons";

interface Props {
  config: Config;
  onImported: (c: Config, summary: string) => void;
  onExported: (path: string) => void;
  onClose: () => void;
}

/**
 * Moving the address book between machines. Settings stay behind — they
 * describe the workstation, not the equipment — and so do the known host
 * keys, because trust established on one machine should not travel.
 */
export default function DataDialog({ config, onImported, onExported, onClose }: Props) {
  const [withHistoryOut, setWithHistoryOut] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [withHistoryIn, setWithHistoryIn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const doExport = async () => {
    setBusy(true); setError("");
    try {
      const p = await api.exportCarnet(withHistoryOut);
      if (p) onExported(p);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  const doPick = async () => {
    setBusy(true); setError("");
    try {
      const p = await api.pickCarnet();
      if (p) { setPreview(p); setWithHistoryIn(p.hasHistory); }
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally { setBusy(false); }
  };

  const doImport = async () => {
    if (!preview) return;
    setBusy(true); setError("");
    try {
      const r = await api.importCarnet(preview.bundle, mode, withHistoryIn && preview.hasHistory);
      const bits = [
        `${r.hostsAdded} équipement${r.hostsAdded > 1 ? "s" : ""} ajouté${r.hostsAdded > 1 ? "s" : ""}`,
        r.sitesAdded ? `${r.sitesAdded} site${r.sitesAdded > 1 ? "s" : ""} créé${r.sitesAdded > 1 ? "s" : ""}` : "",
        r.hostsSkipped ? `${r.hostsSkipped} déjà présent${r.hostsSkipped > 1 ? "s" : ""}` : "",
      ].filter(Boolean);
      onImported(r.config, bits.join(", "));
    } catch (e: any) {
      setError(String(e?.message ?? e));
      setBusy(false);
    }
  };

  const when = preview?.bundle.exportedAt ? new Date(preview.bundle.exportedAt).toLocaleString("fr-CH") : "";

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Carnet d'équipements</h2>
        <div className="sub">
          Sites et équipements uniquement. Les réglages et les clés d'hôte connues restent sur cette machine.
        </div>

        <div className="form">
          <div className="pane">
            <div className="pane-head"><IconSave size={15} /> Exporter</div>
            <p className="pane-txt">
              {config.sites.length} site{config.sites.length > 1 ? "s" : ""} et {config.hosts.length} équipement
              {config.hosts.length > 1 ? "s" : ""} seront écrits dans un fichier JSON.
            </p>
            <label className="check">
              <input type="checkbox" checked={withHistoryOut} onChange={(e) => setWithHistoryOut(e.target.checked)} />
              <span className="txt">Inclure l'historique des commandes<small>Les commandes tapées sur chaque équipement.</small></span>
            </label>
            <button className="btn ghost" disabled={busy || config.hosts.length === 0} onClick={doExport}>
              Exporter le carnet…
            </button>
          </div>

          <div className="pane">
            <div className="pane-head"><IconLayers size={15} /> Importer</div>

            {!preview && (
              <>
                <p className="pane-txt">Choisissez un carnet exporté depuis Termify.</p>
                <button className="btn ghost" disabled={busy} onClick={doPick}>
                  <IconFolder size={14} /> Choisir un fichier…
                </button>
              </>
            )}

            {preview && (
              <>
                <p className="pane-txt">
                  <b>{preview.siteCount} site{preview.siteCount > 1 ? "s" : ""}</b> et{" "}
                  <b>{preview.hostCount} équipement{preview.hostCount > 1 ? "s" : ""}</b>
                  {when ? ` · exporté le ${when}` : ""}
                  {preview.bundle.appVersion ? ` · Termify ${preview.bundle.appVersion}` : ""}
                </p>

                <label className="check">
                  <input type="radio" name="mode" checked={mode === "merge"} onChange={() => setMode("merge")} />
                  <span className="txt">Fusionner<small>Ajoute ce qui manque. Rien de ce qui existe déjà n'est modifié ni écrasé.</small></span>
                </label>
                <label className="check">
                  <input type="radio" name="mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
                  <span className="txt">Remplacer<small>Vide le carnet actuel avant d'importer. Les réglages ne sont pas touchés.</small></span>
                </label>

                {preview.hasHistory && (
                  <label className="check">
                    <input type="checkbox" checked={withHistoryIn} onChange={(e) => setWithHistoryIn(e.target.checked)} />
                    <span className="txt">Importer aussi l'historique des commandes</span>
                  </label>
                )}

                {mode === "replace" && (
                  <div className="warn">
                    Vos {config.sites.length} site{config.sites.length > 1 ? "s" : ""} et {config.hosts.length} équipement
                    {config.hosts.length > 1 ? "s" : ""} actuels seront supprimés.
                  </div>
                )}

                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn ghost" disabled={busy} onClick={() => setPreview(null)}>Changer de fichier</button>
                  <button className={`btn ${mode === "replace" ? "danger" : "primary"}`} disabled={busy} onClick={doImport}>
                    {busy ? "Import…" : mode === "replace" ? "Remplacer le carnet" : "Fusionner"}
                  </button>
                </div>
              </>
            )}
          </div>

          {error && <div className="err">{error}</div>}
        </div>

        <div className="foot">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Fermer</button>
        </div>
      </div>
    </div>
  );
}
