package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"sync"
	"time"
)

// ShellProfile is a local shell that can be opened in a tab: PowerShell, cmd,
// a WSL distribution… The list is detected on the machine, never stored.
type ShellProfile struct {
	ID      string `json:"id"`      // stable: "pwsh", "cmd", "wsl:Ubuntu"…
	Name    string `json:"name"`    // shown in the palette and on the tab
	Command string `json:"command"` // command line handed to the pseudo-console
	Kind    string `json:"kind"`    // "powershell" | "cmd" | "wsl" | "bash" | "shell"
}

// localPTY is the platform pseudo-terminal running one shell process.
type localPTY interface {
	io.ReadWriter
	Resize(cols, rows int) error
	// Wait blocks until the shell exits and returns its exit code.
	Wait() (int, error)
	Close()
}

var (
	shellsMu    sync.Mutex
	shellsCache []ShellProfile
	shellsAt    time.Time
)

const shellsTTL = time.Minute

// ListShells returns the local shells available on this machine. Detection
// (WSL in particular) costs a process launch, so the result is kept a minute.
func (a *App) ListShells() []ShellProfile {
	shellsMu.Lock()
	defer shellsMu.Unlock()
	if shellsCache == nil || time.Since(shellsAt) > shellsTTL {
		shellsCache = cloneSlice(detectShells())
		shellsAt = time.Now()
	}
	return cloneSlice(shellsCache)
}

func (a *App) findShell(id string) (ShellProfile, error) {
	for _, p := range a.ListShells() {
		if p.ID == id {
			return p, nil
		}
	}
	return ShellProfile{}, fmt.Errorf("shell local introuvable : %s", id)
}

// OpenLocal starts a local shell in a pseudo-console and returns its session
// id. The tab then behaves like an SSH one: same events, logging, resizing.
func (a *App) OpenLocal(profileID string, cols, rows int) (string, error) {
	prof, err := a.findShell(profileID)
	if err != nil {
		return "", err
	}
	if cols <= 0 {
		cols = 120
	}
	if rows <= 0 {
		rows = 30
	}
	dir, _ := os.UserHomeDir()

	id := newID()
	a.emit("term:status", TermStatus{ID: id, Status: "connecting"})

	pty, err := startPTY(prof.Command, dir, cols, rows)
	if err != nil {
		return "", fmt.Errorf("démarrage de %s : %w", prof.Name, err)
	}

	s := &Session{
		ID:      id,
		stdin:   pty,
		resize:  pty.Resize,
		closer:  pty.Close,
		done:    make(chan struct{}),
		drained: make(chan struct{}),
		emit:    a.emit,
	}
	go s.readLoop(pty)
	go func() {
		code, err := pty.Wait()
		switch {
		case err != nil:
			s.noteReason("le shell s'est arrêté")
		case code == 0:
			s.noteReason("shell terminé")
		default:
			s.noteReason(fmt.Sprintf("shell terminé (code %d)", code))
		}
		s.endAfterDrain()
	}()

	a.mu.Lock()
	a.sessions[id] = s
	a.mu.Unlock()

	set := a.store.Snapshot().Settings
	if set.AutoLog {
		if _, err := s.StartLog(a.store.LogDir(), prof.Name, set.LogMode); err != nil {
			a.emit("term:status", TermStatus{ID: id, Status: "error", Message: "journalisation impossible : " + err.Error()})
		}
	}

	a.emit("term:status", TermStatus{ID: id, Status: "connected"})
	return id, nil
}

var errNoShell = errors.New("aucun shell local disponible")
