package main

import (
	"slices"

	"golang.org/x/crypto/ssh"
)

// Network gear is the reason this file exists. A Cisco IOS 12.x, an HP
// ProCurve or an older Netgear will only negotiate algorithms that modern
// SSH stacks disable by default (diffie-hellman-group1-sha1, ssh-rsa,
// aes128-cbc, hmac-sha1). When a host is flagged "legacy" we widen the
// negotiated sets to everything x/crypto/ssh can actually do, secure first
// so a capable device still gets modern crypto.

func mergePreferSecure(secure, insecure []string) []string {
	out := slices.Clone(secure)
	for _, a := range insecure {
		if !slices.Contains(out, a) {
			out = append(out, a)
		}
	}
	return out
}

// legacyAlgorithms returns the widest set of algorithms available, ordered
// so that strong ones are still preferred during negotiation.
func legacyAlgorithms() ssh.Algorithms {
	s := ssh.SupportedAlgorithms()
	i := ssh.InsecureAlgorithms()
	return ssh.Algorithms{
		KeyExchanges:   mergePreferSecure(s.KeyExchanges, i.KeyExchanges),
		Ciphers:        mergePreferSecure(s.Ciphers, i.Ciphers),
		MACs:           mergePreferSecure(s.MACs, i.MACs),
		HostKeys:       mergePreferSecure(s.HostKeys, i.HostKeys),
		PublicKeyAuths: mergePreferSecure(s.PublicKeyAuths, i.PublicKeyAuths),
	}
}

// LegacyAlgorithmNames is exposed to the UI so the user can see exactly what
// enabling "legacy" mode allows.
func LegacyAlgorithmNames() map[string][]string {
	i := ssh.InsecureAlgorithms()
	return map[string][]string{
		"keyExchanges":   i.KeyExchanges,
		"ciphers":        i.Ciphers,
		"macs":           i.MACs,
		"hostKeys":       i.HostKeys,
		"publicKeyAuths": i.PublicKeyAuths,
	}
}
