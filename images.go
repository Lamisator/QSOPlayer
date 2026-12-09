package main

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

// modifySession runs fn on the session folder at p; a .qsop package is unpacked to a temporary
// folder first and written back (atomically) afterwards.
func modifySession(p string, fn func(dir string) error) error {
	st, err := os.Stat(p)
	if err != nil {
		return err
	}
	if st.IsDir() {
		return fn(p)
	}
	tmp, err := os.MkdirTemp(filepath.Dir(p), ".edit-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	if err := unpack(p, tmp); err != nil {
		return err
	}
	if err := fn(tmp); err != nil {
		return err
	}
	part := p + ".part"
	f, err := os.Create(part)
	if err != nil {
		return err
	}
	_, err = WritePackage(f, os.DirFS(tmp))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(part, p)
	}
	if err != nil {
		os.Remove(part)
	}
	return err
}

// maxImageUpload caps a picture handed to setPartyImage.
const maxImageUpload = 15 << 20

// setPartyImage gives party pid of the session folder dir a new picture (data: JPEG/PNG/GIF, any size –
// it is scaled to imageMaxSide and stored as images/<id>.jpg), or removes its picture when data is nil.
func setPartyImage(dir, pid string, data []byte) error {
	s, probs := LoadSession(os.DirFS(dir), "edit")
	if s == nil {
		return fmt.Errorf("session is invalid: %v", probs)
	}
	var party *Party
	for i := range s.Parties {
		if s.Parties[i].ID == pid {
			party = &s.Parties[i]
		}
	}
	if party == nil {
		return fmt.Errorf("unknown station %q", pid)
	}
	var jpg []byte
	if data != nil {
		img, _, err := image.Decode(bytes.NewReader(data))
		if err != nil {
			return fmt.Errorf("not a picture QSOPlayer can read (JPEG, PNG, GIF): %w", err)
		}
		var buf bytes.Buffer
		if err := jpeg.Encode(&buf, shrink(img, imageMaxSide), &jpeg.Options{Quality: 85}); err != nil {
			return err
		}
		jpg = buf.Bytes() // re-encoded: no camera metadata (GPS!) ends up in the package
	}

	// remove every picture the party has now: the conventional names and an explicit image path
	base := strings.NewReplacer("/", "_", " ", "_").Replace(pid)
	old := map[string]bool{}
	for _, b := range []string{base, strings.ToLower(base)} {
		for _, ext := range imageExts {
			old[path.Join("images", b+ext)] = true
		}
	}
	if party.Image != "" && strings.HasPrefix(party.Image, "images/") {
		old[party.Image] = true
	}
	credits := readCredits(filepath.Join(dir, creditsFile))
	for p := range old {
		if err := os.Remove(filepath.Join(dir, filepath.FromSlash(p))); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		delete(credits, path.Base(p))
	}
	name := base + ".jpg"
	if jpg != nil {
		if err := os.MkdirAll(filepath.Join(dir, "images"), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(dir, "images", name), jpg, 0o644); err != nil {
			return err
		}
		credits[name] = fmt.Sprintf("%s – picture of %s chosen in QSOPlayer (%s)", name, pid, time.Now().Format("2006-01-02"))
	}
	if err := writeCredits(filepath.Join(dir, creditsFile), credits); err != nil {
		return err
	}
	// an explicit "image" in session.json would point at the removed file
	return updateParties(dir, func(p *Party) {
		if p.ID == pid && p.Image != "" {
			p.Image = ""
		}
	})
}
