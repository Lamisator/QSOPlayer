package main

import (
	"archive/zip"
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCmdImagesWithFakeQRZ(t *testing.T) {
	var srv *httptest.Server
	lookups := map[string]int{}
	expired := true
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		switch {
		case r.URL.Path == "/pic.png":
			img := image.NewRGBA(image.Rect(0, 0, 1200, 800))
			for i := range img.Pix {
				img.Pix[i] = 200
			}
			img.Set(5, 5, color.Black)
			png.Encode(w, img)
		case q.Get("username") != "":
			if q.Get("password") != "secret" {
				fmt.Fprint(w, `<QRZDatabase><Session><Error>Username/password incorrect</Error></Session></QRZDatabase>`)
				return
			}
			fmt.Fprint(w, `<QRZDatabase><Session><Key>K1</Key><SubExp>Wed Jan 1 2027</SubExp></Session></QRZDatabase>`)
		case q.Get("callsign") != "":
			call := q.Get("callsign")
			lookups[call]++
			if expired && call == "DL4DAE" { // first lookup hits an expired session once
				expired = false
				fmt.Fprint(w, `<QRZDatabase><Session><Error>Session Timeout</Error></Session></QRZDatabase>`)
				return
			}
			img := ""
			if call == "DL4DAE" || call == "DB4LL" || call == "DK0BO" {
				img = srv.URL + "/pic.png"
			}
			if call == "NOPE1X" {
				fmt.Fprint(w, `<QRZDatabase><Session><Key>K1</Key><Error>Not found: NOPE1X</Error></Session></QRZDatabase>`)
				return
			}
			names := map[string]string{
				"DL4DAE": "<fname>RALF</fname><name>MUSTER</name>",
				"DB6NL":  "<fname>Klaus</fname><name>Eins</name><nickname>Kalle</nickname>",
				"DB4LL":  "<fname>Lars</fname><name>Zwei</name>",
				"DK0BO":  "<fname>DARC OV</fname><name>Bochum</name>",
			}
			fmt.Fprintf(w, `<QRZDatabase><Callsign><call>%s</call>%s<image>%s</image></Callsign><Session><Key>K1</Key></Session></QRZDatabase>`, call, names[call], img)
		}
	}))
	defer srv.Close()
	qrzURL = srv.URL + "/xml"

	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "audio"), 0o755)
	os.WriteFile(filepath.Join(dir, SessionFile), []byte(`{"format":"qsoplayer/1","title":"t","date":"2026-12-08",
	 "parties":[{"id":"DK0BO-CQ","call":"DK0BO","name":"CQ-Ruf","side":"home","kind":"recording"},{"id":"DL4DAE","call":"DL4DAE","name":"Ralf (on air)"},
	  {"id":"DB6NL+DB4LL","call":"DB6NL / DB4LL"},{"id":"NOPE1X","call":"NOPE1X"},{"id":"noise","name":"Rauschen","side":"other","kind":"noise"}],
	 "qsos":[{"id":"q","title":"q"}],"transmissions":[{"id":"1","qso":"q","party":"DL4DAE","start":"18:00:00","text":"x"}]}`), 0o644)
	cred := filepath.Join(dir, "qrz.env")
	os.WriteFile(cred, []byte("QRZ_USER=DM2LAP\nQRZ_PASSWORD=\"secret\"\n"), 0o600)
	t.Setenv("QRZ_USER", "")
	t.Setenv("QRZ_PASSWORD", "")

	if err := cmdQRZ([]string{"-login", cred, dir}); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"DK0BO-CQ.jpg", "DL4DAE.jpg", "DB6NL+DB4LL.jpg"} {
		b, err := os.ReadFile(filepath.Join(dir, "images", name))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(b))
		if err != nil || cfg.Width != imageMaxSide || cfg.Height != 426 {
			t.Fatalf("%s: %v %dx%d", name, err, cfg.Width, cfg.Height)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "images", "NOPE1X.jpg")); err == nil {
		t.Fatal("picture for a call without one")
	}
	if lookups["DB6NL"] != 1 || lookups["DB4LL"] != 1 || lookups["DL4DAE"] != 2 {
		t.Fatalf("lookups: %v", lookups)
	}
	credits, _ := os.ReadFile(filepath.Join(dir, creditsFile))
	if !strings.Contains(string(credits), "qrz.com/db/DB4LL") {
		t.Fatalf("credits: %s", credits)
	}

	// pictures are found by the player and end up in the package, names are in session.json
	s, probs := LoadSession(os.DirFS(dir), "t")
	if s == nil {
		t.Fatalf("session broken after writing names: %v", probs)
	}
	want := map[string][2]string{
		"DK0BO-CQ":    {"CQ-Ruf", "DARC OV Bochum"},                             // label kept, full name added
		"DL4DAE":      {"Ralf (on air)", "Ralf Muster"},                         // on-air name kept, upper case fixed
		"DB6NL+DB4LL": {"Kalle, Lars", "Klaus Eins (DB6NL), Lars Zwei (DB4LL)"}, // nickname wins, group listed
		"NOPE1X":      {"", ""},
	}
	for _, p := range s.Parties {
		if w, ok := want[p.ID]; ok && (p.Name != w[0] || p.FullName != w[1]) {
			t.Errorf("%s: name %q full %q, want %q %q", p.ID, p.Name, p.FullName, w[0], w[1])
		}
	}
	if len(s.Transmissions) != 1 || s.Transmissions[0].Text != "x" {
		t.Fatal("transmissions changed")
	}
	for _, p := range s.Parties {
		if (p.ID == "DL4DAE" || p.ID == "DB6NL+DB4LL") && p.Image == "" {
			t.Fatalf("%s has no image", p.ID)
		}
	}
	var pkg bytes.Buffer
	if _, err := WritePackage(&pkg, os.DirFS(dir)); err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(pkg.Bytes()), int64(pkg.Len()))
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"images/DL4DAE.jpg", "images/SOURCES.txt"} {
		if _, err := fs.Stat(zr, name); err != nil {
			t.Fatalf("%s missing in package", name)
		}
	}
	if js, _ := fs.ReadFile(zr, SessionFile); !bytes.Contains(js, []byte(`"fullName": "Ralf Muster"`)) {
		t.Fatal("names missing in the packaged session.json")
	}

	// second run keeps existing pictures; wrong password fails cleanly
	lookups = map[string]int{}
	if err := cmdQRZ([]string{"-login", cred, dir}); err != nil || len(lookups) != 0 {
		t.Fatalf("rerun: %v %v", err, lookups)
	}
	os.WriteFile(cred, []byte("QRZ_USER=DM2LAP\nQRZ_PASSWORD=wrong\n"), 0o600)
	if err := cmdQRZ([]string{"-login", cred, "-force", dir}); err == nil || !strings.Contains(err.Error(), "incorrect") {
		t.Fatalf("wrong password: %v", err)
	}
}

func TestEnrichPackageViaAPI(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		switch {
		case r.URL.Path == "/pic.png":
			png.Encode(w, image.NewRGBA(image.Rect(0, 0, 10, 10)))
		case q.Get("username") != "":
			fmt.Fprint(w, `<QRZDatabase><Session><Key>K</Key><SubExp>2027</SubExp></Session></QRZDatabase>`)
		default:
			fmt.Fprintf(w, `<QRZDatabase><Callsign><call>%s</call><fname>Ralf</fname><name>Muster</name><image>%s/pic.png</image></Callsign><Session><Key>K</Key></Session></QRZDatabase>`, q.Get("callsign"), "http://"+r.Host)
		}
	}))
	defer srv.Close()
	qrzURL = srv.URL + "/xml"

	lib, src := t.TempDir(), t.TempDir()
	os.WriteFile(filepath.Join(src, SessionFile), []byte(`{"format":"qsoplayer/1","title":"t","date":"2026-12-08",
	 "parties":[{"id":"DL4DAE","call":"DL4DAE"}],"qsos":[{"id":"q","title":"q"}],
	 "transmissions":[{"id":"1","qso":"q","party":"DL4DAE","start":"18:00:00","text":"x"}]}`), 0o644)
	f, _ := os.Create(filepath.Join(lib, "t.qsop"))
	WritePackage(f, os.DirFS(src))
	f.Close()

	h := newHandler(NewLibrary(lib), false)
	do := func(hdr bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/api/sessions/t/qrz", strings.NewReader(`{"user":"DM2LAP","password":"pw"}`))
		if hdr {
			req.Header.Set("X-QSOPlayer", "1")
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	if rec := do(false); rec.Code != http.StatusForbidden {
		t.Fatalf("without header: %d", rec.Code)
	}
	if rec := do(true); rec.Code != 200 {
		t.Fatalf("enrich: %d %s", rec.Code, rec.Body)
	}
	fsys, closer, err := OpenSessionFS(filepath.Join(lib, "t.qsop"))
	if err != nil {
		t.Fatal(err)
	}
	defer closer.Close()
	s, _ := LoadSession(fsys, "t")
	if s.Parties[0].FullName != "Ralf Muster" || s.Parties[0].Image != "images/DL4DAE.jpg" {
		t.Fatalf("package not enriched: %+v", s.Parties[0])
	}
	if b, _ := fs.ReadFile(fsys, mimeEntry); string(b) != MimeType {
		t.Fatal("mimetype lost")
	}
}

func TestPartyCalls(t *testing.T) {
	cases := map[string]string{"DK0BO": "DK0BO", "DB6NL / DB4LL / DC4QD": "DB6NL,DB4LL,DC4QD", "DL0WA + DL6YJB": "DL0WA,DL6YJB", "Rauschen": ""}
	for in, want := range cases {
		if got := strings.Join(partyCalls(Party{Call: in}), ","); got != want {
			t.Errorf("%q: got %q want %q", in, got, want)
		}
	}
}
