package main

import (
	"bufio"
	"bytes"
	"encoding/xml"
	"errors"
	"flag"
	"fmt"
	"image"
	"image/color"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// QRZ XML Logbook Data API; pictures are only included for subscribers.
var qrzURL = envOr("QRZ_XML_URL", "https://xmldata.qrz.com/xml/current/")

const (
	qrzAgent     = "qsoplayer"
	imageMaxSide = 640
	imageMaxSize = 15 << 20
	creditsFile  = "images/SOURCES.txt"
)

type qrzResponse struct {
	Callsign struct {
		Call  string `xml:"call"`
		Fname string `xml:"fname"`
		Name  string `xml:"name"`
		Image string `xml:"image"`
	} `xml:"Callsign"`
	Session struct {
		Key    string `xml:"Key"`
		Error  string `xml:"Error"`
		SubExp string `xml:"SubExp"`
	} `xml:"Session"`
}

type qrzClient struct {
	user, pass, key string
	http            *http.Client
	subExp          string
}

func (c *qrzClient) get(params url.Values) (*qrzResponse, error) {
	params.Set("agent", qrzAgent+"-"+version)
	req, _ := http.NewRequest("GET", qrzURL+"?"+params.Encode(), nil)
	req.Header.Set("User-Agent", qrzAgent+"/"+version)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var r qrzResponse
	if err := xml.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&r); err != nil {
		return nil, fmt.Errorf("QRZ answer: %w", err)
	}
	return &r, nil
}

func (c *qrzClient) login() error {
	r, err := c.get(url.Values{"username": {c.user}, "password": {c.pass}})
	if err != nil {
		return err
	}
	if r.Session.Key == "" {
		return fmt.Errorf("QRZ login failed: %s", strings.TrimSpace(r.Session.Error))
	}
	c.key, c.subExp = r.Session.Key, r.Session.SubExp
	return nil
}

// lookup returns the picture URL of a call ("" if there is none).
func (c *qrzClient) lookup(call string) (string, error) {
	for attempt := 0; attempt < 2; attempt++ {
		r, err := c.get(url.Values{"s": {c.key}, "callsign": {call}})
		if err != nil {
			return "", err
		}
		e := strings.TrimSpace(r.Session.Error)
		switch {
		case r.Session.Key == "" || strings.Contains(e, "Session Timeout") || strings.Contains(e, "Invalid session key"):
			if err := c.login(); err != nil {
				return "", err
			}
			continue
		case strings.HasPrefix(e, "Not found"):
			return "", nil
		case e != "":
			return "", errors.New(e)
		}
		return strings.TrimSpace(r.Callsign.Image), nil
	}
	return "", errors.New("QRZ session keeps expiring")
}

// fetchImage downloads a picture and returns it as a JPEG no larger than imageMaxSide.
func (c *qrzClient) fetchImage(u string) ([]byte, error) {
	req, err := http.NewRequest("GET", u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", qrzAgent+"/"+version)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, imageMaxSize+1))
	if err != nil {
		return nil, err
	}
	if len(data) > imageMaxSize {
		return nil, errors.New("picture larger than 15 MB")
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("picture: %w", err)
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, shrink(img, imageMaxSide), &jpeg.Options{Quality: 85}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// shrink scales img down (box filter) so that its longer side is at most max pixels.
func shrink(img image.Image, max int) image.Image {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= max && h <= max {
		return img
	}
	nw, nh := max, h*max/w
	if h > w {
		nw, nh = w*max/h, max
	}
	if nw < 1 {
		nw = 1
	}
	if nh < 1 {
		nh = 1
	}
	dst := image.NewRGBA(image.Rect(0, 0, nw, nh))
	for y := 0; y < nh; y++ {
		y0, y1 := b.Min.Y+y*h/nh, b.Min.Y+(y+1)*h/nh
		if y1 <= y0 {
			y1 = y0 + 1
		}
		for x := 0; x < nw; x++ {
			x0, x1 := b.Min.X+x*w/nw, b.Min.X+(x+1)*w/nw
			if x1 <= x0 {
				x1 = x0 + 1
			}
			var r, g, bl, n uint64
			for yy := y0; yy < y1; yy++ {
				for xx := x0; xx < x1; xx++ {
					cr, cg, cb, _ := img.At(xx, yy).RGBA()
					r, g, bl, n = r+uint64(cr), g+uint64(cg), bl+uint64(cb), n+1
				}
			}
			dst.Set(x, y, color.RGBA{uint8(r / n >> 8), uint8(g / n >> 8), uint8(bl / n >> 8), 255})
		}
	}
	return dst
}

var callRe = regexp.MustCompile(`^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,4}[A-Z]$`)

// partyCalls returns the plain callsigns of a party, e.g. "DB6NL / DB4LL / DC4QD" -> 3 calls.
func partyCalls(p Party) []string {
	src := p.Call
	if src == "" {
		src = p.ID
	}
	var out []string
	for _, f := range strings.FieldsFunc(strings.ToUpper(src), func(r rune) bool { return r == '/' || r == '+' || r == ' ' || r == ',' }) {
		if callRe.MatchString(f) {
			out = append(out, f)
		}
	}
	return out
}

// readCredentials takes QRZ_USER/QRZ_PASSWORD from the environment or from a KEY=value file.
func readCredentials(file string) (string, string, error) {
	user, pass := os.Getenv("QRZ_USER"), os.Getenv("QRZ_PASSWORD")
	if user != "" && pass != "" {
		return user, pass, nil
	}
	f, err := os.Open(file)
	if err != nil {
		return "", "", fmt.Errorf("no QRZ login: set QRZ_USER/QRZ_PASSWORD or create %s (%v)", file, err)
	}
	defer f.Close()
	if st, err := f.Stat(); err == nil && st.Mode().Perm()&0o077 != 0 {
		fmt.Fprintf(os.Stderr, "warning: %s is readable by others – chmod 600 it\n", file)
	}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		k, v, ok := strings.Cut(strings.TrimSpace(sc.Text()), "=")
		if !ok || strings.HasPrefix(k, "#") {
			continue
		}
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		switch strings.TrimSpace(k) {
		case "QRZ_USER":
			user = v
		case "QRZ_PASSWORD":
			pass = v
		}
	}
	if user == "" || pass == "" {
		return "", "", fmt.Errorf("%s needs QRZ_USER and QRZ_PASSWORD", file)
	}
	return user, pass, nil
}

func cmdImages(args []string) error {
	fl := flag.NewFlagSet("images", flag.ExitOnError)
	home, _ := os.UserHomeDir()
	credFile := fl.String("login", filepath.Join(home, ".config", "qsoplayer", "qrz.env"), "file with QRZ_USER= and QRZ_PASSWORD=")
	force := fl.Bool("force", false, "fetch again even if a party already has a picture")
	fl.Usage = func() {
		fmt.Fprintln(os.Stderr, "usage: qsoplayer images [-force] [-login FILE] SESSION-FOLDER\n\nFetches the QRZ.com picture of every party into SESSION-FOLDER/images/ (needs a QRZ XML subscription).")
		fl.PrintDefaults()
	}
	fl.Parse(args)
	if fl.NArg() != 1 {
		fl.Usage()
		os.Exit(2)
	}
	dir := fl.Arg(0)
	if st, err := os.Stat(dir); err != nil || !st.IsDir() {
		return errors.New("images: give a session folder (unpacked); pack it afterwards with qsoplayer pack")
	}
	s, probs := LoadSession(os.DirFS(dir), sessionID(filepath.Base(dir)))
	if s == nil {
		for _, p := range probs {
			fmt.Println(p)
		}
		return errors.New("images: session is invalid")
	}
	user, pass, err := readCredentials(*credFile)
	if err != nil {
		return err
	}
	c := &qrzClient{user: user, pass: pass, http: &http.Client{Timeout: 30 * time.Second}}
	if err := c.login(); err != nil {
		return err
	}
	if c.subExp == "" || strings.EqualFold(c.subExp, "non-subscriber") {
		fmt.Fprintln(os.Stderr, "warning: QRZ reports no XML subscription – pictures are usually not included")
	} else {
		fmt.Printf("QRZ login OK (subscription until %s)\n", c.subExp)
	}
	if err := os.MkdirAll(filepath.Join(dir, "images"), 0o755); err != nil {
		return err
	}
	credits := readCredits(filepath.Join(dir, creditsFile))
	got, none, kept := 0, 0, 0
	for _, p := range s.Parties {
		calls := partyCalls(p)
		if len(calls) == 0 || p.Kind == "noise" || p.Kind == "monitor" {
			continue
		}
		if p.Image != "" && !*force {
			kept++
			continue
		}
		done := false
		for _, call := range calls {
			u, err := c.lookup(call)
			if err != nil {
				fmt.Printf("%-24s %s: %v\n", p.ID, call, err)
				continue
			}
			if u == "" {
				continue
			}
			jpg, err := c.fetchImage(u)
			if err != nil {
				fmt.Printf("%-24s %s: %v\n", p.ID, call, err)
				continue
			}
			name := strings.NewReplacer("/", "_", " ", "_").Replace(p.ID) + ".jpg"
			if err := os.WriteFile(filepath.Join(dir, "images", name), jpg, 0o644); err != nil {
				return err
			}
			credits[name] = fmt.Sprintf("%s – picture of %s from https://www.qrz.com/db/%s (%s)", name, call, call, time.Now().Format("2006-01-02"))
			fmt.Printf("%-24s %s: %d KB\n", p.ID, call, len(jpg)/1024)
			got++
			done = true
			break
		}
		if !done {
			fmt.Printf("%-24s no picture on QRZ\n", p.ID)
			none++
		}
		time.Sleep(300 * time.Millisecond) // be gentle with the API
	}
	if err := writeCredits(filepath.Join(dir, creditsFile), credits); err != nil {
		return err
	}
	fmt.Printf("%d pictures fetched, %d parties without picture, %d kept (use -force to refetch)\n", got, none, kept)
	return nil
}

func readCredits(p string) map[string]string {
	m := map[string]string{}
	b, err := os.ReadFile(p)
	if err != nil {
		return m
	}
	for _, line := range strings.Split(string(b), "\n") {
		if name, _, ok := strings.Cut(line, " – "); ok && !strings.HasPrefix(line, "#") {
			m[name] = line
		}
	}
	return m
}

func writeCredits(p string, m map[string]string) error {
	if len(m) == 0 {
		return nil
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteString("# Pictures of the parties. They belong to their owners; fetched via the QRZ.com XML API.\n")
	for _, k := range keys {
		b.WriteString(m[k] + "\n")
	}
	return os.WriteFile(p, []byte(b.String()), 0o644)
}
