//go:build windows

package main

import (
	"context"
	"errors"
	"time"

	"github.com/Microsoft/go-winio"
	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"
)

const opensshAgentPipe = `\\.\pipe\openssh-ssh-agent`

// agentSigners talks to the Windows OpenSSH authentication agent over its
// named pipe (the service "ssh-agent", set to Automatic).
func agentSigners() ([]ssh.Signer, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, err := winio.DialPipeContext(ctx, opensshAgentPipe)
	if err != nil {
		return nil, errors.New("agent SSH introuvable. Démarrez le service « ssh-agent » de Windows (OpenSSH Authentication Agent) et ajoutez votre clé avec « ssh-add »")
	}
	signers, err := agent.NewClient(conn).Signers()
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	if len(signers) == 0 {
		_ = conn.Close()
		return nil, errors.New("l'agent SSH ne contient aucune clé (utilisez « ssh-add »)")
	}
	return signers, nil
}
