package main

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPartyImageEndpoint(t *testing.T) {
	lib := t.TempDir()
	src := filepath.Join(lib, "folder")
	os.MkdirAll(filepath.Join(src, "images"), 0o755)
	os.WriteFile(filepath.Join(src, SessionFile), []byte(`{"format":"qsoplayer/1","title":"t","date":"2026-12-08",
	 "parties":[{"id":"DL4DAE","call":"DL4DAE"},{"id":"DB6NL+DB4LL","call":"DB6NL / DB4LL","image":"images/old.png"}],
	 "qsos":[{"id":"q","title":"q"}],
	 "transmissions":[{"id":"1","qso":"q","party":"DL4DAE","start":"18:00:00","text":"x"}]}`), 0o644)
	var pic bytes.Buffer
	png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 1600, 900)))
	os.WriteFile(filepath.Join(src, "images", "old.png"), pic.Bytes(), 0o644)
	os.WriteFile(filepath.Join(src, "images", "DL4DAE.png"), pic.Bytes(), 0o644)
	os.WriteFile(filepath.Join(src, creditsFile), []byte("# x\nDL4DAE.png – picture of DL4DAE from https://www.qrz.com/db/DL4DAE (2026-12-08)\n"), 0o644)
	// the same session as a package
	f, _ := os.Create(filepath.Join(lib, "pkg.qsop"))
	WritePackage(f, os.DirFS(src))
	f.Close()

	h := newHandler(NewLibrary(lib), false)
	call := func(method, id, party string, body []byte) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/api/sessions/"+id+"/parties/"+party+"/image", bytes.NewReader(body))
		req.Header.Set("X-QSOPlayer", "1")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	load := func(id string) *Session {
		p, _ := NewLibrary(lib).Path(id)
		fsys, closer, err := OpenSessionFS(p)
		if err != nil {
			t.Fatal(err)
		}
		if closer != nil {
			defer closer.Close()
		}
		s, probs := LoadSession(fsys, id)
		if s == nil {
			t.Fatalf("%s broken: %v", id, probs)
		}
		return s
	}
	for _, id := range []string{"folder", "pkg"} {
		if rec := call("PUT", id, "DL4DAE", pic.Bytes()); rec.Code != 200 {
			t.Fatalf("%s put: %d %s", id, rec.Code, rec.Body)
		}
		if rec := call("PUT", id, "DB6NL+DB4LL", pic.Bytes()); rec.Code != 200 {
			t.Fatalf("%s put group: %d %s", id, rec.Code, rec.Body)
		}
		s := load(id)
		img := map[string]string{}
		for _, p := range s.Parties {
			img[p.ID] = p.Image
		}
		if img["DL4DAE"] != "images/DL4DAE.jpg" || img["DB6NL+DB4LL"] != "images/DB6NL+DB4LL.jpg" {
			t.Fatalf("%s images after put: %v", id, img)
		}
		if rec := call("DELETE", id, "DL4DAE", nil); rec.Code != 200 {
			t.Fatalf("%s delete: %d", id, rec.Code)
		}
		for _, p := range load(id).Parties {
			if p.ID == "DL4DAE" && p.Image != "" {
				t.Fatalf("%s still has %s", id, p.Image)
			}
		}
		if rec := call("PUT", id, "DL4DAE", []byte("not a picture")); rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("%s garbage: %d", id, rec.Code)
		}
		if rec := call("PUT", id, "NOBODY", pic.Bytes()); rec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("%s unknown party: %d", id, rec.Code)
		}
	}
	// folder: old files gone, picture scaled, credits updated
	for _, gone := range []string{"images/old.png", "images/DL4DAE.png", "images/DL4DAE.jpg"} {
		if _, err := os.Stat(filepath.Join(src, gone)); err == nil {
			t.Errorf("%s should be gone", gone)
		}
	}
	b, _ := os.ReadFile(filepath.Join(src, "images", "DB6NL+DB4LL.jpg"))
	if cfg, _, err := image.DecodeConfig(bytes.NewReader(b)); err != nil || cfg.Width != imageMaxSide {
		t.Fatalf("picture not scaled: %v %d", err, cfg.Width)
	}
	credits, _ := os.ReadFile(filepath.Join(src, creditsFile))
	if strings.Contains(string(credits), "DL4DAE") || !strings.Contains(string(credits), "DB6NL+DB4LL.jpg – picture of DB6NL+DB4LL chosen in QSOPlayer") {
		t.Fatalf("credits: %s", credits)
	}
	// without the custom header the request is refused
	req := httptest.NewRequest("DELETE", "/api/sessions/folder/parties/DL4DAE/image", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("no header: %d", rec.Code)
	}
}
