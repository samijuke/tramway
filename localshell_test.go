//go:build !windows

package main

import (
	"strings"
	"testing"
	"time"
)

func TestLocalShellRoundTrip(t *testing.T) {
	app := newTestApp(t)
	shells := app.ListShells()
	if len(shells) == 0 {
		t.Skip("aucun shell local sur cette machine")
	}
	data := &collector{done: make(chan struct{})}
	status := newStatusCollector()
	app.emitHook = func(ev string, p any) { data.hook(ev, p); status.hook(ev, p) }

	id, err := app.OpenLocal(shells[0].ID, 100, 30)
	if err != nil {
		t.Fatalf("ouverture du shell : %v", err)
	}
	app.Attach(id)
	if err := app.Resize(id, 132, 40); err != nil {
		t.Errorf("redimensionnement : %v", err)
	}
	if err := app.Send(id, "echo tram$((40+2))way\r"); err != nil {
		t.Fatalf("envoi : %v", err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && !strings.Contains(data.String(), "tram42way") {
		time.Sleep(40 * time.Millisecond)
	}
	if !strings.Contains(data.String(), "tram42way") {
		t.Fatalf("le shell n'a pas exécuté la commande, reçu : %q", data.String())
	}

	// Leaving the shell closes the tab with a reason.
	_ = app.Send(id, "exit 3\r")
	st := status.wait(t)
	if st.ID != id || !strings.Contains(st.Message, "code 3") {
		t.Errorf("fermeture : %+v", st)
	}
}

func TestOpenLocalUnknownShell(t *testing.T) {
	app := newTestApp(t)
	app.emitHook = func(string, any) {}
	if _, err := app.OpenLocal("nexiste-pas", 80, 24); err == nil {
		t.Fatal("un shell inconnu aurait dû être refusé")
	}
}
