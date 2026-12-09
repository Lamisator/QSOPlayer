package main

import (
	"archive/zip"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// MimeType identifies a .qsop package. It is the content of the first zip entry "mimetype",
// stored uncompressed (as in EPUB/ODF), so tools can sniff the type at a fixed offset.
const MimeType = "application/vnd.qsoplayer+zip"

const mimeEntry = "mimetype"

// packaged reports which files of a session belong into a package.
func packaged(p string) bool {
	return p == SessionFile || strings.HasPrefix(p, "audio/") || strings.HasPrefix(p, "images/")
}

// WritePackage writes the session in fsys as a .qsop package to w and returns the number of files.
func WritePackage(w io.Writer, fsys fs.FS) (int, error) {
	zw := zip.NewWriter(w)
	mw, err := zw.CreateHeader(&zip.FileHeader{Name: mimeEntry, Method: zip.Store})
	if err != nil {
		return 0, err
	}
	if _, err := io.WriteString(mw, MimeType); err != nil {
		return 0, err
	}
	n := 0
	add := func(p string, d fs.DirEntry) error {
		hdr := &zip.FileHeader{Name: p, Method: zip.Deflate}
		if info, err := d.Info(); err == nil {
			hdr.Modified = info.ModTime()
		}
		// audio and images are already dense; storing keeps packages fast and seekable
		if !strings.HasSuffix(p, ".json") && !strings.HasSuffix(p, ".svg") {
			hdr.Method = zip.Store
		}
		fw, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		src, err := fsys.Open(p)
		if err != nil {
			return err
		}
		defer src.Close()
		n++
		_, err = io.Copy(fw, src)
		return err
	}
	// session.json first, so streaming readers know what they get before the audio;
	// with durations, waveforms and rig data written in (see annotatedSession)
	st, err := fs.Stat(fsys, SessionFile)
	if err != nil {
		return 0, err
	}
	js, err := annotatedSession(fsys)
	if err != nil {
		return 0, fmt.Errorf("session.json: %w", err)
	}
	sw, err := zw.CreateHeader(&zip.FileHeader{Name: SessionFile, Method: zip.Deflate, Modified: st.ModTime()})
	if err != nil {
		return 0, err
	}
	if _, err := sw.Write(js); err != nil {
		return 0, err
	}
	n++
	err = fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || p == SessionFile || !packaged(p) {
			return err
		}
		return add(p, d)
	})
	if err != nil {
		return n, err
	}
	return n, zw.Close()
}

// checkMime verifies the mimetype entry of a package if it has one (older packages do not).
func checkMime(fsys fs.FS) error {
	b, err := fs.ReadFile(fsys, mimeEntry)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if got := strings.TrimSpace(string(b)); got != MimeType {
		return fmt.Errorf("not a QSOPlayer package (mimetype %q)", got)
	}
	return nil
}

func cmdPack(args []string) error {
	fl := flag.NewFlagSet("pack", flag.ExitOnError)
	compress := fl.String("compress", "", "re-encode WAV audio: opus (smallest) or m4a (AAC, plays everywhere incl. iPhone)")
	bitrate := fl.String("bitrate", "", "audio bitrate for -compress (default 24k for opus, 32k for m4a)")
	ffmpeg := fl.String("ffmpeg", envOr("QSOPLAYER_FFMPEG", "ffmpeg"), "ffmpeg binary for -compress (env QSOPLAYER_FFMPEG)")
	fl.Usage = func() {
		fmt.Fprintln(os.Stderr, "usage: qsoplayer pack [-compress opus|m4a] [-bitrate 24k] SESSION [OUT.qsop]\n\n"+
			"Writes the session as one .qsop file. Durations, waveforms and rig data are written into session.json,\n"+
			"so they survive -compress, which re-encodes all WAV audio with ffmpeg (speech, mono).")
		fl.PrintDefaults()
	}
	fl.Parse(args)
	args = fl.Args()
	if len(args) < 1 || len(args) > 2 {
		fl.Usage()
		os.Exit(2)
	}
	in := filepath.Clean(args[0])
	out := strings.TrimSuffix(strings.TrimSuffix(in, string(filepath.Separator)), PackageExt) + PackageExt
	if len(args) == 2 {
		out = args[1]
	}
	if abs1, _ := filepath.Abs(in); func() bool { abs2, _ := filepath.Abs(out); return abs1 == abs2 }() {
		return errors.New("pack: output would overwrite the input")
	}
	fsys, closer, err := OpenSessionFS(in)
	if err != nil {
		return err
	}
	if closer != nil {
		defer closer.Close()
	}
	if s, probs := LoadSession(fsys, sessionID(filepath.Base(in))); s == nil {
		for _, p := range probs {
			fmt.Println(p)
		}
		return errors.New("pack: session is invalid")
	}
	if *compress != "" {
		if *bitrate == "" {
			*bitrate = map[string]string{"opus": "24k", "m4a": "32k"}[*compress]
		}
		dir, err := os.MkdirTemp(filepath.Dir(out), ".compress-*")
		if err != nil {
			return err
		}
		defer os.RemoveAll(dir)
		fmt.Printf("re-encoding audio as %s %s …\n", *compress, *bitrate)
		if err := compressSession(fsys, dir, *compress, *bitrate, *ffmpeg, os.Stdout); err != nil {
			return err
		}
		fsys = os.DirFS(dir)
	}
	tmp := out + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	n, err := WritePackage(f, fsys)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(tmp, out)
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	st, _ := os.Stat(out)
	fmt.Printf("%s: %d files, %.1f MB\n", out, n, float64(st.Size())/1e6)
	return nil
}
