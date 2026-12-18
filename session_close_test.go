package main

import (
	"sync"
	"testing"
	"time"
)

// statusCollector records the "closed" status a tab receives.
type statusCollector struct {
	mu     sync.Mutex
	closed chan TermStatus
}

func newStatusCollector() *statusCollector {
	return &statusCollector{closed: make(chan TermStatus, 4)}
}

func (c *statusCollector) hook(event string, payload any) {
	if event != "term:status" {
		return
	}
	if st, ok := payload.(TermStatus); ok && st.Status == "closed" {
		c.closed <- st
	}
}

func (c *statusCollector) wait(t *testing.T) TermStatus {
	t.Helper()
	select {
	case st := <-c.closed:
		return st
	case <-time.After(6 * time.Second):
		t.Fatal("la fermeture de la session n'a jamais été signalée")
		return TermStatus{}
	}
}

// A switch closing the shell (exit, exec-timeout) must be told apart from a
// lost link, so the UI can say what happened.
func TestDeviceClosedSessionIsReported(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	col := newStatusCollector()
	app.emitHook = col.hook

	h := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}
	id, err := app.Connect(h, "secret", 80, 24)
	if err != nil {
		t.Fatalf("connexion : %v", err)
	}
	app.Attach(id)
	if err := app.Send(id, "exit\r"); err != nil {
		t.Fatalf("envoi : %v", err)
	}
	st := col.wait(t)
	if st.ID != id {
		t.Fatalf("fermeture signalée pour %q, attendu %q", st.ID, id)
	}
	if st.Message != "fermée par l'équipement" {
		t.Errorf("motif : %q", st.Message)
	}
}

func TestLostLinkIsReported(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	col := newStatusCollector()
	app.emitHook = col.hook

	h := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}
	id, err := app.Connect(h, "secret", 80, 24)
	if err != nil {
		t.Fatalf("connexion : %v", err)
	}
	app.Attach(id)
	s, err := app.session(id)
	if err != nil {
		t.Fatal(err)
	}
	// Cut the transport under the session, as a dead link would.
	s.closer()
	st := col.wait(t)
	if st.Message != "connexion perdue" {
		t.Errorf("motif : %q", st.Message)
	}
}

func TestReorderSites(t *testing.T) {
	app := newTestApp(t)
	var ids []string
	for _, n := range []string{"A", "B", "C", "D"} {
		c := app.UpsertSite(Site{Name: n})
		ids = append(ids, c.Sites[len(c.Sites)-1].ID)
	}
	// D first, then B; A and C were not listed and keep their order after.
	c := app.ReorderSites([]string{ids[3], ids[1]})
	var got []string
	for _, s := range c.Sites {
		got = append(got, s.Name)
	}
	want := []string{"D", "B", "A", "C"}
	for i := range want {
		if got[i] != want[i] || c.Sites[i].Order != i {
			t.Fatalf("ordre %v, attendu %v", got, want)
		}
	}
	// A new site after a deletion lands last, not on a duplicate rank.
	app.DeleteSite(ids[0])
	c = app.UpsertSite(Site{Name: "E"})
	last := c.Sites[len(c.Sites)-1]
	for _, s := range c.Sites[:len(c.Sites)-1] {
		if s.Order >= last.Order {
			t.Fatalf("le nouveau site devrait être en dernier : %+v", c.Sites)
		}
	}
}
