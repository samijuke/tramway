package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func testStore(t *testing.T) *Store {
	t.Helper()
	dir := t.TempDir()
	return &Store{
		dataDir: dir, cfgPath: filepath.Join(dir, "termify.json"),
		cfg: defaultConfig(), history: map[string][]string{}, knownKeys: map[string]string{},
	}
}

func seed(t *testing.T, s *Store) (siteID string, hostID string) {
	t.Helper()
	c := s.UpsertSite(Site{Name: "Hôtel de Ville", Color: "#7C9CFF"})
	siteID = c.Sites[0].ID
	c = s.UpsertHost(Host{Name: "SW-CORE-01", Address: "10.10.0.2", Port: 22, Username: "admin", SiteID: siteID})
	hostID = c.Hosts[0].ID
	return
}

func TestExportExcludesSettingsAndHostKeys(t *testing.T) {
	s := testStore(t)
	seed(t, s)
	s.RememberKey("10.10.0.2:22", "SHA256:secret")
	s.SaveSettings(Settings{Theme: "light", FontSize: 19, LogDir: `C:\prive`})

	raw, err := json.Marshal(s.ExportBundle(false))
	if err != nil {
		t.Fatal(err)
	}
	out := string(raw)
	for _, forbidden := range []string{"SHA256:secret", `C:\\prive`, "fontSize", "settings", "keepalive"} {
		if contains(out, forbidden) {
			t.Errorf("l'export ne doit pas contenir %q :\n%s", forbidden, out)
		}
	}
	if !contains(out, "SW-CORE-01") || !contains(out, "Hôtel de Ville") {
		t.Errorf("l'export devrait contenir le carnet : %s", out)
	}
}

func contains(h, n string) bool {
	return len(n) > 0 && len(h) >= len(n) && (func() bool {
		for i := 0; i+len(n) <= len(h); i++ {
			if h[i:i+len(n)] == n {
				return true
			}
		}
		return false
	})()
}

func TestExportImportRoundTrip(t *testing.T) {
	src := testStore(t)
	siteID, hostID := seed(t, src)
	src.AddHistory(hostID, "show interfaces status")
	src.AddHistory(hostID, "show vlan brief")

	bundle := src.ExportBundle(true)

	dst := testStore(t)
	res := dst.ImportBundle(bundle, false, true)
	if res.SitesAdded != 1 || res.HostsAdded != 1 {
		t.Fatalf("import = %+v, attendu 1 site et 1 équipement ajoutés", res)
	}
	got := dst.Snapshot()
	if len(got.Sites) != 1 || len(got.Hosts) != 1 {
		t.Fatalf("carnet importé = %+v", got)
	}
	if got.Hosts[0].SiteID != got.Sites[0].ID {
		t.Error("l'équipement importé doit rester rattaché à son site")
	}
	if got.Hosts[0].Address != "10.10.0.2" || got.Hosts[0].Name != "SW-CORE-01" {
		t.Errorf("équipement mal importé : %+v", got.Hosts[0])
	}
	h := dst.History(got.Hosts[0].ID)
	if len(h) != 2 || h[1] != "show vlan brief" {
		t.Errorf("historique importé = %v", h)
	}
	// settings must be untouched by an import
	if dst.Snapshot().Settings != defaultConfig().Settings {
		t.Error("l'import ne doit pas modifier les réglages")
	}
	_ = siteID
}

func TestImportMergeDoesNotDuplicate(t *testing.T) {
	s := testStore(t)
	seed(t, s)
	bundle := s.ExportBundle(false)

	res := s.ImportBundle(bundle, false, false)
	if res.HostsAdded != 0 || res.HostsSkipped != 1 {
		t.Errorf("réimporter le même carnet ne doit rien dupliquer : %+v", res)
	}
	if got := s.Snapshot(); len(got.Hosts) != 1 || len(got.Sites) != 1 {
		t.Errorf("carnet = %d sites / %d équipements, attendu 1 / 1", len(got.Sites), len(got.Hosts))
	}
}

// Two machines generate ids independently: the same equipment under a
// different id must still be recognised, and a different equipment sharing an
// id must not overwrite anything.
func TestImportMatchesOnAddressAndRemapsIDs(t *testing.T) {
	s := testStore(t)
	seed(t, s)

	bundle := ExportBundle{
		Format: bundleFormat, Version: 1,
		Sites: []Site{{ID: "autre-id", Name: "hôtel de ville", Color: "#000"}},
		Hosts: []Host{
			{ID: "x1", Name: "Copie", Address: "10.10.0.2", Port: 22, Username: "admin", SiteID: "autre-id"},
			{ID: "x2", Name: "SW-ACC-1E", Address: "10.10.0.11", Port: 22, Username: "admin", SiteID: "autre-id"},
		},
	}
	res := s.ImportBundle(bundle, false, false)
	if res.SitesMerged != 1 || res.SitesAdded != 0 {
		t.Errorf("le site homonyme devait être fusionné : %+v", res)
	}
	if res.HostsSkipped != 1 || res.HostsAdded != 1 {
		t.Errorf("un doublon d'adresse et un nouvel équipement attendus : %+v", res)
	}
	got := s.Snapshot()
	if len(got.Hosts) != 2 {
		t.Fatalf("carnet = %+v", got.Hosts)
	}
	for _, h := range got.Hosts {
		if h.SiteID != got.Sites[0].ID {
			t.Errorf("l'équipement %s pointe sur un site inexistant (%s)", h.Name, h.SiteID)
		}
	}
	if got.Hosts[0].Name != "SW-CORE-01" {
		t.Error("l'équipement existant ne doit pas être écrasé par le doublon importé")
	}
}

func TestImportReplaceWipesAddressBookOnly(t *testing.T) {
	s := testStore(t)
	seed(t, s)
	s.SaveSettings(Settings{Theme: "light", FontSize: 19})
	s.RememberKey("10.10.0.2:22", "SHA256:gardée")

	bundle := ExportBundle{
		Format: bundleFormat, Version: 1,
		Sites: []Site{{ID: "s9", Name: "STEP Asse", Color: "#F5A15B"}},
		Hosts: []Host{{ID: "h9", Name: "SW-STEP-01", Address: "10.30.1.2", Port: 22, Username: "admin", SiteID: "s9"}},
	}
	s.ImportBundle(bundle, true, false)

	got := s.Snapshot()
	if len(got.Sites) != 1 || got.Sites[0].Name != "STEP Asse" {
		t.Errorf("sites après remplacement = %+v", got.Sites)
	}
	if len(got.Hosts) != 1 || got.Hosts[0].Name != "SW-STEP-01" {
		t.Errorf("équipements après remplacement = %+v", got.Hosts)
	}
	if got.Settings.FontSize != 19 || got.Settings.Theme != "light" {
		t.Error("un remplacement ne doit pas toucher aux réglages")
	}
	if fp, ok := s.KnownKey("10.10.0.2:22"); !ok || fp != "SHA256:gardée" {
		t.Error("un remplacement ne doit pas toucher aux clés d'hôte connues")
	}
}

func TestImportRejectsForeignFiles(t *testing.T) {
	dir := t.TempDir()
	cases := map[string]string{
		"pas-du-json.json": "ceci n'est pas du json",
		"autre-appli.json": `{"format":"putty.sessions","version":1}`,
		"trop-recent.json": `{"format":"termify.carnet","version":99}`,
	}
	for name, content := range cases {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := readBundle(p); err == nil {
			t.Errorf("%s aurait dû être refusé", name)
		}
	}

	// a valid bundle must pass
	ok := filepath.Join(dir, "bon.json")
	b, _ := json.Marshal(ExportBundle{Format: bundleFormat, Version: 1, Hosts: []Host{{Address: "10.0.0.1", Username: "admin"}}})
	if err := os.WriteFile(ok, b, 0o600); err != nil {
		t.Fatal(err)
	}
	got, err := readBundle(ok)
	if err != nil {
		t.Fatalf("un carnet valide a été refusé : %v", err)
	}
	if got.Hosts[0].Port != 22 || got.Hosts[0].Auth != "password" || got.Hosts[0].Name != "10.0.0.1" {
		t.Errorf("les valeurs par défaut n'ont pas été appliquées : %+v", got.Hosts[0])
	}
}

func TestImportedHostsDoNotCarryLastUsed(t *testing.T) {
	s := testStore(t)
	bundle := ExportBundle{
		Format: bundleFormat, Version: 1,
		Hosts: []Host{{ID: "h1", Name: "SW", Address: "10.0.0.5", Port: 22, Username: "admin", LastUsed: 1700000000}},
	}
	s.ImportBundle(bundle, false, false)
	if got := s.Snapshot().Hosts[0].LastUsed; got != 0 {
		t.Errorf("lastUsed importé = %d, attendu 0 (l'usage est propre à la machine)", got)
	}
}
