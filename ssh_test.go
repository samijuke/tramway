package main

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
)

// testServer is a minimal SSH server that echoes whatever the client types,
// standing in for a switch's CLI.
type testServer struct {
	ln   net.Listener
	addr string
	port int
}

func newHostKey(t *testing.T) ssh.Signer {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return signer
}

// startServer runs an echo SSH server. When legacyOnly is set the server
// offers only the ancient algorithms an old switch would, so the client is
// forced down the legacy path.
func startServer(t *testing.T, password string, legacyOnly bool) *testServer {
	t.Helper()
	cfg := &ssh.ServerConfig{
		PasswordCallback: func(_ ssh.ConnMetadata, pass []byte) (*ssh.Permissions, error) {
			if string(pass) == password {
				return nil, nil
			}
			return nil, fmt.Errorf("mot de passe refusé")
		},
	}
	if legacyOnly {
		cfg.KeyExchanges = []string{"diffie-hellman-group1-sha1"}
		cfg.Ciphers = []string{"aes128-cbc"}
		cfg.MACs = []string{"hmac-sha1"}
	}
	cfg.AddHostKey(newHostKey(t))

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	port, _ := strconv.Atoi(portStr)
	s := &testServer{ln: ln, addr: "127.0.0.1", port: port}

	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go serve(c, cfg)
		}
	}()
	t.Cleanup(func() { _ = ln.Close() })
	return s
}

func serve(c net.Conn, cfg *ssh.ServerConfig) {
	conn, chans, reqs, err := ssh.NewServerConn(c, cfg)
	if err != nil {
		_ = c.Close()
		return
	}
	defer conn.Close()
	go ssh.DiscardRequests(reqs)
	for nc := range chans {
		if nc.ChannelType() != "session" {
			_ = nc.Reject(ssh.UnknownChannelType, "nope")
			continue
		}
		ch, chReqs, err := nc.Accept()
		if err != nil {
			return
		}
		go func() {
			for r := range chReqs {
				switch r.Type {
				case "pty-req", "shell", "window-change":
					if r.WantReply {
						_ = r.Reply(true, nil)
					}
				default:
					if r.WantReply {
						_ = r.Reply(false, nil)
					}
				}
			}
		}()
		go func() {
			defer ch.Close()
			_, _ = ch.Write([]byte("switch> "))
			buf := make([]byte, 256)
			var line []byte
			for {
				n, err := ch.Read(buf)
				if n > 0 {
					_, _ = ch.Write(buf[:n]) // echo, like a device with local echo
					line = append(line, buf[:n]...)
					// "exit" ends the shell from the device side, as an
					// idle timeout on a switch would
					if strings.Contains(string(line), "exit\r") {
						return
					}
				}
				if err != nil {
					return
				}
			}
		}()
	}
}

type collector struct {
	mu   sync.Mutex
	data strings.Builder
	done chan struct{}
	once sync.Once
}

func (c *collector) hook(event string, payload any) {
	if event != "term:data" {
		return
	}
	td, ok := payload.(TermData)
	if !ok {
		return
	}
	c.mu.Lock()
	c.data.Write(td.Data)
	c.mu.Unlock()
	c.once.Do(func() { close(c.done) })
}

func (c *collector) String() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.data.String()
}

func newTestApp(t *testing.T) *App {
	t.Helper()
	a := &App{store: &Store{dataDir: t.TempDir(), cfg: defaultConfig(), history: map[string][]string{}, knownKeys: map[string]string{}}, sessions: map[string]*Session{}}
	a.store.cfgPath = a.store.dataDir + "/tramway.json"
	return a
}

func waitFor(t *testing.T, ch chan struct{}, d time.Duration, what string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(d):
		t.Fatalf("délai dépassé en attendant %s", what)
	}
}

func TestConnectAndEcho(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	col := &collector{done: make(chan struct{})}
	app.emitHook = col.hook

	h := Host{Name: "SW-TEST", Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}
	id, err := app.Connect(h, "secret", 100, 30)
	if err != nil {
		t.Fatalf("connexion : %v", err)
	}
	app.Attach(id)
	waitFor(t, col.done, 5*time.Second, "la bannière du serveur")

	if err := app.Send(id, "show version\r"); err != nil {
		t.Fatalf("envoi : %v", err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if strings.Contains(col.String(), "show version") {
			break
		}
		time.Sleep(40 * time.Millisecond)
	}
	got := col.String()
	if !strings.Contains(got, "switch>") {
		t.Errorf("bannière absente, reçu : %q", got)
	}
	if !strings.Contains(got, "show version") {
		t.Errorf("écho absent, reçu : %q", got)
	}
	if err := app.Resize(id, 132, 40); err != nil {
		t.Errorf("redimensionnement : %v", err)
	}
	app.Disconnect(id)
}

func TestWrongPasswordIsRejected(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	app.emitHook = func(string, any) {}
	h := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}
	if _, err := app.Connect(h, "mauvais", 80, 24); err == nil {
		t.Fatal("un mot de passe erroné aurait dû être refusé")
	}
}

// The whole point of the "legacy" switch: an old device negotiating
// diffie-hellman-group1-sha1 / aes128-cbc / hmac-sha1.
func TestLegacyOnlyServer(t *testing.T) {
	srv := startServer(t, "secret", true)
	app := newTestApp(t)
	app.emitHook = func(string, any) {}

	modern := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password", Legacy: false}
	if _, err := app.Connect(modern, "secret", 80, 24); err == nil {
		t.Fatal("sans le mode legacy, la négociation aurait dû échouer")
	} else if !strings.Contains(err.Error(), "algorithm") {
		t.Logf("erreur obtenue (attendue) : %v", err)
	}

	col := &collector{done: make(chan struct{})}
	app.emitHook = col.hook
	legacy := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password", Legacy: true}
	id, err := app.Connect(legacy, "secret", 80, 24)
	if err != nil {
		t.Fatalf("le mode legacy aurait dû aboutir : %v", err)
	}
	app.Attach(id)
	waitFor(t, col.done, 5*time.Second, "la bannière du serveur legacy")
	app.Disconnect(id)
}

func TestHostKeyChangeIsDetected(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	app.emitHook = func(string, any) {}
	h := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}

	id, err := app.Connect(h, "secret", 80, 24)
	if err != nil {
		t.Fatalf("première connexion : %v", err)
	}
	app.Disconnect(id)

	// Pretend the device was replaced: store a different fingerprint.
	app.store.RememberKey(fmt.Sprintf("%s:%d", srv.addr, srv.port), "SHA256:autrechose")
	_, err = app.Connect(h, "secret", 80, 24)
	if err == nil {
		t.Fatal("un changement de clé d'hôte aurait dû être signalé")
	}
	if !strings.Contains(err.Error(), "clé d'hôte") {
		t.Errorf("message inattendu : %v", err)
	}
}

func TestSessionLogging(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	col := &collector{done: make(chan struct{})}
	app.emitHook = col.hook

	h := Host{Name: "SW LOG/01", Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}
	id, err := app.Connect(h, "secret", 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	app.Attach(id)
	st, err := app.ToggleLog(id, h.Name)
	if err != nil || !st.Active {
		t.Fatalf("activation du journal : %v %+v", err, st)
	}
	_ = app.Send(id, "\x1b[31mshow run\x1b[0m\r")
	time.Sleep(600 * time.Millisecond)
	st2, _ := app.ToggleLog(id, h.Name)
	if st2.Active {
		t.Fatal("le journal aurait dû être fermé")
	}
	b, err := readFile(st.Path)
	if err != nil {
		t.Fatalf("lecture du journal : %v", err)
	}
	text := string(b)
	if !strings.Contains(text, "show run") {
		t.Errorf("le journal ne contient pas la commande : %q", text)
	}
	if strings.Contains(text, "\x1b[31m") {
		t.Errorf("les séquences ANSI auraient dû être retirées : %q", text)
	}
	if strings.ContainsAny(st.Path, "/\\") && strings.Contains(st.Path, "SW LOG/01") {
		t.Errorf("le nom de fichier n'a pas été assaini : %s", st.Path)
	}
	app.Disconnect(id)
}

func TestStripANSI(t *testing.T) {
	cases := map[string]string{
		"\x1b[31mrouge\x1b[0m":    "rouge",
		"a\x1b[2Kb":               "ab",
		"\x1b]0;titre\x07texte":   "texte",
		"ligne1\r\nligne2":        "ligne1\nligne2",
		"prompt#\x08 ":            "prompt# ",
		"\x1b[?25lcaché\x1b[?25h": "caché",
	}
	for in, want := range cases {
		if got := string(stripANSI([]byte(in))); got != want {
			t.Errorf("stripANSI(%q) = %q, attendu %q", in, got, want)
		}
	}
}

func TestHistoryRoundTrip(t *testing.T) {
	app := newTestApp(t)
	app.AddHistory("h1", "show run")
	app.AddHistory("h1", "show vlan")
	app.AddHistory("h1", "show run") // remonte en fin de liste sans doublon
	got := app.History("h1")
	want := []string{"show vlan", "show run"}
	if len(got) != len(want) {
		t.Fatalf("historique = %v, attendu %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("historique = %v, attendu %v", got, want)
		}
	}
	for i := 0; i < historyLimit+50; i++ {
		app.AddHistory("h2", fmt.Sprintf("cmd%d", i))
	}
	if n := len(app.History("h2")); n != historyLimit {
		t.Errorf("l'historique devrait être plafonné à %d, obtenu %d", historyLimit, n)
	}
}

func TestConfigPersistence(t *testing.T) {
	dir := t.TempDir()
	s := &Store{dataDir: dir, cfgPath: dir + "/tramway.json", cfg: defaultConfig(), history: map[string][]string{}, knownKeys: map[string]string{}}
	c := s.UpsertSite(Site{Name: "Nyon", Color: "#7C9CFF"})
	siteID := c.Sites[0].ID
	c = s.UpsertHost(Host{Name: "SW1", Address: "10.0.0.1", Username: "admin", SiteID: siteID})
	if len(c.Hosts) != 1 || c.Hosts[0].Port != 22 {
		t.Fatalf("hôte mal enregistré : %+v", c.Hosts)
	}
	hostID := c.Hosts[0].ID

	s2 := &Store{dataDir: dir, cfgPath: dir + "/tramway.json", history: map[string][]string{}, knownKeys: map[string]string{}}
	s2.load()
	got := s2.Snapshot()
	if len(got.Sites) != 1 || len(got.Hosts) != 1 || got.Hosts[0].SiteID != siteID {
		t.Fatalf("relecture incorrecte : %+v", got)
	}
	got = s2.DeleteSite(siteID)
	if got.Hosts[0].SiteID != "" {
		t.Error("les hôtes du site supprimé devraient devenir orphelins, pas disparaître")
	}
	got = s2.DeleteHost(hostID)
	if len(got.Hosts) != 0 {
		t.Error("l'hôte aurait dû être supprimé")
	}
}

func TestLegacyAlgorithmsWiden(t *testing.T) {
	al := legacyAlgorithms()
	std := ssh.SupportedAlgorithms()
	if len(al.KeyExchanges) <= len(std.KeyExchanges) {
		t.Error("le mode legacy devrait ajouter des algorithmes d'échange de clés")
	}
	if len(al.Ciphers) <= len(std.Ciphers) {
		t.Error("le mode legacy devrait ajouter des chiffrements")
	}
	// strong algorithms must still come first
	if al.KeyExchanges[0] != std.KeyExchanges[0] {
		t.Error("les algorithmes modernes doivent rester prioritaires")
	}
	found := false
	for _, k := range al.KeyExchanges {
		if k == "diffie-hellman-group1-sha1" {
			found = true
		}
	}
	if !found {
		t.Error("diffie-hellman-group1-sha1 attendu en mode legacy")
	}
}

func readFile(p string) ([]byte, error) {
	f, err := openRead(p)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}

// The device banner arrives milliseconds after the shell opens, well before
// the UI has mounted its terminal. Nothing may be dropped in that window.
func TestOutputBeforeAttachIsReplayed(t *testing.T) {
	srv := startServer(t, "secret", false)
	app := newTestApp(t)
	col := &collector{done: make(chan struct{})}
	app.emitHook = col.hook

	h := Host{Address: srv.addr, Port: srv.port, Username: "admin", Auth: "password"}
	id, err := app.Connect(h, "secret", 80, 24)
	if err != nil {
		t.Fatal(err)
	}
	// Simulate a slow UI: the banner is already on the wire.
	time.Sleep(400 * time.Millisecond)
	if got := col.String(); got != "" {
		t.Fatalf("aucune donnée ne doit être émise avant l'attachement, reçu %q", got)
	}
	app.Attach(id)
	waitFor(t, col.done, 3*time.Second, "la relecture du tampon")
	if !strings.Contains(col.String(), "switch>") {
		t.Errorf("la bannière aurait dû être rejouée, reçu %q", col.String())
	}
	app.Disconnect(id)
}

// A fresh install has no sites and no hosts. Go marshals a nil slice as
// `null`, and the UI spreads these arrays — `[...null]` throws before a single
// pixel is drawn. Every collection crossing to the frontend must be `[]`.
func TestEmptyCollectionsMarshalAsArrays(t *testing.T) {
	dir := t.TempDir()
	s := &Store{dataDir: dir, cfgPath: dir + "/tramway.json", cfg: defaultConfig(), history: map[string][]string{}, knownKeys: map[string]string{}}
	app := &App{store: s, sessions: map[string]*Session{}}

	b, err := json.Marshal(app.Bootstrap())
	if err != nil {
		t.Fatal(err)
	}
	payload := string(b)
	for _, field := range []string{`"sites":[]`, `"hosts":[]`} {
		if !strings.Contains(payload, field) {
			t.Errorf("Bootstrap devrait contenir %s, obtenu : %s", field, payload)
		}
	}
	if strings.Contains(payload, "null") {
		t.Errorf("Bootstrap ne doit émettre aucun null : %s", payload)
	}

	for name, got := range map[string]any{
		"History":     app.History("inconnu"),
		"SortedHosts": app.SortedHosts(),
		"UpsertHost":  app.UpsertHost(Host{Address: "10.0.0.1", Username: "admin"}).Sites,
	} {
		raw, err := json.Marshal(got)
		if err != nil {
			t.Fatal(err)
		}
		if string(raw) == "null" {
			t.Errorf("%s renvoie null au lieu d'un tableau vide", name)
		}
	}

	// deleting the last host must not turn the collection back into null
	cfg := app.UpsertHost(Host{Address: "10.0.0.2", Username: "admin"})
	for _, h := range cfg.Hosts {
		cfg = app.DeleteHost(h.ID)
	}
	raw, _ := json.Marshal(cfg.Hosts)
	if string(raw) != "[]" {
		t.Errorf("après suppression du dernier hôte, hosts = %s, attendu []", raw)
	}
}
