package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strings"
	"time"
)

// FormatV1 is the value of Session.Format for this version of the spec (see FORMAT.md).
const FormatV1 = "qsoplayer/1"

// SessionFile is the name of the manifest inside a session folder or .qsop package.
const SessionFile = "session.json"

// Session is one recorded evening / QSO party.
type Session struct {
	Format        string         `json:"format"`
	ID            string         `json:"id"`
	Title         string         `json:"title"`
	Event         string         `json:"event,omitempty"`
	Date          string         `json:"date,omitempty"`
	Timezone      string         `json:"timezone,omitempty"`
	Description   string         `json:"description,omitempty"`
	Home          string         `json:"home,omitempty"`
	Parties       []Party        `json:"parties"`
	QSOs          []QSO          `json:"qsos"`
	Transmissions []Transmission `json:"transmissions"`
}

// Party is anybody who can be heard: an operator, a remote station, a recording, noise.
type Party struct {
	ID       string `json:"id"`
	Call     string `json:"call,omitempty"`
	Name     string `json:"name,omitempty"`     // name used on air, shown as CALL · Name
	FullName string `json:"fullName,omitempty"` // first and last name(s)
	Side     string `json:"side"`               // home | remote | other
	Kind     string `json:"kind"`               // operator | station | recording | monitor | noise
	DOK      string `json:"dok,omitempty"`
	Locator  string `json:"locator,omitempty"`
	Image    string `json:"image,omitempty"`
	Color    string `json:"color,omitempty"`
	ImageURL string `json:"imageUrl,omitempty"` // filled in by the server
}

// QSO groups transmissions into one contact.
type QSO struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Subtitle string   `json:"subtitle,omitempty"`
	Parties  []string `json:"parties,omitempty"`
	Notes    string   `json:"notes,omitempty"`
	// default rig data for transmissions that do not have their own
	Frequency int64  `json:"frequency,omitempty"`
	Mode      string `json:"mode,omitempty"`
}

// Transmission is one over: one audio clip with its transcript.
type Transmission struct {
	ID        string  `json:"id"`
	QSO       string  `json:"qso"`
	Party     string  `json:"party"`
	Start     string  `json:"start"`
	Audio     string  `json:"audio,omitempty"`
	Duration  float64 `json:"duration,omitempty"`
	Text      string  `json:"text,omitempty"`
	Uncertain bool    `json:"uncertain,omitempty"`
	Frequency int64   `json:"frequency,omitempty"` // QRG in Hz
	Mode      string  `json:"mode,omitempty"`      // FM, USB, LSB, AM, CW, DV, …
	Direction string  `json:"direction,omitempty"` // tx | rx, seen from the home station
	// waveform: RMS levels 0..100 over the clip; written by qsoplayer pack, else computed from WAV
	Peaks []int `json:"peaks,omitempty"`
	// filled in by the server
	AudioURL string `json:"audioUrl,omitempty"`
	startT   time.Time
}

var (
	validSides = map[string]bool{"home": true, "remote": true, "other": true}
	validKinds = map[string]bool{"operator": true, "station": true, "recording": true, "monitor": true, "noise": true}
	palette    = []string{"#e542a3", "#1f7aec", "#d4793a", "#7e55d3", "#02a698", "#c13d3d", "#6b9e1f", "#b5609a", "#3b8fb5", "#a37b1a", "#5f66cd", "#d1477a"}
	imageExts  = []string{".jpg", ".jpeg", ".png", ".webp", ".svg"}
)

// Problem is one finding of Validate. Errors make a session unusable, warnings do not.
type Problem struct {
	Error bool
	Msg   string
}

func (p Problem) String() string {
	if p.Error {
		return "error: " + p.Msg
	}
	return "warning: " + p.Msg
}

// LoadSession reads, validates and normalizes a session from fsys.
// It returns the session (nil on fatal errors) and all problems found.
func LoadSession(fsys fs.FS, id string) (*Session, []Problem) {
	var probs []Problem
	errf := func(f string, a ...any) { probs = append(probs, Problem{true, fmt.Sprintf(f, a...)}) }
	warnf := func(f string, a ...any) { probs = append(probs, Problem{false, fmt.Sprintf(f, a...)}) }

	raw, err := fs.ReadFile(fsys, SessionFile)
	if err != nil {
		errf("%s: %v", SessionFile, err)
		return nil, probs
	}
	var s Session
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&s); err != nil {
		errf("%s: %v", SessionFile, err)
		return nil, probs
	}
	if s.Format != FormatV1 {
		errf("format is %q, expected %q", s.Format, FormatV1)
		return nil, probs
	}
	s.ID = id
	if s.Title == "" {
		warnf("no title")
		s.Title = id
	}
	loc := time.Local
	if s.Timezone != "" {
		if l, err := time.LoadLocation(s.Timezone); err == nil {
			loc = l
		} else {
			warnf("timezone %q: %v", s.Timezone, err)
		}
	}

	parties := map[string]*Party{}
	for i := range s.Parties {
		p := &s.Parties[i]
		if p.ID == "" {
			errf("party #%d has no id", i+1)
			continue
		}
		if parties[p.ID] != nil {
			errf("duplicate party id %q", p.ID)
		}
		parties[p.ID] = p
		if p.Side == "" {
			p.Side = "remote"
		}
		if !validSides[p.Side] {
			errf("party %q: side %q is not home, remote or other", p.ID, p.Side)
		}
		if p.Kind == "" {
			p.Kind = "station"
		}
		if !validKinds[p.Kind] {
			errf("party %q: unknown kind %q", p.ID, p.Kind)
		}
		if p.Color == "" {
			p.Color = colorFor(p.ID)
		}
		if p.Image == "" {
			p.Image = findImage(fsys, p.ID)
		} else if !fileExists(fsys, p.Image) {
			warnf("party %q: image %s not found", p.ID, p.Image)
			p.Image = ""
		}
	}

	qsos := map[string]bool{}
	qsoByID := map[string]*QSO{}
	for i := range s.QSOs {
		qsoByID[s.QSOs[i].ID] = &s.QSOs[i]
	}
	for i, q := range s.QSOs {
		if q.ID == "" {
			errf("qso #%d has no id", i+1)
			continue
		}
		if qsos[q.ID] {
			errf("duplicate qso id %q", q.ID)
		}
		qsos[q.ID] = true
		for _, pid := range q.Parties {
			if parties[pid] == nil {
				warnf("qso %q lists unknown party %q", q.ID, pid)
			}
		}
	}

	seen := map[string]bool{}
	out := s.Transmissions[:0]
	for i, t := range s.Transmissions {
		where := fmt.Sprintf("transmission %q", t.ID)
		if t.ID == "" {
			where = fmt.Sprintf("transmission #%d", i+1)
			t.ID = fmt.Sprintf("t%04d", i+1)
		}
		if seen[t.ID] {
			errf("%s: duplicate id", where)
		}
		seen[t.ID] = true
		if !qsos[t.QSO] {
			errf("%s: unknown qso %q", where, t.QSO)
			continue
		}
		if parties[t.Party] == nil {
			errf("%s: unknown party %q", where, t.Party)
			continue
		}
		st, err := parseStart(t.Start, s.Date, loc)
		if err != nil {
			errf("%s: start %q: %v", where, t.Start, err)
			continue
		}
		t.startT = st
		t.Mode = strings.ToUpper(strings.TrimSpace(t.Mode))
		t.Direction = strings.ToLower(strings.TrimSpace(t.Direction))
		if t.Direction != "" && t.Direction != "tx" && t.Direction != "rx" {
			warnf("%s: direction %q is not tx or rx", where, t.Direction)
			t.Direction = ""
		}
		if t.Frequency < 0 {
			warnf("%s: negative frequency", where)
			t.Frequency = 0
		}
		if q := qsoByID[t.QSO]; q != nil {
			if t.Frequency == 0 {
				t.Frequency = q.Frequency
			}
			if t.Mode == "" {
				t.Mode = strings.ToUpper(q.Mode)
			}
		}
		if len(t.Peaks) > 1000 {
			warnf("%s: more than 1000 peaks, ignored", where)
			t.Peaks = nil
		}
		for i, p := range t.Peaks {
			t.Peaks[i] = min(max(p, 0), 100)
		}
		if t.Duration < 0 {
			t.Duration = 0
		}
		if t.Audio != "" && !fileExists(fsys, t.Audio) {
			warnf("%s: audio %s not found", where, t.Audio)
			t.Audio = ""
		}
		out = append(out, t)
	}
	s.Transmissions = out
	sort.SliceStable(s.Transmissions, func(a, b int) bool {
		return s.Transmissions[a].startT.Before(s.Transmissions[b].startT)
	})
	for i := range s.Transmissions {
		t := &s.Transmissions[i]
		t.Start = t.startT.Format(time.RFC3339)
	}
	if hasError(probs) {
		return nil, probs
	}
	return &s, probs
}

// parseStart accepts RFC 3339, "2006-01-02 15:04:05" or a bare "15:04:05" (then Session.Date is needed).
func parseStart(v, date string, loc *time.Location) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return t, nil
	}
	if t, err := time.ParseInLocation("2006-01-02 15:04:05", v, loc); err == nil {
		return t, nil
	}
	if date != "" {
		if t, err := time.ParseInLocation("2006-01-02 15:04:05", date+" "+v, loc); err == nil {
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("use RFC 3339, \"YYYY-MM-DD HH:MM:SS\" or \"HH:MM:SS\" with a session date")
}

func hasError(ps []Problem) bool {
	for _, p := range ps {
		if p.Error {
			return true
		}
	}
	return false
}

func fileExists(fsys fs.FS, name string) bool {
	if !fs.ValidPath(name) {
		return false
	}
	st, err := fs.Stat(fsys, name)
	return err == nil && !st.IsDir()
}

// findImage looks for images/<party id>.<ext>; the id is matched as is and in lower case.
func findImage(fsys fs.FS, id string) string {
	base := strings.NewReplacer("/", "_", " ", "_").Replace(id)
	for _, b := range []string{base, strings.ToLower(base)} {
		for _, ext := range imageExts {
			p := path.Join("images", b+ext)
			if fileExists(fsys, p) {
				return p
			}
		}
	}
	return ""
}

func colorFor(id string) string {
	var h uint32
	for _, c := range id {
		h = h*31 + uint32(c)
	}
	return palette[h%uint32(len(palette))]
}
