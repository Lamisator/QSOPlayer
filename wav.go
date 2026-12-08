package main

import (
	"encoding/binary"
	"errors"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// WavMeta is what a WAV file tells about itself: length, waveform and – for Icom voice
// recorder files – the radio's frequency, mode and TX/RX state.
type WavMeta struct {
	Duration  float64
	Peaks     []int
	Frequency int64  // Hz, 0 = unknown
	Mode      string // e.g. USB, FM
	Direction string // tx | rx
}

// wavInfo reads a RIFF/WAVE PCM file and returns its length, n RMS peaks scaled to 0..100
// and, if present, the Icom recorder data from the LIST/INFO chunk.
func wavInfo(r io.Reader, n int) (WavMeta, error) {
	var m WavMeta
	b, err := io.ReadAll(io.LimitReader(r, 1<<30))
	if err != nil {
		return m, err
	}
	if len(b) < 12 || string(b[0:4]) != "RIFF" || string(b[8:12]) != "WAVE" {
		return m, errors.New("not a RIFF/WAVE file")
	}
	var channels, bits, format uint16
	var rate uint32
	var data []byte
	for i := 12; i+8 <= len(b); {
		size := int(binary.LittleEndian.Uint32(b[i+4 : i+8]))
		body := b[i+8:]
		if size < len(body) {
			body = body[:size]
		}
		switch string(b[i : i+4]) {
		case "fmt ":
			if len(body) < 16 {
				return m, errors.New("bad fmt chunk")
			}
			format = binary.LittleEndian.Uint16(body[0:2])
			channels = binary.LittleEndian.Uint16(body[2:4])
			rate = binary.LittleEndian.Uint32(body[4:8])
			bits = binary.LittleEndian.Uint16(body[14:16])
		case "data":
			data = body
		case "LIST":
			m.Frequency, m.Mode, m.Direction = icomInfo(body)
		}
		i += 8 + size + size%2
	}
	if data == nil {
		return m, errors.New("no data chunk")
	}
	if format != 1 && format != 0xFFFE || channels == 0 || rate == 0 || (bits != 8 && bits != 16) {
		return m, errors.New("only 8/16-bit PCM WAV is supported")
	}
	m.Duration, m.Peaks, err = pcmPeaks(data, int(channels), int(bits), int(rate), n)
	return m, err
}

// icomRe matches the INAM text of IC-9700/IC-705/… voice recorder files, e.g.
// "IC-9700 Voice Recorder Data   144.233.00 USB    ----.---.-- ------ -- TX 2026-12-08 18:00:43".
var icomRe = regexp.MustCompile(`IC-\S+ Voice Recorder Data\s+(\d+)\.(\d{3})\.(\d{2})\s+(\S+)\s+\S+\s+\S+\s+\S+\s+(TX|RX)\b`)

// icomInfo extracts frequency (Hz), mode and direction from a LIST/INFO chunk body.
func icomInfo(list []byte) (int64, string, string) {
	if len(list) < 4 || string(list[0:4]) != "INFO" {
		return 0, "", ""
	}
	for i := 4; i+8 <= len(list); {
		size := int(binary.LittleEndian.Uint32(list[i+4 : i+8]))
		end := i + 8 + size
		if end > len(list) {
			end = len(list)
		}
		if string(list[i:i+4]) == "INAM" {
			if g := icomRe.FindStringSubmatch(string(list[i+8 : end])); g != nil {
				mhz, _ := strconv.ParseInt(g[1], 10, 64)
				khz, _ := strconv.ParseInt(g[2], 10, 64)
				ten, _ := strconv.ParseInt(g[3], 10, 64) // tens of Hz
				return mhz*1_000_000 + khz*1_000 + ten*10, strings.ToUpper(g[4]), strings.ToLower(g[5])
			}
		}
		i += 8 + size + size%2
	}
	return 0, "", ""
}

func pcmPeaks(data []byte, channels, bits, rate, n int) (float64, []int, error) {
	bps := bits / 8
	frames := len(data) / (bps * channels)
	dur := float64(frames) / float64(rate)
	peaks := make([]int, n)
	if frames == 0 {
		return dur, peaks, nil
	}
	rms := make([]float64, n)
	var max float64
	for i := 0; i < n; i++ {
		a, b := i*frames/n, (i+1)*frames/n
		if b <= a {
			b = a + 1
		}
		if b > frames {
			b = frames
		}
		var sum float64
		for f := a; f < b; f++ {
			off := f * bps * channels // first channel is enough for a waveform
			var v float64
			if bps == 2 {
				v = float64(int16(binary.LittleEndian.Uint16(data[off:])))
			} else {
				v = float64(int(data[off])-128) * 256
			}
			sum += v * v
		}
		rms[i] = math.Sqrt(sum / float64(b-a))
		if rms[i] > max {
			max = rms[i]
		}
	}
	for i := range rms {
		if max > 0 {
			peaks[i] = int(rms[i] / max * 100)
		}
	}
	return dur, peaks, nil
}
