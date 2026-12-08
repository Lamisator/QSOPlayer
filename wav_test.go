package main

import (
	"os"
	"testing"
)

func TestWavInfoIcom(t *testing.T) {
	f, err := os.Open("testdata/icom-ic9700.wav")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	m, err := wavInfo(f, 40)
	if err != nil {
		t.Fatal(err)
	}
	if m.Frequency != 432_224_500 || m.Mode != "USB" || m.Direction != "rx" {
		t.Fatalf("got %d %q %q", m.Frequency, m.Mode, m.Direction)
	}
	if m.Duration < 0.99 || m.Duration > 1.01 || len(m.Peaks) != 40 {
		t.Fatalf("duration %.2f, %d peaks", m.Duration, len(m.Peaks))
	}
}
