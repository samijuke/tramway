package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

// ---------- model ----------

type Settings struct {
	Theme       string `json:"theme"` // "dark" | "light" | "system"
	FontFamily  string `json:"fontFamily"`
	FontSize    int    `json:"fontSize"`
	Scrollback  int    `json:"scrollback"`
	AutoLog     bool   `json:"autoLog"`     // log every session by default
	LogDir      string `json:"logDir"`      // empty => <dataDir>/logs
	LogMode     string `json:"logMode"`     // "clean" (ANSI stripped) | "raw"
	Keepalive   int    `json:"keepalive"`   // seconds, 0 = off
	CursorStyle string `json:"cursorStyle"` // "bar" | "block" | "underline"
	// DefaultShell is the id of the local shell opened by Ctrl+Shift+T;
	// empty means the first one detected.
	DefaultShell string `json:"defaultShell"`
}

type Site struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	Collapsed bool   `json:"collapsed"`
	Order     int    `json:"order"`
}

type Host struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Address  string `json:"address"`
	Port     int    `json:"port"`
	Username string `json:"username"`
	SiteID   string `json:"siteId"`
	Auth     string `json:"auth"`    // "password" | "key" | "agent"
	KeyPath  string `json:"keyPath"` // for auth == "key"
	Legacy   bool   `json:"legacy"`  // allow legacy crypto (old switches)
	Notes    string `json:"notes"`
	Order    int    `json:"order"`
	LastUsed int64  `json:"lastUsed"`
}

type Config struct {
	Settings Settings `json:"settings"`
	Sites    []Site   `json:"sites"`
	Hosts    []Host   `json:"hosts"`
}

func defaultConfig() Config {
	return Config{
		Settings: Settings{
			Theme:       "dark",
			FontFamily:  "Cascadia Mono, JetBrains Mono, Consolas, monospace",
			FontSize:    14,
			Scrollback:  20000,
			AutoLog:     false,
			LogMode:     "clean",
			Keepalive:   30,
			CursorStyle: "bar",
		},
		Sites: []Site{},
		Hosts: []Host{},
	}
}

// ---------- store ----------

type Store struct {
	mu        sync.RWMutex
	dataDir   string
	cfgPath   string
	cfg       Config
	history   map[string][]string // hostID -> commands (oldest first)
	knownKeys map[string]string   // "addr:port" -> sha256 fingerprint
}

const historyLimit = 500

// cloneSlice always returns a non-nil slice. This matters: encoding/json
// marshals a nil slice as `null`, and the frontend spreads these arrays
// ([...sites]) — on a fresh install with no sites yet, `null` crashed the UI
// with "is not iterable" before anything was ever drawn.
func cloneSlice[T any](in []T) []T {
	return append(make([]T, 0, len(in)), in...)
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// resolveDataDir returns the directory holding config, logs and history.
// Portable mode: if a "tramway.json" sits next to the executable, use that folder.
func resolveDataDir() string {
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		for _, marker := range []string{"tramway.json", "termify.json"} {
			if _, err := os.Stat(filepath.Join(dir, marker)); err == nil {
				return dir
			}
		}
	}
	base, err := os.UserConfigDir()
	if err != nil || base == "" {
		base, _ = os.UserHomeDir()
	}
	return filepath.Join(base, "tramway")
}

// migrateLegacyProfile brings a profile written under the app's former name
// across, once, the first time the renamed build runs. The old folder is left
// untouched: if anything goes wrong the user still has it.
func migrateLegacyProfile(dir string) {
	if _, err := os.Stat(filepath.Join(dir, "tramway.json")); err == nil {
		return // already migrated, or a fresh install that has since been used
	}
	sources := []struct{ dir, cfg string }{
		{dir, "termify.json"}, // portable folder
		{filepath.Join(filepath.Dir(dir), "Termify"), "termify.json"}, // %APPDATA%\Termify
	}
	for _, src := range sources {
		if _, err := os.Stat(filepath.Join(src.dir, src.cfg)); err != nil {
			continue
		}
		copyIfAbsent(filepath.Join(src.dir, src.cfg), filepath.Join(dir, "tramway.json"))
		for _, name := range []string{"history.json", "known_hosts.json"} {
			copyIfAbsent(filepath.Join(src.dir, name), filepath.Join(dir, name))
		}
		return
	}
}

func copyIfAbsent(src, dst string) {
	if _, err := os.Stat(dst); err == nil {
		return
	}
	b, err := os.ReadFile(src)
	if err != nil {
		return
	}
	_ = os.WriteFile(dst, b, 0o600)
}

func NewStore() *Store {
	dir := resolveDataDir()
	_ = os.MkdirAll(dir, 0o755)
	migrateLegacyProfile(dir)
	s := &Store{
		dataDir:   dir,
		cfg:       defaultConfig(),
		history:   map[string][]string{},
		knownKeys: map[string]string{},
	}
	s.cfgPath = filepath.Join(dir, "tramway.json")
	s.load()
	return s
}

func (s *Store) load() {
	if b, err := os.ReadFile(s.cfgPath); err == nil {
		cfg := defaultConfig()
		if json.Unmarshal(b, &cfg) == nil {
			s.cfg = cfg
		}
	}
	if s.cfg.Sites == nil {
		s.cfg.Sites = []Site{}
	}
	if s.cfg.Hosts == nil {
		s.cfg.Hosts = []Host{}
	}
	if b, err := os.ReadFile(filepath.Join(s.dataDir, "history.json")); err == nil {
		_ = json.Unmarshal(b, &s.history)
	}
	if s.history == nil {
		s.history = map[string][]string{}
	}
	if b, err := os.ReadFile(filepath.Join(s.dataDir, "known_hosts.json")); err == nil {
		_ = json.Unmarshal(b, &s.knownKeys)
	}
	if s.knownKeys == nil {
		s.knownKeys = map[string]string{}
	}
}

func writeJSON(path string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func (s *Store) saveConfigLocked() { _ = writeJSON(s.cfgPath, s.cfg) }

func (s *Store) Snapshot() Config {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c := s.cfg
	c.Sites = cloneSlice(s.cfg.Sites)
	c.Hosts = cloneSlice(s.cfg.Hosts)
	return c
}

func (s *Store) SaveSettings(set Settings) Config {
	s.mu.Lock()
	s.cfg.Settings = set
	s.saveConfigLocked()
	s.mu.Unlock()
	return s.Snapshot()
}

func (s *Store) UpsertSite(site Site) Config {
	s.mu.Lock()
	if site.ID == "" {
		site.ID = newID()
		// after the last one, even if deletions left gaps in the numbering
		site.Order = 0
		for _, x := range s.cfg.Sites {
			if x.Order >= site.Order {
				site.Order = x.Order + 1
			}
		}
		s.cfg.Sites = append(s.cfg.Sites, site)
	} else {
		found := false
		for i := range s.cfg.Sites {
			if s.cfg.Sites[i].ID == site.ID {
				s.cfg.Sites[i] = site
				found = true
				break
			}
		}
		if !found {
			s.cfg.Sites = append(s.cfg.Sites, site)
		}
	}
	s.saveConfigLocked()
	s.mu.Unlock()
	return s.Snapshot()
}

// ReorderSites puts the sites in the order given, as arranged in the sidebar.
// Sites missing from ids keep their relative order, after the listed ones.
func (s *Store) ReorderSites(ids []string) Config {
	s.mu.Lock()
	rank := make(map[string]int, len(ids))
	for i, id := range ids {
		if _, dup := rank[id]; !dup {
			rank[id] = i
		}
	}
	sites := cloneSlice(s.cfg.Sites)
	sort.SliceStable(sites, func(i, j int) bool {
		ri, iok := rank[sites[i].ID]
		rj, jok := rank[sites[j].ID]
		switch {
		case iok && jok:
			return ri < rj
		case iok != jok:
			return iok
		default:
			return sites[i].Order < sites[j].Order
		}
	})
	for i := range sites {
		sites[i].Order = i
	}
	s.cfg.Sites = sites
	s.saveConfigLocked()
	s.mu.Unlock()
	return s.Snapshot()
}

func (s *Store) DeleteSite(id string) Config {
	s.mu.Lock()
	sites := s.cfg.Sites[:0]
	for _, x := range s.cfg.Sites {
		if x.ID != id {
			sites = append(sites, x)
		}
	}
	s.cfg.Sites = cloneSlice(sites)
	for i := range s.cfg.Hosts {
		if s.cfg.Hosts[i].SiteID == id {
			s.cfg.Hosts[i].SiteID = ""
		}
	}
	s.saveConfigLocked()
	s.mu.Unlock()
	return s.Snapshot()
}

func (s *Store) UpsertHost(h Host) Config {
	s.mu.Lock()
	if h.Port == 0 {
		h.Port = 22
	}
	if h.Auth == "" {
		h.Auth = "password"
	}
	if h.ID == "" {
		h.ID = newID()
		h.Order = len(s.cfg.Hosts)
		s.cfg.Hosts = append(s.cfg.Hosts, h)
	} else {
		found := false
		for i := range s.cfg.Hosts {
			if s.cfg.Hosts[i].ID == h.ID {
				h.LastUsed = s.cfg.Hosts[i].LastUsed
				s.cfg.Hosts[i] = h
				found = true
				break
			}
		}
		if !found {
			s.cfg.Hosts = append(s.cfg.Hosts, h)
		}
	}
	s.saveConfigLocked()
	s.mu.Unlock()
	return s.Snapshot()
}

func (s *Store) DeleteHost(id string) Config {
	s.mu.Lock()
	hosts := s.cfg.Hosts[:0]
	for _, x := range s.cfg.Hosts {
		if x.ID != id {
			hosts = append(hosts, x)
		}
	}
	s.cfg.Hosts = cloneSlice(hosts)
	delete(s.history, id)
	s.saveConfigLocked()
	_ = writeJSON(filepath.Join(s.dataDir, "history.json"), s.history)
	s.mu.Unlock()
	return s.Snapshot()
}

func (s *Store) GetHost(id string) (Host, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, h := range s.cfg.Hosts {
		if h.ID == id {
			return h, true
		}
	}
	return Host{}, false
}

func (s *Store) TouchHost(id string) {
	s.mu.Lock()
	for i := range s.cfg.Hosts {
		if s.cfg.Hosts[i].ID == id {
			s.cfg.Hosts[i].LastUsed = time.Now().Unix()
		}
	}
	s.saveConfigLocked()
	s.mu.Unlock()
}

// ---------- history ----------

func (s *Store) History(hostID string) []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.history[hostID])
}

func (s *Store) AddHistory(hostID, cmd string) {
	if cmd == "" || hostID == "" {
		return
	}
	s.mu.Lock()
	list := s.history[hostID]
	if n := len(list); n > 0 && list[n-1] == cmd {
		s.mu.Unlock()
		return
	}
	// de-duplicate: drop an earlier identical entry so the list stays useful
	out := list[:0]
	for _, c := range list {
		if c != cmd {
			out = append(out, c)
		}
	}
	list = append(cloneSlice(out), cmd)
	if len(list) > historyLimit {
		list = list[len(list)-historyLimit:]
	}
	s.history[hostID] = list
	_ = writeJSON(filepath.Join(s.dataDir, "history.json"), s.history)
	s.mu.Unlock()
}

func (s *Store) ClearHistory(hostID string) {
	s.mu.Lock()
	delete(s.history, hostID)
	_ = writeJSON(filepath.Join(s.dataDir, "history.json"), s.history)
	s.mu.Unlock()
}

// ---------- known host keys (trust on first use) ----------

func (s *Store) KnownKey(addr string) (string, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fp, ok := s.knownKeys[addr]
	return fp, ok
}

func (s *Store) RememberKey(addr, fp string) {
	s.mu.Lock()
	s.knownKeys[addr] = fp
	_ = writeJSON(filepath.Join(s.dataDir, "known_hosts.json"), s.knownKeys)
	s.mu.Unlock()
}

func (s *Store) LogDir() string {
	s.mu.RLock()
	d := s.cfg.Settings.LogDir
	s.mu.RUnlock()
	if d == "" {
		d = filepath.Join(s.dataDir, "logs")
	}
	return d
}

func (s *Store) DataDir() string { return s.dataDir }

func (s *Store) ForgetKey(addr string) {
	s.mu.Lock()
	delete(s.knownKeys, addr)
	_ = writeJSON(filepath.Join(s.dataDir, "known_hosts.json"), s.knownKeys)
	s.mu.Unlock()
}
