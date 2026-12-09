package main

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"math"
	"os"
	"path"
	"path/filepath"
	"strings"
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

// annotatedSession returns session.json of fsys with duration, waveform and Icom rig data of every
// WAV transmission written in, so a package carries them even if its audio is later re-encoded
// (Opus, MP3 …) and the web player does not have to decode anything to draw waveforms.
// Values already in session.json are kept.
func annotatedSession(fsys fs.FS) ([]byte, error) {
	raw, err := fs.ReadFile(fsys, SessionFile)
	if err != nil {
		return nil, err
	}
	var doc sessionDoc
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&doc); err != nil {
		return nil, err
	}
	var txs []Transmission
	dec = json.NewDecoder(bytes.NewReader(doc.Transmissions))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&txs); err != nil {
		return nil, err
	}
	for i := range txs {
		t := &txs[i]
		if t.Audio == "" || !strings.EqualFold(path.Ext(t.Audio), ".wav") {
			continue
		}
		f, err := fsys.Open(t.Audio)
		if err != nil {
			continue
		}
		m, err := wavInfo(f, peakCount)
		f.Close()
		if err != nil {
			continue
		}
		if t.Duration == 0 {
			t.Duration = math.Round(m.Duration*100) / 100
		}
		if len(t.Peaks) == 0 {
			t.Peaks = m.Peaks
		}
		if t.Frequency == 0 {
			t.Frequency = m.Frequency
		}
		if t.Mode == "" {
			t.Mode = m.Mode
		}
		if t.Direction == "" {
			t.Direction = m.Direction
		}
	}
	if doc.Transmissions, err = json.Marshal(txs); err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", " ")
	if err := enc.Encode(doc); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
