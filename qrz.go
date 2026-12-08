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
		Call     string `xml:"call"`
		Fname    string `xml:"fname"`
		Name     string `xml:"name"`
		Nickname string `xml:"nickname"`
		Image    string `xml:"image"`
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

// qrzCall is what we use from a QRZ record.
type qrzCall struct {
	Call, First, Full, Image string
}

// lookup returns the QRZ record of a call (nil if QRZ does not know it).
func (c *qrzClient) lookup(call string) (*qrzCall, error) {
	for attempt := 0; attempt < 2; attempt++ {
		r, err := c.get(url.Values{"s": {c.key}, "callsign": {call}})
		if err != nil {
			return nil, err
		}
		e := strings.TrimSpace(r.Session.Error)
		switch {
		case r.Session.Key == "" || strings.Contains(e, "Session Timeout") || strings.Contains(e, "Invalid session key"):
			if err := c.login(); err != nil {
				return nil, err
			}
			continue
		case strings.HasPrefix(e, "Not found"):
			return nil, nil
		case e != "":
			return nil, errors.New(e)
		}
		cs := r.Callsign
		// fix ALL-CAPS records only, so club names like "DARC OV Bochum" keep their abbreviations
		fname, last := strings.Join(strings.Fields(cs.Fname), " "), strings.Join(strings.Fields(cs.Name), " ")
		if whole := fname + last; whole != "" && whole == strings.ToUpper(whole) {
			fname, last = niceCase(fname), niceCase(last)
		}
		first := niceCase(cs.Nickname)
		if first == "" {
			first = fname
		}
		return &qrzCall{Call: call, First: first, Full: strings.TrimSpace(fname + " " + last), Image: strings.TrimSpace(cs.Image)}, nil
	}
	return nil, errors.New("QRZ session keeps expiring")
}

// isClub recognizes club and special-event stations: German club calls have the digit 0
// (DL0WA, DF0WN, DK0BO), and QRZ names them "Club …".
func isClub(r *qrzCall) bool {
	if m := clubCallRe.FindString(r.Call); m != "" {
		return true
	}
	return strings.Contains(strings.ToLower(r.First), "club")
}

var clubCallRe = regexp.MustCompile(`^D[A-R]0[A-Z]`)

// niceCase turns "HANS-JÜRGEN" into "Hans-Jürgen"; names that are not all upper case stay as they are.
func niceCase(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if s == "" || s != strings.ToUpper(s) {
		return s
	}
	out := []rune(strings.ToLower(s))
	for i, r := range out {
		if i == 0 || strings.ContainsRune(" -'.", out[i-1]) {
			out[i] = []rune(strings.ToUpper(string(r)))[0]
		}
	}
	return string(out)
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

func cmdQRZ(args []string) error {
	fl := flag.NewFlagSet("qrz", flag.ExitOnError)
	home, _ := os.UserHomeDir()
	credFile := fl.String("login", filepath.Join(home, ".config", "qsoplayer", "qrz.env"), "file with QRZ_USER= and QRZ_PASSWORD=")
	force := fl.Bool("force", false, "replace pictures and names that are already there")
	doImages := fl.Bool("images", true, "fetch pictures into images/")
	doNames := fl.Bool("names", true, "fetch names into session.json")
	fl.Usage = func() {
		fmt.Fprintln(os.Stderr, "usage: qsoplayer qrz [-force] [-images=false] [-names=false] [-login FILE] SESSION-FOLDER\n\n"+
			"Looks up every party on QRZ.com (needs a QRZ XML subscription): the picture goes to images/<party id>.jpg,\n"+
			"the name to session.json (name = name used on air, fullName = first and last name).")
		fl.PrintDefaults()
	}
	fl.Parse(args)
	if fl.NArg() != 1 {
		fl.Usage()
		os.Exit(2)
	}
	dir := fl.Arg(0)
	if st, err := os.Stat(dir); err != nil || !st.IsDir() {
		return errors.New("qrz: give a session folder (unpacked); pack it afterwards with qsoplayer pack")
	}
	s, probs := LoadSession(os.DirFS(dir), sessionID(filepath.Base(dir)))
	if s == nil {
		for _, p := range probs {
			fmt.Println(p)
		}
		return errors.New("qrz: session is invalid")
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
		fmt.Fprintln(os.Stderr, "warning: QRZ reports no XML subscription – pictures and names are usually not included")
	} else {
		fmt.Printf("QRZ login OK (subscription until %s)\n", c.subExp)
	}
	if err := os.MkdirAll(filepath.Join(dir, "images"), 0o755); err != nil {
		return err
	}

	cache := map[string]*qrzCall{}
	look := func(id, call string) *qrzCall {
		if r, ok := cache[call]; ok {
			return r
		}
		r, err := c.lookup(call)
		if err != nil {
			fmt.Printf("%-26s %s: %v\n", id, call, err)
		}
		cache[call] = r
		time.Sleep(250 * time.Millisecond) // be gentle with the API
		return r
	}

	credits := readCredits(filepath.Join(dir, creditsFile))
	names := map[string][2]string{} // party id -> name, fullName
	stats := map[string]int{}
	for _, p := range s.Parties {
		calls := partyCalls(p)
		if len(calls) == 0 || p.Kind == "noise" || p.Kind == "monitor" {
			continue
		}
		wantNames := *doNames && (*force || p.Name == "" || p.FullName == "")
		wantImage := *doImages && (*force || p.Image == "")
		if !wantNames && !wantImage {
			stats["unchanged"]++
			continue
		}
		var recs []*qrzCall
		for _, call := range calls {
			if !wantNames && len(recs) > 0 && recs[len(recs)-1].Image != "" {
				break // only the picture is needed and we have one
			}
			if r := look(p.ID, call); r != nil {
				recs = append(recs, r)
			}
		}
		var line []string

		if wantNames {
			var firsts, fulls []string
			for _, r := range recs {
				// in a group, a club station has no first name worth showing ("Club Station")
				if r.First != "" && !(len(calls) > 1 && isClub(r)) {
					firsts = append(firsts, r.First)
				}
				if r.Full != "" {
					if len(calls) > 1 {
						fulls = append(fulls, r.Full+" ("+r.Call+")")
					} else {
						fulls = append(fulls, r.Full)
					}
				}
			}
			name, full := p.Name, p.FullName
			// names heard on air and labels like "CQ-Ruf" are kept unless -force
			if (name == "" || *force) && p.Kind != "recording" && len(firsts) > 0 {
				name = strings.Join(firsts, ", ")
			}
			if (full == "" || *force) && len(fulls) > 0 {
				full = strings.Join(fulls, ", ")
			}
			switch {
			case name != p.Name || full != p.FullName:
				names[p.ID] = [2]string{name, full}
				line = append(line, fmt.Sprintf("name %q, full name %q", name, full))
				stats["names"]++
			case len(fulls) == 0:
				line = append(line, "no name")
				stats["no name"]++
			}
		}

		if wantImage {
			done := false
			for _, r := range recs {
				if r.Image == "" {
					continue
				}
				jpg, err := c.fetchImage(r.Image)
				if err != nil {
					fmt.Printf("%-26s %s: %v\n", p.ID, r.Call, err)
					continue
				}
				file := strings.NewReplacer("/", "_", " ", "_").Replace(p.ID) + ".jpg"
				if err := os.WriteFile(filepath.Join(dir, "images", file), jpg, 0o644); err != nil {
					return err
				}
				credits[file] = fmt.Sprintf("%s – picture of %s from https://www.qrz.com/db/%s (%s)", file, r.Call, r.Call, time.Now().Format("2006-01-02"))
				line = append(line, fmt.Sprintf("picture of %s (%d KB)", r.Call, len(jpg)/1024))
				stats["pictures"]++
				done = true
				break
			}
			if !done {
				line = append(line, "no picture")
				stats["no picture"]++
			}
		}
		if len(line) == 0 {
			line = append(line, "nothing new")
		}
		fmt.Printf("%-26s %s\n", p.ID, strings.Join(line, "; "))
	}

	if len(names) > 0 {
		if err := updateParties(dir, func(p *Party) {
			if n, ok := names[p.ID]; ok {
				p.Name, p.FullName = n[0], n[1]
			}
		}); err != nil {
			return err
		}
		credits["names"] = "names – first and last names of the parties from https://www.qrz.com (" + time.Now().Format("2006-01-02") + ")"
	}
	if err := writeCredits(filepath.Join(dir, creditsFile), credits); err != nil {
		return err
	}
	fmt.Printf("%d names and %d pictures written; %d without name and %d without picture on QRZ; %d unchanged (-force refetches)\n",
		stats["names"], stats["pictures"], stats["no name"], stats["no picture"], stats["unchanged"])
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
	b.WriteString("# Sources of the party pictures and names. Pictures belong to their owners; fetched via the QRZ.com XML API.\n")
	for _, k := range keys {
		b.WriteString(m[k] + "\n")
	}
	return os.WriteFile(p, []byte(b.String()), 0o644)
}
