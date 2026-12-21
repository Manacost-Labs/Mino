// Package mino renders Hearthstone boards with a local Mino checkout.
package mino

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os/exec"
	"path/filepath"
)

type Card map[string]any
type Board struct {
	Mode      string `json:"mode,omitempty"`
	Cards     []Card `json:"cards"`
	Out       string `json:"out,omitempty"`
	Cache     string `json:"cache,omitempty"`
	WordPress bool   `json:"wordpress,omitempty"`
}
type Files struct {
	PNG  string `json:"png"`
	HTML string `json:"html"`
	ZIP  string `json:"zip"`
}

func RenderBoard(root string, board Board) (Files, error) {
	data, err := json.Marshal(board)
	if err != nil {
		return Files{}, err
	}
	cmd := exec.Command("node", filepath.Join(root, "bindings", "render.mjs"))
	cmd.Stdin = bytes.NewReader(data)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	output, err := cmd.Output()
	if err != nil {
		return Files{}, fmt.Errorf("mino: %w: %s", err, stderr.String())
	}
	var files Files
	err = json.Unmarshal(output, &files)
	return files, err
}
