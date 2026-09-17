package main

import "os"

func writeTextFile(path, content string) error {
	return os.WriteFile(path, []byte(content), 0o600)
}

func openRead(path string) (*os.File, error) { return os.Open(path) }
