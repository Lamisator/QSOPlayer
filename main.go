// QSOPlayer plays back recorded amateur radio QSOs as a WhatsApp-style chat or as a phone-call view.
package main

import (
	"archive/zip"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

var version = "0.1.0"

func usage() {
	fmt.Fprintf(os.Stderr, `QSOPlayer %s – QSO-Mitschnitte als Chat oder Anruf abspielen

Usage:
  qsoplayer serve    [-lib DIR] [-addr HOST:PORT] [-open]   start the web player (default command)
  qsoplayer validate PATH...                                check session folders or .qsop packages
  qsoplayer pack     DIR [OUT.qsop]                         zip a session folder into a package
  qsoplayer version

A library is a folder that contains session folders (with session.json) and/or .qsop packages.
The format is described in FORMAT.md.
`, version)
}

func main() {
	log.SetFlags(log.Ltime)
	args := os.Args[1:]
	cmd := "serve"
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		cmd, args = args[0], args[1:]
	}
	var err error
	switch cmd {
	case "serve":
		err = cmdServe(args)
	case "validate":
		err = cmdValidate(args)
	case "pack":
		err = cmdPack(args)
	case "version":
		fmt.Println(version)
	case "help", "-h", "--help":
		usage()
	default:
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "qsoplayer:", err)
		os.Exit(1)
	}
}

func cmdServe(args []string) error {
	fl := flag.NewFlagSet("serve", flag.ExitOnError)
	libDir := fl.String("lib", envOr("QSOPLAYER_LIB", "."), "library folder (env QSOPLAYER_LIB)")
	addr := fl.String("addr", envOr("QSOPLAYER_ADDR", "127.0.0.1:8737"), "listen address (env QSOPLAYER_ADDR)")
	open := fl.Bool("open", false, "open the player in the default browser")
	fl.Usage = usage
	fl.Parse(args)

	abs, err := filepath.Abs(*libDir)
	if err != nil {
		return err
	}
	lib := NewLibrary(abs)
	list, err := lib.List()
	if err != nil {
		return fmt.Errorf("library %s: %w", abs, err)
	}
	log.Printf("library %s: %d session(s)", abs, len(list))

	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	host, port, _ := net.SplitHostPort(ln.Addr().String())
	if host == "" || host == "::" || host == "0.0.0.0" {
		host = "localhost"
		log.Printf("WARNING: listening on all interfaces – the player has no login, anybody on the network can listen in")
	}
	link := "http://" + net.JoinHostPort(host, port) + "/"
	log.Printf("QSOPlayer %s on %s", version, link)

	srv := &http.Server{Handler: newHandler(lib), ReadHeaderTimeout: 10 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		srv.Shutdown(sctx)
	}()
	if *open {
		go openBrowser(link)
	}
	if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func cmdValidate(args []string) error {
	if len(args) == 0 {
		return errors.New("validate: give at least one session folder or .qsop package")
	}
	bad := 0
	for _, p := range args {
		fsys, closer, err := OpenSessionFS(p)
		if err != nil {
			fmt.Printf("%s: %v\n", p, err)
			bad++
			continue
		}
		s, probs := LoadSession(fsys, sessionID(filepath.Base(p)))
		for _, pr := range probs {
			fmt.Printf("%s: %s\n", p, pr)
		}
		if s == nil {
			bad++
		} else {
			enrich(s, fsys)
			var dur float64
			noAudio := 0
			for _, t := range s.Transmissions {
				dur += t.Duration
				if t.Audio == "" {
					noAudio++
				}
			}
			fmt.Printf("%s: OK – %q, %d parties, %d QSOs, %d transmissions (%d without audio), %s audio\n",
				p, s.Title, len(s.Parties), len(s.QSOs), len(s.Transmissions), noAudio, time.Duration(dur*float64(time.Second)).Round(time.Second))
		}
		if closer != nil {
			closer.Close()
		}
	}
	if bad > 0 {
		return fmt.Errorf("%d of %d invalid", bad, len(args))
	}
	return nil
}

func cmdPack(args []string) error {
	if len(args) < 1 || len(args) > 2 {
		return errors.New("pack: usage: qsoplayer pack DIR [OUT.qsop]")
	}
	dir := filepath.Clean(args[0])
	out := strings.TrimSuffix(dir, string(filepath.Separator)) + PackageExt
	if len(args) == 2 {
		out = args[1]
	}
	if s, probs := LoadSession(os.DirFS(dir), sessionID(filepath.Base(dir))); s == nil {
		for _, p := range probs {
			fmt.Println(p)
		}
		return errors.New("pack: session is invalid")
	}
	f, err := os.Create(out)
	if err != nil {
		return err
	}
	zw := zip.NewWriter(f)
	n := 0
	err = fs.WalkDir(os.DirFS(dir), ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		if p != SessionFile && !strings.HasPrefix(p, "audio/") && !strings.HasPrefix(p, "images/") {
			return nil
		}
		hdr := &zip.FileHeader{Name: p, Method: zip.Deflate}
		if info, err := d.Info(); err == nil {
			hdr.Modified = info.ModTime()
		}
		// audio is already dense; storing keeps packages seekable and fast
		if strings.HasPrefix(p, "audio/") {
			hdr.Method = zip.Store
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		src, err := os.Open(filepath.Join(dir, p))
		if err != nil {
			return err
		}
		defer src.Close()
		n++
		_, err = io.Copy(w, src)
		return err
	})
	if err == nil {
		err = zw.Close()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(out)
		return err
	}
	st, _ := os.Stat(out)
	fmt.Printf("%s: %d files, %.1f MB\n", out, n, float64(st.Size())/1e6)
	return nil
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func openBrowser(u string) {
	time.Sleep(300 * time.Millisecond)
	var c *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		c = exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	case "darwin":
		c = exec.Command("open", u)
	default:
		c = exec.Command("xdg-open", u)
	}
	if err := c.Start(); err != nil {
		log.Printf("could not open a browser: %v", err)
	}
}
