import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { bridgeReport } from "./api";
import "./app.css";

/** A render failure must produce a readable message, never a blank window. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="fatal">
        <b>tramway a rencontré une erreur</b>
        <pre>{`${error.stack || error.message}\n\n${bridgeReport()}`}</pre>
        <button className="btn ghost" onClick={() => location.reload()}>Recharger</button>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <Boundary>
    <App />
  </Boundary>,
);
