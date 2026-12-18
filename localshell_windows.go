//go:build windows

package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"

	"github.com/UserExistsError/conpty"
	"golang.org/x/sys/windows"
)

const createNoWindow = 0x08000000

// detectShells lists what Windows Terminal would typically offer: PowerShell 7
// if installed, Windows PowerShell, cmd, Git Bash and each WSL distribution.
func detectShells() []ShellProfile {
	var out []ShellProfile

	pwsh, err := exec.LookPath("pwsh.exe")
	if err != nil {
		for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramW6432")} {
			if base == "" {
				continue
			}
			p := filepath.Join(base, "PowerShell", "7", "pwsh.exe")
			if _, err := os.Stat(p); err == nil {
				pwsh = p
				break
			}
		}
	}
	if pwsh != "" {
		out = append(out, ShellProfile{ID: "pwsh", Name: "PowerShell 7", Command: quote(pwsh) + " -NoLogo", Kind: "powershell"})
	}

	sys := filepath.Join(os.Getenv("SystemRoot"), "System32")
	if p := filepath.Join(sys, "WindowsPowerShell", "v1.0", "powershell.exe"); fileExists(p) {
		out = append(out, ShellProfile{ID: "powershell", Name: "Windows PowerShell", Command: quote(p) + " -NoLogo", Kind: "powershell"})
	}
	if p := filepath.Join(sys, "cmd.exe"); fileExists(p) {
		out = append(out, ShellProfile{ID: "cmd", Name: "Invite de commandes", Command: quote(p), Kind: "cmd"})
	}
	for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramW6432")} {
		if base == "" {
			continue
		}
		if p := filepath.Join(base, "Git", "bin", "bash.exe"); fileExists(p) {
			out = append(out, ShellProfile{ID: "gitbash", Name: "Git Bash", Command: quote(p) + " --login -i", Kind: "bash"})
			break
		}
	}

	if wsl := filepath.Join(sys, "wsl.exe"); fileExists(wsl) {
		for _, d := range wslDistros(wsl) {
			out = append(out, ShellProfile{
				ID: "wsl:" + d, Name: d + " (WSL)",
				Command: quote(wsl) + " -d " + quote(d) + " --cd ~", Kind: "wsl",
			})
		}
	}
	return out
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

func quote(s string) string {
	if strings.ContainsAny(s, " \t") {
		return `"` + s + `"`
	}
	return s
}

// wslDistros asks wsl.exe for the installed distributions. Its output is
// UTF-16LE whatever the console code page; Docker's internal distributions
// are left out, they are not meant to be used interactively.
func wslDistros(wsl string) []string {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, wsl, "-l", "-q")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
	raw, err := cmd.Output()
	if err != nil {
		return nil
	}
	var names []string
	for _, line := range strings.Split(decodeUTF16LE(raw), "\n") {
		name := strings.TrimSpace(strings.Trim(line, "\x00\r"))
		if name == "" || strings.HasPrefix(strings.ToLower(name), "docker-desktop") {
			continue
		}
		names = append(names, name)
	}
	return names
}

func decodeUTF16LE(b []byte) string {
	if len(b) >= 2 && b[0] == 0xff && b[1] == 0xfe {
		b = b[2:]
	}
	u := make([]uint16, 0, len(b)/2)
	for i := 0; i+1 < len(b); i += 2 {
		u = append(u, uint16(b[i])|uint16(b[i+1])<<8)
	}
	return string(utf16.Decode(u))
}

type winPTY struct {
	c    *conpty.ConPty
	proc windows.Handle // our own handle: conpty's is closed by Close
	once sync.Once
}

// startPTY runs the command in a Windows pseudo-console (ConPTY, Windows 10
// 1809 and later), the same mechanism Windows Terminal uses.
func startPTY(command, dir string, cols, rows int) (localPTY, error) {
	opts := []conpty.ConPtyOption{conpty.ConPtyDimensions(cols, rows)}
	if dir != "" {
		opts = append(opts, conpty.ConPtyWorkDir(dir))
	}
	c, err := conpty.Start(command, opts...)
	if err != nil {
		return nil, err
	}
	proc, err := windows.OpenProcess(windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(c.Pid()))
	if err != nil {
		_ = c.Close()
		return nil, err
	}
	return &winPTY{c: c, proc: proc}, nil
}

func (p *winPTY) Read(b []byte) (int, error)  { return p.c.Read(b) }
func (p *winPTY) Write(b []byte) (int, error) { return p.c.Write(b) }
func (p *winPTY) Resize(cols, rows int) error { return p.c.Resize(cols, rows) }

func (p *winPTY) Wait() (int, error) {
	defer windows.CloseHandle(p.proc)
	if _, err := windows.WaitForSingleObject(p.proc, windows.INFINITE); err != nil {
		return -1, err
	}
	var code uint32
	if err := windows.GetExitCodeProcess(p.proc, &code); err != nil {
		return -1, err
	}
	return int(code), nil
}

// Close tears the pseudo-console down; its shell receives the console close
// event and exits, as when a Windows Terminal tab is closed.
func (p *winPTY) Close() {
	p.once.Do(func() { _ = p.c.Close() })
}
