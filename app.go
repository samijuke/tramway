package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	wr "github.com/wailsapp/wails/v2/pkg/runtime"
)

const AppVersion = "2.1.0"

type App struct {
	ctx   context.Context
	store *Store

	// emitHook replaces the Wails event bus in tests.
	emitHook func(event string, data any)

	mu       sync.RWMutex
	sessions map[string]*Session
}

func NewApp() *App {
	return &App{store: NewStore(), sessions: map[string]*Session{}}
}

func (a *App) startup(ctx context.Context) { a.ctx = ctx }

func (a *App) shutdown(_ context.Context) {
	a.mu.Lock()
	sessions := make([]*Session, 0, len(a.sessions))
	for _, s := range a.sessions {
		sessions = append(sessions, s)
	}
	a.sessions = map[string]*Session{}
	a.mu.Unlock()
	for _, s := range sessions {
		s.Close("arrêt de l'application")
	}
}

func (a *App) emit(event string, data any) {
	if a.emitHook != nil {
		a.emitHook(event, data)
		return
	}
	if a.ctx == nil {
		return
	}
	wr.EventsEmit(a.ctx, event, data)
}

func (a *App) session(id string) (*Session, error) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	s, ok := a.sessions[id]
	if !ok {
		return nil, errors.New("session inconnue ou déjà fermée")
	}
	return s, nil
}

// ---------- bootstrap / config ----------

type Bootstrap struct {
	Config   Config              `json:"config"`
	DataDir  string              `json:"dataDir"`
	LogDir   string              `json:"logDir"`
	Version  string              `json:"version"`
	Platform string              `json:"platform"`
	Legacy   map[string][]string `json:"legacyAlgorithms"`
}

func (a *App) Bootstrap() Bootstrap {
	return Bootstrap{
		Config:   a.store.Snapshot(),
		DataDir:  a.store.DataDir(),
		LogDir:   a.store.LogDir(),
		Version:  AppVersion,
		Platform: runtime.GOOS,
		Legacy:   LegacyAlgorithmNames(),
	}
}

func (a *App) SaveSettings(s Settings) Config   { return a.store.SaveSettings(s) }
func (a *App) UpsertSite(s Site) Config         { return a.store.UpsertSite(s) }
func (a *App) DeleteSite(id string) Config      { return a.store.DeleteSite(id) }
func (a *App) ReorderSites(ids []string) Config { return a.store.ReorderSites(ids) }
func (a *App) UpsertHost(h Host) Config         { return a.store.UpsertHost(h) }
func (a *App) DeleteHost(id string) Config      { return a.store.DeleteHost(id) }
func (a *App) GetLogDir() string                { return a.store.LogDir() }

// ---------- history ----------

func (a *App) History(hostID string) []string { return a.store.History(hostID) }
func (a *App) AddHistory(hostID, cmd string)  { a.store.AddHistory(hostID, strings.TrimSpace(cmd)) }
func (a *App) ClearHistory(hostID string)     { a.store.ClearHistory(hostID) }

// ---------- connection ----------

// Connect opens an SSH shell. The secret (password or key passphrase) is used
// for this handshake only: it is never written to disk.
func (a *App) Connect(h Host, secret string, cols, rows int) (string, error) {
	if strings.TrimSpace(h.Address) == "" {
		return "", errors.New("adresse manquante")
	}
	if h.Port == 0 {
		h.Port = 22
	}
	if strings.TrimSpace(h.Username) == "" {
		return "", errors.New("nom d'utilisateur manquant")
	}
	if h.Name == "" {
		h.Name = h.Address
	}

	id := newID()
	a.emit("term:status", TermStatus{ID: id, Status: "connecting"})

	client, err := a.dial(h, secret)
	if err != nil {
		return "", err
	}

	sess, err := a.openShell(id, h, client, cols, rows)
	if err != nil {
		_ = client.Close()
		return "", err
	}

	a.mu.Lock()
	a.sessions[id] = sess
	a.mu.Unlock()

	if h.ID != "" {
		a.store.TouchHost(h.ID)
	}

	set := a.store.Snapshot().Settings
	if set.AutoLog {
		if _, err := sess.StartLog(a.store.LogDir(), h.Name, set.LogMode); err != nil {
			a.emit("term:status", TermStatus{ID: id, Status: "error", Message: "journalisation impossible : " + err.Error()})
		}
	}

	a.emit("term:status", TermStatus{ID: id, Status: "connected"})
	return id, nil
}

// Attach is called by the terminal tab once it is listening for events; it
// releases the output buffered since the session opened.
func (a *App) Attach(sessionID string) {
	if s, err := a.session(sessionID); err == nil {
		s.Attach()
	}
}

func (a *App) Send(sessionID, data string) error {
	s, err := a.session(sessionID)
	if err != nil {
		return err
	}
	return s.Write([]byte(data))
}

func (a *App) Resize(sessionID string, cols, rows int) error {
	s, err := a.session(sessionID)
	if err != nil {
		return nil // resizing a dead tab is not worth an error toast
	}
	return s.Resize(cols, rows)
}

func (a *App) Disconnect(sessionID string) {
	a.mu.Lock()
	s, ok := a.sessions[sessionID]
	delete(a.sessions, sessionID)
	a.mu.Unlock()
	if ok {
		s.Close("")
	}
}

func (a *App) ForgetHostKey(address string, port int) {
	if port == 0 {
		port = 22
	}
	a.store.ForgetKey(fmt.Sprintf("%s:%d", address, port))
}

// ---------- logging ----------

type LogState struct {
	Active bool   `json:"active"`
	Path   string `json:"path"`
}

func (a *App) ToggleLog(sessionID, hostName string) (LogState, error) {
	s, err := a.session(sessionID)
	if err != nil {
		return LogState{}, err
	}
	if p := s.LogPath(); p != "" {
		return LogState{Active: false, Path: s.StopLog()}, nil
	}
	set := a.store.Snapshot().Settings
	p, err := s.StartLog(a.store.LogDir(), hostName, set.LogMode)
	if err != nil {
		return LogState{}, err
	}
	return LogState{Active: true, Path: p}, nil
}

func (a *App) LogState(sessionID string) LogState {
	s, err := a.session(sessionID)
	if err != nil {
		return LogState{}
	}
	p := s.LogPath()
	return LogState{Active: p != "", Path: p}
}

// SaveBuffer writes the visible scrollback to a file chosen by the user.
func (a *App) SaveBuffer(hostName, content string) (string, error) {
	name := fmt.Sprintf("%s_%s.txt", sanitizeFilename(hostName), time.Now().Format("2006-01-02_150405"))
	path, err := wr.SaveFileDialog(a.ctx, wr.SaveDialogOptions{
		Title:            "Enregistrer le contenu du terminal",
		DefaultFilename:  name,
		DefaultDirectory: a.store.LogDir(),
		Filters: []wr.FileFilter{
			{DisplayName: "Fichiers texte (*.txt;*.log)", Pattern: "*.txt;*.log"},
			{DisplayName: "Tous les fichiers", Pattern: "*.*"},
		},
	})
	if err != nil || path == "" {
		return "", err
	}
	if err := writeTextFile(path, content); err != nil {
		return "", err
	}
	return path, nil
}

// ---------- address book export / import ----------

// ExportCarnet writes the address book to a file chosen by the user.
// Settings and known host keys are deliberately left out.
func (a *App) ExportCarnet(includeHistory bool) (string, error) {
	path, err := wr.SaveFileDialog(a.ctx, wr.SaveDialogOptions{
		Title:           "Exporter le carnet",
		DefaultFilename: fmt.Sprintf("tramway-carnet_%s.json", time.Now().Format("2006-01-02")),
		Filters: []wr.FileFilter{
			{DisplayName: "Carnet tramway (*.json)", Pattern: "*.json"},
			{DisplayName: "Tous les fichiers", Pattern: "*.*"},
		},
	})
	if err != nil || path == "" {
		return "", err
	}
	if !strings.HasSuffix(strings.ToLower(path), ".json") {
		path += ".json"
	}
	raw, err := json.MarshalIndent(a.store.ExportBundle(includeHistory), "", "  ")
	if err != nil {
		return "", err
	}
	if err := writeTextFile(path, string(raw)); err != nil {
		return "", err
	}
	return path, nil
}

type ImportPreview struct {
	Path       string       `json:"path"`
	Bundle     ExportBundle `json:"bundle"`
	SiteCount  int          `json:"siteCount"`
	HostCount  int          `json:"hostCount"`
	HasHistory bool         `json:"hasHistory"`
}

// PickCarnet lets the user choose a file and returns what it contains, so the
// import can be reviewed before anything is written.
func (a *App) PickCarnet() (*ImportPreview, error) {
	path, err := wr.OpenFileDialog(a.ctx, wr.OpenDialogOptions{
		Title: "Choisir un carnet tramway",
		Filters: []wr.FileFilter{
			{DisplayName: "Carnet tramway (*.json)", Pattern: "*.json"},
			{DisplayName: "Tous les fichiers", Pattern: "*.*"},
		},
	})
	if err != nil || path == "" {
		return nil, err
	}
	b, err := readBundle(path)
	if err != nil {
		return nil, err
	}
	return &ImportPreview{
		Path:       path,
		Bundle:     b,
		SiteCount:  len(b.Sites),
		HostCount:  len(b.Hosts),
		HasHistory: len(b.History) > 0,
	}, nil
}

// ImportCarnet applies a bundle. mode is "merge" (default) or "replace".
func (a *App) ImportCarnet(b ExportBundle, mode string, withHistory bool) (ImportResult, error) {
	if err := ValidateBundle(&b); err != nil {
		return ImportResult{}, err
	}
	return a.store.ImportBundle(b, mode == "replace", withHistory), nil
}

// ---------- OS helpers ----------

func (a *App) PickKeyFile() (string, error) {
	return wr.OpenFileDialog(a.ctx, wr.OpenDialogOptions{
		Title: "Choisir une clé privée",
		Filters: []wr.FileFilter{
			{DisplayName: "Clés privées", Pattern: "*.pem;*.key;id_*;*.ppk"},
			{DisplayName: "Tous les fichiers", Pattern: "*.*"},
		},
	})
}

func (a *App) PickLogDir() (string, error) {
	return wr.OpenDirectoryDialog(a.ctx, wr.OpenDialogOptions{Title: "Dossier des journaux"})
}

func (a *App) ReadClipboard() string {
	t, err := wr.ClipboardGetText(a.ctx)
	if err != nil {
		return ""
	}
	return t
}

func (a *App) WriteClipboard(text string) { _ = wr.ClipboardSetText(a.ctx, text) }

func (a *App) OpenFolder(path string) {
	if path == "" {
		path = a.store.LogDir()
	}
	switch runtime.GOOS {
	case "windows":
		_ = exec.Command("explorer", path).Start()
	case "darwin":
		_ = exec.Command("open", path).Start()
	default:
		_ = exec.Command("xdg-open", path).Start()
	}
}

// SetWindowTheme keeps the OS window (Mica backdrop, title bar) in step with
// the theme chosen in the app. Without it, switching to dark while Windows is
// in light mode leaves a light backdrop behind a dark page.
func (a *App) SetWindowTheme(theme string) {
	if a.ctx == nil {
		return
	}
	switch theme {
	case "dark":
		wr.WindowSetDarkTheme(a.ctx)
	case "light":
		wr.WindowSetLightTheme(a.ctx)
	default:
		wr.WindowSetSystemDefaultTheme(a.ctx)
	}
}

func (a *App) MinimiseWindow() { wr.WindowMinimise(a.ctx) }
func (a *App) ToggleMaximise() { wr.WindowToggleMaximise(a.ctx) }
func (a *App) CloseWindow()    { wr.Quit(a.ctx) }

// SortedHosts is used by the command palette: most recently used first.
func (a *App) SortedHosts() []Host {
	hosts := a.store.Snapshot().Hosts
	sort.SliceStable(hosts, func(i, j int) bool { return hosts[i].LastUsed > hosts[j].LastUsed })
	return hosts
}
