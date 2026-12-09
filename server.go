package main

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"
)

//go:embed web
var webFS embed.FS

type server struct {
	lib      *Library
	readOnly bool
}

func newHandler(lib *Library, readOnly bool) http.Handler {
	s := &server{lib: lib, readOnly: readOnly}
	static, _ := fs.Sub(webFS, "web")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/sessions", s.listSessions)
	mux.HandleFunc("GET /api/info", s.info)
	mux.HandleFunc("GET /api/sessions/{id}", s.getSession)
	mux.HandleFunc("GET /api/sessions/{id}/package", s.download)
	mux.HandleFunc("POST /api/sessions", s.upload)
	mux.HandleFunc("POST /api/sessions/{id}/qrz", s.enrich)
	mux.HandleFunc("PUT /api/sessions/{id}/parties/{party}/image", s.partyImage)
	mux.HandleFunc("DELETE /api/sessions/{id}/parties/{party}/image", s.partyImage)
	mux.HandleFunc("GET /media/{id}/{path...}", s.media)
	mux.Handle("GET /", http.FileServerFS(static))
	return securityHeaders(logRequests(mux))
}

func (s *server) listSessions(w http.ResponseWriter, r *http.Request) {
	list, err := s.lib.List()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if list == nil {
		list = []Summary{}
	}
	writeJSON(w, list)
}

func (s *server) getSession(w http.ResponseWriter, r *http.Request) {
	sess, _, err := s.lib.Get(r.PathValue("id"))
	if errors.Is(err, fs.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusUnprocessableEntity)
		return
	}
	writeJSON(w, sess)
}

func (s *server) info(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]any{"version": version, "readOnly": s.readOnly, "mimeType": MimeType, "extension": PackageExt})
}

// download streams the session as one .qsop file, whether it is stored as a folder or a package.
func (s *server) download(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	_, fsys, err := s.lib.Get(id)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", MimeType)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s%s"`, id, PackageExt))
	if _, err := WritePackage(w, fsys); err != nil {
		log.Printf("download %s: %v", id, err)
	}
}

// upload adds a .qsop package to the library. The body is the raw file; the name comes from ?name=.
// A custom header is required so that other web sites cannot post here (it forces a CORS preflight,
// which this server never answers).
func (s *server) upload(w http.ResponseWriter, r *http.Request) {
	if s.readOnly {
		http.Error(w, "this player is read-only", http.StatusForbidden)
		return
	}
	if r.Header.Get("X-QSOPlayer") != "1" || !sameOrigin(r) {
		http.Error(w, "cross-site upload refused", http.StatusForbidden)
		return
	}
	name := r.URL.Query().Get("name")
	if !strings.EqualFold(path.Ext(name), PackageExt) {
		http.Error(w, "only "+PackageExt+" files can be opened", http.StatusBadRequest)
		return
	}
	id, probs, err := s.lib.Import(name, r.Body, r.URL.Query().Get("replace") == "1")
	msgs := []string{}
	for _, p := range probs {
		msgs = append(msgs, p.String())
	}
	switch {
	case errors.Is(err, ErrExists):
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusConflict)
		writeJSON(w, map[string]any{"id": id, "error": err.Error()})
	case err != nil:
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusUnprocessableEntity)
		writeJSON(w, map[string]any{"id": id, "error": err.Error(), "problems": msgs})
	default:
		log.Printf("imported %s", id)
		writeJSON(w, map[string]any{"id": id, "problems": msgs})
	}
}

// enrich fetches QRZ pictures and names for a session with a login that is used once and not stored.
// This runs in the local app, i.e. on the user's own device.
func (s *server) enrich(w http.ResponseWriter, r *http.Request) {
	if s.readOnly {
		http.Error(w, "this player is read-only", http.StatusForbidden)
		return
	}
	if r.Header.Get("X-QSOPlayer") != "1" || !sameOrigin(r) {
		http.Error(w, "cross-site request refused", http.StatusForbidden)
		return
	}
	var req struct {
		User     string `json:"user"`
		Password string `json:"password"`
		Force    bool   `json:"force"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req); err != nil || req.User == "" || req.Password == "" {
		http.Error(w, "QRZ user and password needed", http.StatusBadRequest)
		return
	}
	path, err := s.lib.Path(r.PathValue("id"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	var log strings.Builder
	stats, err := enrichPath(path, req.User, req.Password, qrzOptions{Force: req.Force, Images: true, Names: true}, &log)
	res := map[string]any{"log": log.String(), "stats": stats}
	if err != nil {
		res["error"] = err.Error()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
	}
	writeJSON(w, res)
}

// partyImage sets (PUT, body = picture) or removes (DELETE) the picture of a station.
func (s *server) partyImage(w http.ResponseWriter, r *http.Request) {
	if s.readOnly {
		http.Error(w, "this player is read-only", http.StatusForbidden)
		return
	}
	if r.Header.Get("X-QSOPlayer") != "1" || !sameOrigin(r) {
		http.Error(w, "cross-site request refused", http.StatusForbidden)
		return
	}
	p, err := s.lib.Path(r.PathValue("id"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	var data []byte
	if r.Method == http.MethodPut {
		if data, err = io.ReadAll(io.LimitReader(r.Body, maxImageUpload+1)); err != nil || len(data) == 0 || len(data) > maxImageUpload {
			http.Error(w, "picture missing or larger than 15 MB", http.StatusBadRequest)
			return
		}
	}
	if err := modifySession(p, func(dir string) error { return setPartyImage(dir, r.PathValue("party"), data) }); err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusUnprocessableEntity)
		writeJSON(w, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func sameOrigin(r *http.Request) bool {
	o := r.Header.Get("Origin")
	if o == "" {
		return true
	}
	u, err := url.Parse(o)
	return err == nil && u.Host == r.Host
}

func (s *server) media(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("path")
	if !fs.ValidPath(name) || !(strings.HasPrefix(name, "audio/") || strings.HasPrefix(name, "images/")) {
		http.NotFound(w, r)
		return
	}
	_, fsys, err := s.lib.Get(r.PathValue("id"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	rs, mod, done, err := openSeekable(fsys, name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer done()
	w.Header().Set("Cache-Control", "private, max-age=3600")
	http.ServeContent(w, r, path.Base(name), mod, rs)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	enc.Encode(v)
}

func securityHeaders(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hd := w.Header()
		hd.Set("X-Content-Type-Options", "nosniff")
		hd.Set("Referrer-Policy", "no-referrer")
		hd.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		h.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (s *statusWriter) WriteHeader(c int) { s.code = c; s.ResponseWriter.WriteHeader(c) }

func logRequests(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: 200}
		h.ServeHTTP(sw, r)
		if sw.code >= 400 || strings.HasPrefix(r.URL.Path, "/api/") {
			log.Printf("%s %s %d %s", r.Method, r.URL.Path, sw.code, time.Since(start).Round(time.Millisecond))
		}
	})
}
