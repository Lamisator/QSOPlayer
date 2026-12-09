package main

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// PackageExt is the extension of a zipped session folder.
const PackageExt = ".qsop"

const peakCount = 40

// Library is a folder with session folders and/or .qsop packages, rescanned on every listing.
type Library struct {
	Root string

	mu    sync.Mutex
	cache map[string]*entry // by session id
}

type entry struct {
	path    string
	modTime time.Time
	fsys    fs.FS
	closer  io.Closer
	session *Session
	probs   []Problem
}

// Rig is one frequency/mode combination used in a session.
type Rig struct {
	Frequency int64  `json:"frequency,omitempty"`
	Mode      string `json:"mode,omitempty"`
}

// Summary is what the library page shows per session.
type Summary struct {
	ID            string    `json:"id"`
	Title         string    `json:"title"`
	Event         string    `json:"event,omitempty"`
	Date          string    `json:"date,omitempty"`
	QSOs          int       `json:"qsos"`
	Transmissions int       `json:"transmissions"`
	Duration      float64   `json:"duration"`
	Rigs          []Rig     `json:"rigs,omitempty"`
	Errors        []string  `json:"errors,omitempty"`
	Packaged      bool      `json:"packaged"`
	Modified      time.Time `json:"modified"`
}

func NewLibrary(root string) *Library {
	return &Library{Root: root, cache: map[string]*entry{}}
}

var idClean = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func sessionID(name string) string {
	return strings.Trim(idClean.ReplaceAllString(strings.TrimSuffix(name, PackageExt), "-"), "-")
}

// candidates returns id -> path for every session folder and package directly inside Root.
func (l *Library) candidates() (map[string]string, error) {
	ents, err := os.ReadDir(l.Root)
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, e := range ents {
		p := filepath.Join(l.Root, e.Name())
		switch {
		case e.IsDir():
			if _, err := os.Stat(filepath.Join(p, SessionFile)); err == nil {
				out[sessionID(e.Name())] = p
			}
		case strings.EqualFold(filepath.Ext(e.Name()), PackageExt):
			out[sessionID(e.Name())] = p
		}
	}
	return out, nil
}

// List loads (or reuses) every session and returns summaries, newest date first.
func (l *Library) List() ([]Summary, error) {
	cands, err := l.candidates()
	if err != nil {
		return nil, err
	}
	var out []Summary
	for id := range cands {
		e, err := l.load(id, cands[id])
		if err != nil {
			out = append(out, Summary{ID: id, Title: id, Errors: []string{err.Error()}})
			continue
		}
		sum := Summary{ID: id, Packaged: e.closer != nil, Modified: e.modTime}
		for _, p := range e.probs {
			if p.Error {
				sum.Errors = append(sum.Errors, p.Msg)
			}
		}
		if s := e.session; s != nil {
			sum.Title, sum.Event, sum.Date = s.Title, s.Event, s.Date
			sum.QSOs, sum.Transmissions = len(s.QSOs), len(s.Transmissions)
			seen := map[Rig]bool{}
			for _, t := range s.Transmissions {
				sum.Duration += t.Duration
				if r := (Rig{t.Frequency, t.Mode}); (r.Frequency != 0 || r.Mode != "") && !seen[r] {
					seen[r] = true
					sum.Rigs = append(sum.Rigs, r)
				}
			}
		} else {
			sum.Title = id
		}
		out = append(out, sum)
	}
	sort.Slice(out, func(a, b int) bool {
		if out[a].Date != out[b].Date {
			return out[a].Date > out[b].Date
		}
		return out[a].ID < out[b].ID
	})
	return out, nil
}

// Path returns the folder or package file of a session.
func (l *Library) Path(id string) (string, error) {
	cands, err := l.candidates()
	if err != nil {
		return "", err
	}
	p, ok := cands[id]
	if !ok {
		return "", fs.ErrNotExist
	}
	return p, nil
}

// Get returns a loaded session with its file system.
func (l *Library) Get(id string) (*Session, fs.FS, error) {
	cands, err := l.candidates()
	if err != nil {
		return nil, nil, err
	}
	p, ok := cands[id]
	if !ok {
		return nil, nil, fs.ErrNotExist
	}
	e, err := l.load(id, p)
	if err != nil {
		return nil, nil, err
	}
	if e.session == nil {
		return nil, nil, fmt.Errorf("session %s is invalid: %v", id, e.probs)
	}
	return e.session, e.fsys, nil
}

func (l *Library) load(id, p string) (*entry, error) {
	mod, err := modTime(p)
	if err != nil {
		return nil, err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if e := l.cache[id]; e != nil && e.path == p && e.modTime.Equal(mod) {
		return e, nil
	}
	if e := l.cache[id]; e != nil && e.closer != nil {
		e.closer.Close()
	}
	fsys, closer, err := OpenSessionFS(p)
	if err != nil {
		return nil, err
	}
	start := time.Now()
	s, probs := LoadSession(fsys, id)
	if s != nil {
		enrich(s, fsys)
	}
	for _, pr := range probs {
		log.Printf("%s: %s", id, pr)
	}
	log.Printf("loaded %s (%s) in %s", id, p, time.Since(start).Round(time.Millisecond))
	e := &entry{path: p, modTime: mod, fsys: fsys, closer: closer, session: s, probs: probs}
	l.cache[id] = e
	return e, nil
}

// modTime of a package, or of the session.json of a folder (edit it to force a reload).
func modTime(p string) (time.Time, error) {
	st, err := os.Stat(p)
	if err != nil {
		return time.Time{}, err
	}
	if st.IsDir() {
		if st, err = os.Stat(filepath.Join(p, SessionFile)); err != nil {
			return time.Time{}, err
		}
	}
	return st.ModTime(), nil
}

// OpenSessionFS opens a session folder or .qsop package as a file system.
func OpenSessionFS(p string) (fs.FS, io.Closer, error) {
	st, err := os.Stat(p)
	if err != nil {
		return nil, nil, err
	}
	if st.IsDir() {
		return os.DirFS(p), nil, nil
	}
	zr, err := zip.OpenReader(p)
	if err != nil {
		return nil, nil, fmt.Errorf("%s: %w", p, err)
	}
	var fsys fs.FS = zr
	if err := checkMime(zr); err != nil {
		zr.Close()
		return nil, nil, fmt.Errorf("%s: %w", p, err)
	}
	// a package may wrap everything in one top-level folder
	if _, err := fs.Stat(zr, SessionFile); err != nil {
		ents, _ := fs.ReadDir(zr, ".")
		var dirs []fs.DirEntry
		for _, e := range ents {
			if e.Name() != mimeEntry {
				dirs = append(dirs, e)
			}
		}
		if len(dirs) == 1 && dirs[0].IsDir() {
			if sub, err := fs.Sub(zr, dirs[0].Name()); err == nil {
				fsys = sub
			}
		}
	}
	return fsys, zr, nil
}

// enrich fills in durations, waveform peaks and URLs.
func enrich(s *Session, fsys fs.FS) {
	media := func(p string) string {
		parts := strings.Split(p, "/")
		for i := range parts {
			parts[i] = url.PathEscape(parts[i])
		}
		return "media/" + url.PathEscape(s.ID) + "/" + strings.Join(parts, "/")
	}
	for i := range s.Parties {
		if s.Parties[i].Image != "" {
			s.Parties[i].ImageURL = media(s.Parties[i].Image)
		}
	}
	var wg sync.WaitGroup
	sem := make(chan struct{}, 8)
	for i := range s.Transmissions {
		t := &s.Transmissions[i]
		if t.Audio == "" {
			continue
		}
		t.AudioURL = media(t.Audio)
		if !strings.EqualFold(filepath.Ext(t.Audio), ".wav") {
			continue // other formats: waveform and duration come from session.json or the browser
		}
		if t.Duration > 0 && len(t.Peaks) > 0 && t.Frequency != 0 && t.Mode != "" && t.Direction != "" {
			continue // everything is stored already (packages written by qsoplayer pack)
		}
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer func() { <-sem; wg.Done() }()
			f, err := fsys.Open(t.Audio)
			if err != nil {
				return
			}
			defer f.Close()
			m, err := wavInfo(f, peakCount)
			if err != nil {
				log.Printf("%s: %s: %v", s.ID, t.Audio, err)
				return
			}
			if t.Duration == 0 {
				t.Duration = m.Duration
			}
			if len(t.Peaks) == 0 {
				t.Peaks = m.Peaks
			}
			// rig data from the recording fills in what session.json does not say
			if t.Frequency == 0 {
				t.Frequency = m.Frequency
			}
			if t.Mode == "" {
				t.Mode = m.Mode
			}
			if t.Direction == "" {
				t.Direction = m.Direction
			}
		}()
	}
	wg.Wait()
}

// openSeekable returns a ReadSeeker for serving with Range support (zip entries are read into memory).
func openSeekable(fsys fs.FS, name string) (io.ReadSeeker, time.Time, func(), error) {
	f, err := fsys.Open(name)
	if err != nil {
		return nil, time.Time{}, nil, err
	}
	st, err := f.Stat()
	if err != nil || st.IsDir() {
		f.Close()
		return nil, time.Time{}, nil, fs.ErrNotExist
	}
	if rs, ok := f.(io.ReadSeeker); ok {
		return rs, st.ModTime(), func() { f.Close() }, nil
	}
	data, err := io.ReadAll(f)
	f.Close()
	if err != nil {
		return nil, time.Time{}, nil, err
	}
	return bytes.NewReader(data), st.ModTime(), func() {}, nil
}

// ErrExists is returned by Import when a session with the same id is already in the library.
var ErrExists = errors.New("a session with this name already exists")

// maxUpload caps imported packages (about 9 hours of 16 kHz mono WAV).
const maxUpload = 2 << 30

// Import stores an uploaded package in the library after validating it.
// Existing packages are only replaced when replace is set; session folders are never touched.
func (l *Library) Import(name string, r io.Reader, replace bool) (string, []Problem, error) {
	id := sessionID(filepath.Base(name))
	if id == "" || id == "." || id == ".." {
		id = "upload"
	}
	cands, err := l.candidates()
	if err != nil {
		return "", nil, err
	}
	dest := filepath.Join(l.Root, id+PackageExt)
	if p, ok := cands[id]; ok && (!replace || p != dest) {
		return id, nil, ErrExists
	}
	tmp, err := os.CreateTemp(l.Root, ".upload-*.part")
	if err != nil {
		return "", nil, err
	}
	defer os.Remove(tmp.Name())
	n, err := io.Copy(tmp, io.LimitReader(r, maxUpload+1))
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return "", nil, err
	}
	if n > maxUpload {
		return "", nil, fmt.Errorf("package is larger than %d GB", maxUpload>>30)
	}
	fsys, closer, err := OpenSessionFS(tmp.Name())
	if err != nil {
		if inner := errors.Unwrap(err); inner != nil {
			err = inner // without the temp file name
		}
		return "", nil, fmt.Errorf("not a .qsop package: %w", err)
	}
	s, probs := LoadSession(fsys, id)
	closer.Close()
	if s == nil {
		return id, probs, errors.New("the package is invalid")
	}
	l.mu.Lock()
	if e := l.cache[id]; e != nil && e.closer != nil {
		e.closer.Close()
		delete(l.cache, id)
	}
	err = os.Rename(tmp.Name(), dest)
	l.mu.Unlock()
	if err != nil {
		return "", nil, err
	}
	return id, probs, nil
}
