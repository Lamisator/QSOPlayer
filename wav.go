package main

import (
	"encoding/binary"
	"errors"
	"io"
	"math"
)

// wavInfo reads a RIFF/WAVE PCM file and returns its length in seconds and n RMS peaks scaled to 0..100.
func wavInfo(r io.Reader, n int) (float64, []int, error) {
	var hdr [12]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return 0, nil, err
	}
	if string(hdr[0:4]) != "RIFF" || string(hdr[8:12]) != "WAVE" {
		return 0, nil, errors.New("not a RIFF/WAVE file")
	}
	var channels, bits uint16
	var rate uint32
	var format uint16
	for {
		var ch [8]byte
		if _, err := io.ReadFull(r, ch[:]); err != nil {
			return 0, nil, errors.New("no data chunk")
		}
		size := binary.LittleEndian.Uint32(ch[4:8])
		switch string(ch[0:4]) {
		case "fmt ":
			buf := make([]byte, size)
			if _, err := io.ReadFull(r, buf); err != nil || size < 16 {
				return 0, nil, errors.New("bad fmt chunk")
			}
			format = binary.LittleEndian.Uint16(buf[0:2])
			channels = binary.LittleEndian.Uint16(buf[2:4])
			rate = binary.LittleEndian.Uint32(buf[4:8])
			bits = binary.LittleEndian.Uint16(buf[14:16])
			if size%2 == 1 {
				io.CopyN(io.Discard, r, 1)
			}
		case "data":
			if format != 1 && format != 0xFFFE || channels == 0 || rate == 0 || (bits != 8 && bits != 16) {
				return 0, nil, errors.New("only 8/16-bit PCM WAV is supported")
			}
			data, err := io.ReadAll(io.LimitReader(r, int64(size)))
			if err != nil {
				return 0, nil, err
			}
			return pcmPeaks(data, int(channels), int(bits), int(rate), n)
		default:
			if _, err := io.CopyN(io.Discard, r, int64(size)+int64(size%2)); err != nil {
				return 0, nil, err
			}
		}
	}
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
