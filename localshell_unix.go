//go:build !windows

package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"

	"github.com/creack/pty"
)

// detectShells offers the login shell first, then the usual suspects.
func detectShells() []ShellProfile {
	var out []ShellProfile
	seen := map[string]bool{}
	add := func(path string) {
		if path == "" || seen[path] {
			return
		}
		if _, err := os.Stat(path); err != nil {
			return
		}
		seen[path] = true
		base := filepath.Base(path)
		kind := "shell"
		if base == "bash" {
			kind = "bash"
		}
		out = append(out, ShellProfile{ID: base, Name: base, Command: path, Kind: kind})
	}
	add(os.Getenv("SHELL"))
	for _, p := range []string{"/bin/bash", "/bin/zsh", "/bin/sh"} {
		add(p)
	}
	return out
}

type unixPTY struct {
	f    *os.File
	cmd  *exec.Cmd
	once sync.Once
}

func startPTY(command, dir string, cols, rows int) (localPTY, error) {
	args := strings.Fields(command)
	if len(args) == 0 {
		return nil, errNoShell
	}
	cmd := exec.Command(args[0], args[1:]...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "TERM=xterm-256color")
	f, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
	if err != nil {
		return nil, err
	}
	return &unixPTY{f: f, cmd: cmd}, nil
}

func (p *unixPTY) Read(b []byte) (int, error)  { return p.f.Read(b) }
func (p *unixPTY) Write(b []byte) (int, error) { return p.f.Write(b) }

func (p *unixPTY) Resize(cols, rows int) error {
	return pty.Setsize(p.f, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
}

func (p *unixPTY) Wait() (int, error) {
	err := p.cmd.Wait()
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		return exitErr.ExitCode(), nil
	}
	if err != nil {
		return -1, err
	}
	return 0, nil
}

func (p *unixPTY) Close() {
	p.once.Do(func() {
		if p.cmd.Process != nil {
			_ = p.cmd.Process.Kill()
		}
		_ = p.f.Close()
	})
}
