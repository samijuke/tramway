package main

import (
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/ssh"
)

// ---------- events pushed to the UI ----------

type TermData struct {
	ID   string `json:"id"`
	Data []byte `json:"data"` // marshalled as base64 by encoding/json
}

type TermStatus struct {
	ID      string `json:"id"`
	Status  string `json:"status"` // "connecting" | "connected" | "closed" | "error"
	Message string `json:"message"`
}

type emitFn func(event string, data any)

// ---------- session ----------

type Session struct {
	ID     string
	HostID string

	// The transport behind the tab: an SSH channel or a local pseudo-console.
	// Both reduce to the same three operations.
	stdin  io.Writer
	resize func(cols, rows int) error
	closer func()

	// reason the transport went away, set by whoever notices first
	// (keepalive, remote end, local process exit); reported to the UI.
	reasonMu sync.Mutex
	reason   string

	logMu    sync.Mutex
	logFile  *os.File
	logPath  string
	logRaw   bool
	ansiTail []byte

	closeOnce sync.Once
	done      chan struct{}
	drained   chan struct{} // closed once the output stream has ended
	emit      emitFn

	// Output can start arriving before the UI has mounted its terminal and
	// subscribed to events, so it is held back until Attach is called.
	attachMu sync.Mutex
	attached bool
	pending  []byte
}

const pendingCap = 1 << 20 // 1 MiB of pre-attach output is plenty

// push sends device output to the UI, buffering it until the tab attaches.
func (s *Session) push(b []byte) {
	s.attachMu.Lock()
	if !s.attached {
		if len(s.pending) < pendingCap {
			s.pending = append(s.pending, b...)
		}
		s.attachMu.Unlock()
		return
	}
	s.attachMu.Unlock()
	s.emit("term:data", TermData{ID: s.ID, Data: b})
}

// Attach marks the UI as ready and flushes everything received so far.
func (s *Session) Attach() {
	s.attachMu.Lock()
	if s.attached {
		s.attachMu.Unlock()
		return
	}
	s.attached = true
	buf := s.pending
	s.pending = nil
	s.attachMu.Unlock()
	if len(buf) > 0 {
		s.emit("term:data", TermData{ID: s.ID, Data: buf})
	}
}

var ansiRe = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-Z\\-_]|[\x00\x07\x08\x0b\x0c\x0e\x0f]`)

// stripANSI removes escape sequences so a log file is readable in Notepad.
func stripANSI(b []byte) []byte {
	out := ansiRe.ReplaceAll(b, nil)
	return []byte(strings.ReplaceAll(string(out), "\r\n", "\n"))
}

func (s *Session) writeLog(b []byte) {
	s.logMu.Lock()
	defer s.logMu.Unlock()
	if s.logFile == nil {
		return
	}
	if s.logRaw {
		_, _ = s.logFile.Write(b)
		return
	}
	// Escape sequences can straddle two reads; keep a small tail back.
	buf := append(s.ansiTail, b...)
	s.ansiTail = nil
	if i := lastIncompleteEscape(buf); i >= 0 {
		s.ansiTail = append([]byte(nil), buf[i:]...)
		buf = buf[:i]
	}
	_, _ = s.logFile.Write(stripANSI(buf))
}

// lastIncompleteEscape returns the index of a trailing ESC sequence that has
// not terminated yet, or -1.
func lastIncompleteEscape(b []byte) int {
	for i := len(b) - 1; i >= 0 && i > len(b)-24; i-- {
		if b[i] == 0x1b {
			rest := b[i:]
			if ansiRe.FindIndex(rest) == nil {
				return i
			}
			return -1
		}
	}
	return -1
}

func (s *Session) Write(p []byte) error {
	if s.stdin == nil {
		return errors.New("session closed")
	}
	_, err := s.stdin.Write(p)
	return err
}

func (s *Session) Resize(cols, rows int) error {
	if s.resize == nil {
		return errors.New("session closed")
	}
	return s.resize(cols, rows)
}

// noteReason records why the transport is going away, unless a reason was
// already recorded: the first observer is the one that knows best.
func (s *Session) noteReason(r string) {
	s.reasonMu.Lock()
	if s.reason == "" {
		s.reason = r
	}
	s.reasonMu.Unlock()
}

// endAfterDrain closes the session once the remaining output has reached the
// UI, so the last lines (a "% Idle timeout" banner, say) land before the
// disconnection notice.
func (s *Session) endAfterDrain() {
	select {
	case <-s.drained:
	case <-time.After(800 * time.Millisecond):
	}
	s.Close("")
}

func (s *Session) Close(reason string) {
	s.closeOnce.Do(func() {
		if reason == "" {
			s.reasonMu.Lock()
			reason = s.reason
			s.reasonMu.Unlock()
		}
		close(s.done)
		if s.closer != nil {
			s.closer()
		}
		s.logMu.Lock()
		if s.logFile != nil {
			if !s.logRaw && len(s.ansiTail) > 0 {
				_, _ = s.logFile.Write(stripANSI(s.ansiTail))
			}
			_, _ = s.logFile.WriteString(fmt.Sprintf("\n--- session closed %s ---\n", time.Now().Format(time.RFC3339)))
			_ = s.logFile.Close()
			s.logFile = nil
		}
		s.logMu.Unlock()
		s.emit("term:status", TermStatus{ID: s.ID, Status: "closed", Message: reason})
	})
}

// readLoop pumps device output to the UI. Output is coalesced on a short
// window so a "show running-config" does not turn into 5000 IPC round trips.
func (s *Session) readLoop(r io.Reader) {
	buf := make([]byte, 32*1024)
	pending := make([]byte, 0, 64*1024)
	flush := time.NewTicker(8 * time.Millisecond)
	defer flush.Stop()

	chunks := make(chan []byte, 64)
	go func() {
		defer close(chunks)
		for {
			n, err := r.Read(buf)
			if n > 0 {
				c := make([]byte, n)
				copy(c, buf[:n])
				chunks <- c
			}
			if err != nil {
				return
			}
		}
	}()

	send := func() {
		if len(pending) == 0 {
			return
		}
		out := make([]byte, len(pending))
		copy(out, pending)
		pending = pending[:0]
		s.push(out)
	}

	for {
		select {
		case c, ok := <-chunks:
			if !ok {
				// The stream ended. Closing is left to whoever watches the
				// transport, which knows why it ended.
				send()
				close(s.drained)
				return
			}
			s.writeLog(c)
			pending = append(pending, c...)
			if len(pending) >= 48*1024 {
				send()
			}
		case <-flush.C:
			send()
		case <-s.done:
			return
		}
	}
}

// ---------- dialling ----------

type hostKeyMismatch struct {
	addr     string
	expected string
	got      string
}

func (e *hostKeyMismatch) Error() string {
	return fmt.Sprintf("la clé d'hôte de %s a changé.\nAttendue : %s\nReçue    : %s\n\nSi l'équipement a été réinitialisé ou remplacé, oubliez la clé depuis la fiche de l'équipement, puis reconnectez-vous.", e.addr, e.expected, e.got)
}

func (a *App) hostKeyCallback(addr string) ssh.HostKeyCallback {
	return func(_ string, _ net.Addr, key ssh.PublicKey) error {
		fp := ssh.FingerprintSHA256(key)
		known, ok := a.store.KnownKey(addr)
		if !ok {
			a.store.RememberKey(addr, fp)
			return nil
		}
		if known != fp {
			return &hostKeyMismatch{addr: addr, expected: known, got: fp}
		}
		return nil
	}
}

func authMethods(h Host, secret string) ([]ssh.AuthMethod, error) {
	switch h.Auth {
	case "key":
		if h.KeyPath == "" {
			return nil, errors.New("aucun fichier de clé privée configuré")
		}
		pem, err := os.ReadFile(h.KeyPath)
		if err != nil {
			return nil, fmt.Errorf("lecture de la clé : %w", err)
		}
		var signer ssh.Signer
		if secret != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase(pem, []byte(secret))
		} else {
			signer, err = ssh.ParsePrivateKey(pem)
		}
		if err != nil {
			if _, needsPass := err.(*ssh.PassphraseMissingError); needsPass {
				return nil, errors.New("cette clé privée est protégée par une phrase secrète")
			}
			return nil, fmt.Errorf("clé privée invalide : %w", err)
		}
		return []ssh.AuthMethod{ssh.PublicKeys(signer)}, nil

	case "agent":
		signers, err := agentSigners()
		if err != nil {
			return nil, err
		}
		return []ssh.AuthMethod{ssh.PublicKeysCallback(func() ([]ssh.Signer, error) { return signers, nil })}, nil

	default: // password
		// Many switches answer keyboard-interactive rather than plain
		// password, so both are offered with the same secret.
		ki := ssh.KeyboardInteractive(func(_, _ string, questions []string, _ []bool) ([]string, error) {
			answers := make([]string, len(questions))
			for i := range questions {
				answers[i] = secret
			}
			return answers, nil
		})
		return []ssh.AuthMethod{ssh.Password(secret), ki}, nil
	}
}

func (a *App) dial(h Host, secret string) (*ssh.Client, error) {
	addr := net.JoinHostPort(h.Address, fmt.Sprint(h.Port))

	auths, err := authMethods(h, secret)
	if err != nil {
		return nil, err
	}

	cfg := &ssh.ClientConfig{
		User:            h.Username,
		Auth:            auths,
		HostKeyCallback: a.hostKeyCallback(addr),
		Timeout:         12 * time.Second,
		ClientVersion:   "SSH-2.0-tramway_" + AppVersion,
	}
	if h.Legacy {
		al := legacyAlgorithms()
		cfg.KeyExchanges = al.KeyExchanges
		cfg.Ciphers = al.Ciphers
		cfg.MACs = al.MACs
		cfg.HostKeyAlgorithms = al.HostKeys
	}

	conn, err := net.DialTimeout("tcp", addr, cfg.Timeout)
	if err != nil {
		return nil, fmt.Errorf("connexion TCP impossible vers %s : %w", addr, err)
	}
	c, chans, reqs, err := ssh.NewClientConn(conn, addr, cfg)
	if err != nil {
		_ = conn.Close()
		var mismatch *hostKeyMismatch
		if errors.As(err, &mismatch) {
			return nil, mismatch
		}
		if strings.Contains(err.Error(), "no common algorithm") && !h.Legacy {
			return nil, fmt.Errorf("%w\n\nCet équipement n'utilise que des algorithmes anciens. Activez « Mode legacy » dans sa fiche puis réessayez", err)
		}
		return nil, err
	}
	return ssh.NewClient(c, chans, reqs), nil
}

func (a *App) openShell(sessionID string, h Host, client *ssh.Client, cols, rows int) (*Session, error) {
	sess, err := client.NewSession()
	if err != nil {
		return nil, fmt.Errorf("ouverture de la session : %w", err)
	}

	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.TTY_OP_ISPEED: 115200,
		ssh.TTY_OP_OSPEED: 115200,
	}
	if cols <= 0 {
		cols = 120
	}
	if rows <= 0 {
		rows = 30
	}
	if err := sess.RequestPty("xterm-256color", rows, cols, modes); err != nil {
		_ = sess.Close()
		return nil, fmt.Errorf("allocation du pseudo-terminal : %w", err)
	}

	stdin, err := sess.StdinPipe()
	if err != nil {
		_ = sess.Close()
		return nil, err
	}
	stdout, err := sess.StdoutPipe()
	if err != nil {
		_ = sess.Close()
		return nil, err
	}
	stderr, err := sess.StderrPipe()
	if err != nil {
		_ = sess.Close()
		return nil, err
	}

	s := &Session{
		ID:     sessionID,
		HostID: h.ID,
		stdin:  stdin,
		resize: func(cols, rows int) error { return sess.WindowChange(rows, cols) },
		closer: func() {
			_ = sess.Close()
			_ = client.Close()
		},
		done:    make(chan struct{}),
		drained: make(chan struct{}),
		emit:    a.emit,
	}

	if err := sess.Shell(); err != nil {
		_ = sess.Close()
		return nil, fmt.Errorf("démarrage du shell : %w", err)
	}

	go s.readLoop(stdout)
	go func() {
		b := make([]byte, 4096)
		for {
			n, err := stderr.Read(b)
			if n > 0 {
				c := make([]byte, n)
				copy(c, b[:n])
				s.writeLog(c)
				s.push(c)
			}
			if err != nil {
				return
			}
		}
	}()
	go func() {
		_ = sess.Wait()
		// Wait cannot tell an "exit" or an idle timeout on the device
		// (exec-timeout on IOS, idle-timeout on ProCurve) from a dead link:
		// switches rarely send an exit status. Ask the transport instead.
		if transportAlive(client, 3*time.Second) {
			s.noteReason("fermée par l'équipement")
		} else {
			s.noteReason("connexion perdue")
		}
		s.endAfterDrain()
	}()

	if ka := a.store.Snapshot().Settings.Keepalive; ka > 0 {
		go func() {
			t := time.NewTicker(time.Duration(ka) * time.Second)
			defer t.Stop()
			for {
				select {
				case <-t.C:
					if _, _, err := client.SendRequest("keepalive@openssh.com", true, nil); err != nil {
						s.noteReason("connexion perdue (l'équipement ne répond plus)")
						s.Close("")
						return
					}
				case <-s.done:
					return
				}
			}
		}()
	}

	return s, nil
}

// transportAlive reports whether the SSH connection still answers a global
// request within d.
func transportAlive(c *ssh.Client, d time.Duration) bool {
	res := make(chan bool, 1)
	go func() {
		_, _, err := c.SendRequest("keepalive@openssh.com", true, nil)
		res <- err == nil
	}()
	select {
	case ok := <-res:
		return ok
	case <-time.After(d):
		return false
	}
}

// ---------- logging control ----------

func sanitizeFilename(s string) string {
	repl := strings.NewReplacer("/", "-", "\\", "-", ":", "-", "*", "-", "?", "-", "\"", "-", "<", "-", ">", "-", "|", "-", " ", "_")
	out := repl.Replace(s)
	if out == "" {
		out = "session"
	}
	return out
}

func (s *Session) StartLog(dir, hostName, mode string) (string, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	name := fmt.Sprintf("%s_%s.log", sanitizeFilename(hostName), time.Now().Format("2006-01-02_150405"))
	path := filepath.Join(dir, name)
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return "", err
	}
	s.logMu.Lock()
	if s.logFile != nil {
		_ = s.logFile.Close()
	}
	s.logFile = f
	s.logPath = path
	s.logRaw = mode == "raw"
	s.ansiTail = nil
	s.logMu.Unlock()
	_, _ = f.WriteString(fmt.Sprintf("--- tramway : %s — session ouverte %s ---\n", hostName, time.Now().Format(time.RFC3339)))
	return path, nil
}

func (s *Session) StopLog() string {
	s.logMu.Lock()
	defer s.logMu.Unlock()
	if s.logFile == nil {
		return ""
	}
	if !s.logRaw && len(s.ansiTail) > 0 {
		_, _ = s.logFile.Write(stripANSI(s.ansiTail))
		s.ansiTail = nil
	}
	_ = s.logFile.Close()
	s.logFile = nil
	p := s.logPath
	s.logPath = ""
	return p
}

func (s *Session) LogPath() string {
	s.logMu.Lock()
	defer s.logMu.Unlock()
	return s.logPath
}
