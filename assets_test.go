package main

import (
	"io/fs"
	"strings"
	"testing"
)

// A blank window is almost always a missing asset. Wails roots the asset
// server at the directory containing index.html and serves paths relative to
// it, so every "/..." reference in index.html must exist in the embed.
func TestEmbeddedAssetsResolve(t *testing.T) {
	sub, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		t.Fatalf("frontend/dist absent de l'embed : %v", err)
	}

	raw, err := fs.ReadFile(sub, "index.html")
	if err != nil {
		t.Fatalf("index.html absent de l'embed : %v", err)
	}
	html := string(raw)

	if !strings.Contains(html, `id="root"`) {
		t.Errorf("index.html ne contient pas le point de montage React")
	}

	refs := refsIn(html)
	if len(refs) < 2 {
		t.Fatalf("index.html devrait référencer au moins le JS et le CSS, trouvé %v", refs)
	}
	for _, ref := range refs {
		if _, err := fs.ReadFile(sub, strings.TrimPrefix(ref, "/")); err != nil {
			t.Errorf("l'asset référencé %s est absent de l'embed : %v", ref, err)
		}
	}

	// Vite tags its script and stylesheet with crossorigin, which makes
	// WebView2 apply a CORS check on the wails:// scheme and silently drop
	// them — the window then shows nothing at all.
	if strings.Contains(html, "crossorigin") {
		t.Errorf("index.html contient encore l'attribut crossorigin :\n%s", html)
	}

	// The boot guard must survive the build: without it a JS failure is an
	// unexplained grey window.
	if !strings.Contains(html, "termify-boot-error") {
		t.Errorf("le garde-fou de démarrage a disparu de index.html")
	}
}

func refsIn(html string) []string {
	var out []string
	for _, marker := range []string{`src="`, `href="`} {
		rest := html
		for {
			i := strings.Index(rest, marker)
			if i < 0 {
				break
			}
			rest = rest[i+len(marker):]
			j := strings.Index(rest, `"`)
			if j < 0 {
				break
			}
			if v := rest[:j]; strings.HasPrefix(v, "/") {
				out = append(out, v)
			}
			rest = rest[j:]
		}
	}
	return out
}
