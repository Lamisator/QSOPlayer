package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
)

// sessionDoc mirrors session.json for editing: parties are decoded, QSOs and transmissions are
// passed through unchanged so that nothing else in the file is touched.
type sessionDoc struct {
	Format        string          `json:"format"`
	Title         string          `json:"title"`
	Event         string          `json:"event,omitempty"`
	Date          string          `json:"date,omitempty"`
	Timezone      string          `json:"timezone,omitempty"`
	Description   string          `json:"description,omitempty"`
	Home          string          `json:"home,omitempty"`
	Parties       []Party         `json:"parties"`
	QSOs          json.RawMessage `json:"qsos"`
	Transmissions json.RawMessage `json:"transmissions"`
}

// updateParties applies fn to every party in dir/session.json and writes the file back atomically.
func updateParties(dir string, fn func(*Party)) error {
	p := filepath.Join(dir, SessionFile)
	raw, err := os.ReadFile(p)
	if err != nil {
		return err
	}
	var doc sessionDoc
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&doc); err != nil {
		return err
	}
	for i := range doc.Parties {
		fn(&doc.Parties[i])
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", " ")
	if err := enc.Encode(doc); err != nil {
		return err
	}
	tmp := p + ".tmp"
	if err := os.WriteFile(tmp, buf.Bytes(), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}
