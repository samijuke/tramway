package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
)

// Export/import covers the address book — sites, equipment and, optionally,
// the local command history. Deliberately excluded: the application settings
// (they belong to the machine, not the address book) and the known host keys
// (trust established on one machine must not be transplanted to another).

const bundleFormat = "tramway.carnet"

// Carnets exported before the rename carry the old marker; they are still
// perfectly valid and must keep importing.
const legacyBundleFormat = "termify.carnet"
const bundleVersion = 1

type ExportBundle struct {
	Format     string              `json:"format"`
	Version    int                 `json:"version"`
	ExportedAt string              `json:"exportedAt"`
	AppVersion string              `json:"appVersion"`
	Sites      []Site              `json:"sites"`
	Hosts      []Host              `json:"hosts"`
	History    map[string][]string `json:"history,omitempty"`
}

type ImportResult struct {
	Config       Config `json:"config"`
	SitesAdded   int    `json:"sitesAdded"`
	SitesMerged  int    `json:"sitesMerged"`
	HostsAdded   int    `json:"hostsAdded"`
	HostsSkipped int    `json:"hostsSkipped"`
	HistoryHosts int    `json:"historyHosts"`
}

func (s *Store) ExportBundle(includeHistory bool) ExportBundle {
	s.mu.RLock()
	defer s.mu.RUnlock()

	b := ExportBundle{
		Format:     bundleFormat,
		Version:    bundleVersion,
		ExportedAt: time.Now().Format(time.RFC3339),
		AppVersion: AppVersion,
		Sites:      cloneSlice(s.cfg.Sites),
		Hosts:      cloneSlice(s.cfg.Hosts),
	}
	if includeHistory {
		b.History = make(map[string][]string, len(s.history))
		for id, list := range s.history {
			b.History[id] = cloneSlice(list)
		}
	}
	return b
}

// ValidateBundle rejects anything that is not a tramway address book, so a
// mistaken file selection fails with a clear message instead of wiping data.
func ValidateBundle(b *ExportBundle) error {
	if b == nil {
		return errors.New("fichier vide")
	}
	if b.Format != bundleFormat && b.Format != legacyBundleFormat {
		return fmt.Errorf("ce fichier n'est pas un carnet tramway (format « %s »)", b.Format)
	}
	if b.Version > bundleVersion {
		return fmt.Errorf("ce carnet vient d'une version plus récente de tramway (format v%d)", b.Version)
	}
	if b.Sites == nil {
		b.Sites = []Site{}
	}
	if b.Hosts == nil {
		b.Hosts = []Host{}
	}
	for i := range b.Hosts {
		if strings.TrimSpace(b.Hosts[i].Address) == "" {
			return fmt.Errorf("l'équipement n°%d n'a pas d'adresse", i+1)
		}
		if b.Hosts[i].Port == 0 {
			b.Hosts[i].Port = 22
		}
		if b.Hosts[i].Auth == "" {
			b.Hosts[i].Auth = "password"
		}
		if b.Hosts[i].Name == "" {
			b.Hosts[i].Name = b.Hosts[i].Address
		}
	}
	return nil
}

func hostKey(h Host) string {
	return fmt.Sprintf("%s|%d|%s", strings.ToLower(strings.TrimSpace(h.Address)), h.Port, strings.ToLower(strings.TrimSpace(h.Username)))
}

// ImportBundle merges an address book in, or replaces the current one.
// Merging never overwrites an existing entry: a site is matched by id then by
// name, an equipment by id then by address/port/user, and anything already
// present is left untouched.
func (s *Store) ImportBundle(b ExportBundle, replace, withHistory bool) ImportResult {
	s.mu.Lock()
	defer s.mu.Unlock()

	if replace {
		s.cfg.Sites = []Site{}
		s.cfg.Hosts = []Host{}
		if withHistory {
			s.history = map[string][]string{}
		}
	}

	res := ImportResult{}

	siteByID := map[string]bool{}
	siteByName := map[string]string{}
	for _, x := range s.cfg.Sites {
		siteByID[x.ID] = true
		siteByName[strings.ToLower(strings.TrimSpace(x.Name))] = x.ID
	}
	hostByID := map[string]bool{}
	hostByKey := map[string]string{}
	for _, x := range s.cfg.Hosts {
		hostByID[x.ID] = true
		hostByKey[hostKey(x)] = x.ID
	}

	// incoming site id -> id used in the store
	siteIDs := map[string]string{}
	for _, in := range b.Sites {
		name := strings.ToLower(strings.TrimSpace(in.Name))
		if in.ID != "" && siteByID[in.ID] {
			siteIDs[in.ID] = in.ID
			res.SitesMerged++
			continue
		}
		if existing, ok := siteByName[name]; ok && name != "" {
			siteIDs[in.ID] = existing
			res.SitesMerged++
			continue
		}
		out := in
		if out.ID == "" || siteByID[out.ID] {
			out.ID = newID()
		}
		out.Order = len(s.cfg.Sites)
		s.cfg.Sites = append(s.cfg.Sites, out)
		siteByID[out.ID] = true
		if name != "" {
			siteByName[name] = out.ID
		}
		siteIDs[in.ID] = out.ID
		res.SitesAdded++
	}

	// incoming host id -> id used in the store, so history follows
	hostIDs := map[string]string{}
	for _, in := range b.Hosts {
		out := in
		if mapped, ok := siteIDs[out.SiteID]; ok {
			out.SiteID = mapped
		} else if !siteByID[out.SiteID] {
			out.SiteID = ""
		}

		key := hostKey(out)
		if in.ID != "" && hostByID[in.ID] {
			hostIDs[in.ID] = in.ID
			res.HostsSkipped++
			continue
		}
		if existing, ok := hostByKey[key]; ok {
			hostIDs[in.ID] = existing
			res.HostsSkipped++
			continue
		}
		if out.ID == "" || hostByID[out.ID] {
			out.ID = newID()
		}
		out.Order = len(s.cfg.Hosts)
		out.LastUsed = 0
		s.cfg.Hosts = append(s.cfg.Hosts, out)
		hostByID[out.ID] = true
		hostByKey[key] = out.ID
		hostIDs[in.ID] = out.ID
		res.HostsAdded++
	}

	if withHistory && b.History != nil {
		for srcID, list := range b.History {
			dstID, ok := hostIDs[srcID]
			if !ok || len(list) == 0 {
				continue
			}
			merged := s.history[dstID]
			for _, cmd := range list {
				cmd = strings.TrimSpace(cmd)
				if cmd == "" {
					continue
				}
				out := merged[:0]
				for _, c := range merged {
					if c != cmd {
						out = append(out, c)
					}
				}
				merged = append(cloneSlice(out), cmd)
			}
			if len(merged) > historyLimit {
				merged = merged[len(merged)-historyLimit:]
			}
			s.history[dstID] = merged
			res.HistoryHosts++
		}
		_ = writeJSON(s.dataDir+"/history.json", s.history)
	}

	s.saveConfigLocked()

	res.Config = Config{
		Settings: s.cfg.Settings,
		Sites:    cloneSlice(s.cfg.Sites),
		Hosts:    cloneSlice(s.cfg.Hosts),
	}
	return res
}

func readBundle(path string) (ExportBundle, error) {
	var b ExportBundle
	raw, err := os.ReadFile(path)
	if err != nil {
		return b, fmt.Errorf("lecture du fichier : %w", err)
	}
	if err := json.Unmarshal(raw, &b); err != nil {
		return b, errors.New("ce fichier n'est pas un JSON valide")
	}
	if err := ValidateBundle(&b); err != nil {
		return b, err
	}
	return b, nil
}
