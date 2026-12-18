import { useEffect, useRef, useState } from "react";
import type { Pane } from "../types";
import { IconClose, IconRefresh, IconUnplugged } from "../icons";

/** What the reason given by the backend most likely means, in plain words. */
function explain(p: Pane): string {
  const m = p.message ?? "";
  if (p.kind === "local") return "Le shell local s'est terminé.";
  if (m.startsWith("fermée par l'équipement")) {
    return "L'équipement a fermé la session : délai d'inactivité (exec-timeout, idle-timeout), « exit » ou redémarrage.";
  }
  if (m.startsWith("connexion perdue")) {
    return "Le lien réseau est tombé ou l'équipement ne répond plus.";
  }
  return "La session SSH s'est terminée.";
}

function clock(t?: number) {
  return t ? new Date(t).toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" }) : "";
}

function ago(t: number | undefined, now: number) {
  if (!t) return "";
  const min = Math.floor((now - t) / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return `il y a ${h} h ${String(min % 60).padStart(2, "0")}`;
}

/** Re-renders every 30 s so "il y a N min" stays true. */
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  return now;
}

interface Props {
  pane: Pane;
  /** The pane has the keyboard: the notice takes it so Enter reconnects. */
  focused: boolean;
  onReconnect: () => void;
  onClose: () => void;
  onHide: () => void;
}

/**
 * Shown over a terminal whose session has ended, so a disconnection cannot go
 * unnoticed: before, the only sign was a grey line at the bottom of the
 * scrollback and keystrokes silently going nowhere.
 */
export function DisconnectNotice({ pane, focused, onReconnect, onClose, onHide }: Props) {
  const now = useNow();
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) primary.current?.focus();
  }, [focused]);

  const local = pane.kind === "local";
  return (
    <div className="dc-scrim" onMouseDown={(e) => e.stopPropagation()}>
      <div
        className="dc-card"
        role="alertdialog"
        aria-label="Session fermée"
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onHide(); }
        }}
      >
        <div className="dc-icon"><IconUnplugged size={20} /></div>
        <div className="dc-title">{local ? "Shell terminé" : "Déconnecté"}</div>
        <div className="dc-host">
          {pane.title}
          {!local && <span> · {pane.host.username}@{pane.host.address}</span>}
        </div>
        <div className="dc-why">
          <b>{pane.message || "session fermée"}</b> · à {clock(pane.closedAt)} ({ago(pane.closedAt, now)})
        </div>
        <div className="dc-explain">{explain(pane)}</div>
        <div className="dc-actions">
          <button ref={primary} className="btn primary" onClick={onReconnect}>
            <IconRefresh size={13} /> {local ? "Relancer" : "Reconnecter"} <span className="kbd">Entrée</span>
          </button>
          <button className="btn ghost" onClick={onHide}>Lire le terminal <span className="kbd">Échap</span></button>
          <button className="btn ghost" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}

/** The slim reminder left once the notice is put aside to read the scrollback. */
export function DisconnectBanner({ pane, onReconnect, onClose }: { pane: Pane; onReconnect: () => void; onClose: () => void }) {
  const now = useNow();
  return (
    <div className="dc-banner" onMouseDown={(e) => e.stopPropagation()}>
      <IconUnplugged size={14} />
      <span className="txt">
        <b>{pane.kind === "local" ? "Shell terminé" : "Déconnecté"}</b>
        {" · "}{pane.message || "session fermée"} · {clock(pane.closedAt)} ({ago(pane.closedAt, now)})
        <span className="hint"> — Entrée dans le terminal pour reconnecter</span>
      </span>
      <button className="tool" onClick={onReconnect}><IconRefresh size={13} /> {pane.kind === "local" ? "Relancer" : "Reconnecter"}</button>
      <button className="tool" onClick={onClose} title="Fermer ce terminal"><IconClose size={12} /></button>
    </div>
  );
}
