package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

func init() {
	// so the local server sends the right type for compressed audio
	mime.AddExtensionType(".opus", "audio/ogg")
	mime.AddExtensionType(".m4a", "audio/mp4")
}

// codecs for pack -compress: ffmpeg arguments and file extension. Speech from a radio needs little:
// mono, voice-tuned Opus or AAC.
var codecs = map[string]struct {
	ext  string
	args func(bitrate string) []string
}{
	"opus": {".opus", func(b string) []string {
		return []string{"-c:a", "libopus", "-b:a", b, "-application", "voip", "-ac", "1"}
	}},
	"m4a": {".m4a", func(b string) []string {
		return []string{"-c:a", "aac", "-b:a", b, "-ac", "1", "-movflags", "+faststart"}
	}},
}

// compressSession writes a copy of the session in fsys to dir with every WAV re-encoded by ffmpeg.
// session.json gets duration, waveform and rig data from the WAVs first (annotatedSession), so nothing
// that QSOPlayer reads from WAV files is lost, and the audio paths are changed to the new files.
func compressSession(fsys fs.FS, dir, codec, bitrate, ffmpeg string, out io.Writer) error {
	c, ok := codecs[codec]
	if !ok {
		return fmt.Errorf("unknown codec %q (opus or m4a)", codec)
	}
	if _, err := exec.LookPath(ffmpeg); err != nil {
		return fmt.Errorf("ffmpeg not found (%s) – install it or pass -ffmpeg PATH", ffmpeg)
	}
	js, err := annotatedSession(fsys)
	if err != nil {
		return err
	}
	var doc sessionDoc
	if err := json.Unmarshal(js, &doc); err != nil {
		return err
	}
	var txs []Transmission
	if err := json.Unmarshal(doc.Transmissions, &txs); err != nil {
		return err
	}

	// re-encode every WAV once (several transmissions may share a file)
	jobs := map[string]string{} // old path -> new path
	for _, t := range txs {
		if t.Audio != "" && strings.EqualFold(path.Ext(t.Audio), ".wav") {
			jobs[t.Audio] = strings.TrimSuffix(t.Audio, path.Ext(t.Audio)) + c.ext
		}
	}
	tmp, err := os.MkdirTemp(dir, ".wav-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	type job struct{ from, to string }
	ch := make(chan job)
	var mu sync.Mutex
	var firstErr error
	done := 0
	var wg sync.WaitGroup
	for range max(1, runtime.NumCPU()) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range ch {
				err := encode(fsys, j.from, filepath.Join(dir, filepath.FromSlash(j.to)), tmp, ffmpeg, c.args(bitrate))
				mu.Lock()
				done++
				if err != nil && firstErr == nil {
					firstErr = fmt.Errorf("%s: %w", j.from, err)
				}
				if done%50 == 0 || done == len(jobs) {
					fmt.Fprintf(out, "  %d/%d encoded\n", done, len(jobs))
				}
				mu.Unlock()
			}
		}()
	}
	for from, to := range jobs {
		ch <- job{from, to}
	}
	close(ch)
	wg.Wait()
	if firstErr != nil {
		return firstErr
	}

	for i := range txs {
		if to, ok := jobs[txs[i].Audio]; ok {
			txs[i].Audio = to
		}
	}
	if doc.Transmissions, err = json.Marshal(txs); err != nil {
		return err
	}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", " ")
	if err := enc.Encode(doc); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, SessionFile), buf.Bytes(), 0o644); err != nil {
		return err
	}
	// pictures and everything else that is not converted audio come along unchanged
	return fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || p == SessionFile || !packaged(p) {
			return err
		}
		if _, converted := jobs[p]; converted {
			return nil
		}
		return copyOut(fsys, p, filepath.Join(dir, filepath.FromSlash(p)))
	})
}

// encode runs ffmpeg on one file (via a temp copy, because fsys may be a zip).
func encode(fsys fs.FS, from, to, tmp, ffmpeg string, args []string) error {
	src := filepath.Join(tmp, strings.ReplaceAll(from, "/", "_"))
	if err := copyOut(fsys, from, src); err != nil {
		return err
	}
	defer os.Remove(src)
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	cmd := exec.Command(ffmpeg, append(append([]string{"-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", src}, args...), "-map_metadata", "-1", to)...)
	if msg, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg: %v: %s", err, strings.TrimSpace(string(msg)))
	}
	return nil
}

func copyOut(fsys fs.FS, from, to string) error {
	src, err := fsys.Open(from)
	if err != nil {
		return err
	}
	defer src.Close()
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	f, err := os.Create(to)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, src)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	return err
}
