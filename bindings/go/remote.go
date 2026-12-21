package mino

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"

	scale "golang.org/x/image/draw"
	"golang.org/x/image/webp"
)

var cardID = regexp.MustCompile("^[A-Za-z0-9_]{1,128}$")

func cached(dir, name, url string, decode func([]byte) error) error {
	file := filepath.Join(dir, name)
	old, err := os.ReadFile(file)
	if err == nil {
		info, e := os.Stat(file)
		if name != "cards.json" || (e == nil && time.Since(info.ModTime()) < 24*time.Hour) {
			return decode(old)
		}
	}
	load := func() ([]byte, error) {
		client := http.Client{Timeout: 30 * time.Second}
		resp, err := client.Get(url)
		if err != nil {
			return nil, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != 200 {
			return nil, fmt.Errorf("%s: %s", url, resp.Status)
		}
		return io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	}
	data, err := load()
	if err != nil {
		if old != nil {
			return decode(old)
		}
		return err
	}
	if err = decode(data); err != nil {
		return fmt.Errorf("%s: %w", url, err)
	}
	tmp, err := os.CreateTemp(dir, ".mino-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	e := tmp.Close()
	if err != nil {
		return err
	}
	if e != nil {
		return e
	}
	return os.Rename(tmp.Name(), file)
}

type record struct {
	ID, Name, Type, Set, Rarity string
	Attack, Health              *int64
	Elite                       bool
	BattlegroundsNormalDbfId    int
	Mechanics                   []string
}

func (p pack) lookup(dir string, cards []Card) error {
	missing := map[string]bool{}
	for _, spec := range cards {
		id, _ := spec["id"].(string)
		if !cardID.MatchString(id) {
			return fmt.Errorf("invalid card ID")
		}
		if _, ok := p.Catalog[id]; !ok {
			missing[id] = true
		}
	}
	if len(missing) == 0 {
		return nil
	}
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	var cfg struct {
		Catalog, Images string
		Keywords        map[string]string
	}
	raw, err := p.read("remote.json")
	if err != nil {
		return err
	}
	if err = json.Unmarshal(raw, &cfg); err != nil {
		return err
	}
	var records []record
	err = cached(dir, "cards.json", cfg.Catalog, func(b []byte) error { return json.Unmarshal(b, &records) })
	if err != nil {
		return err
	}
	for _, r := range records {
		id := r.ID
		if !missing[id] {
			continue
		}
		delete(missing, id)
		kind, suffix := "render", ""
		if r.Set == "BATTLEGROUNDS" {
			kind = "bgs"
		}
		if r.BattlegroundsNormalDbfId > 0 {
			suffix = "_triple"
		}
		c := cardData{ID: id, Name: r.Name, CardAlt: r.Name}
		err = cached(dir, id+".png", cfg.Images+"/"+kind+"/latest/ruRU/512x/"+id+suffix+".png", func(b []byte) error {
			full, e := png.DecodeConfig(bytes.NewReader(b))
			c.CardWidth = full.Width
			c.CardHeight = full.Height
			c.full = b
			return e
		})
		if err != nil {
			return err
		}
		if r.Type == "MINION" && r.Attack != nil && r.Health != nil {
			err = cached(dir, id+".webp", cfg.Images+"/512x/"+id+".webp", func(b []byte) error {
				art, e := webp.Decode(bytes.NewReader(b))
				c.art = art
				return e
			})
			if err != nil {
				return err
			}
			c.Stats = [2]int64{*r.Attack, *r.Health}
			c.BaseStats = c.Stats
			c.CardAlt = fmt.Sprintf("%s. Базовые характеристики %d / %d.", r.Name, *r.Attack, *r.Health)
			flags := map[string]bool{"gold": suffix != "", "legendary": r.Elite || r.Rarity == "LEGENDARY"}
			for _, tag := range r.Mechanics {
				if k, ok := cfg.Keywords[tag]; ok {
					flags[k] = true
				}
			}
			if flags["death"] {
				delete(flags, "poison")
			}
			if flags["death"] || flags["poison"] {
				delete(flags, "trigger")
			}
			for k, on := range flags {
				if on {
					c.Effects = append(c.Effects, k)
				}
			}
		}
		p.Catalog[id] = c
	}
	for id := range missing {
		return fmt.Errorf("unknown card: %s", id)
	}
	return nil
}

func (p pack) remoteLayer(c cardData, gold bool) (image.Image, error) {
	out := image.NewRGBA(image.Rect(0, 0, 600, 700))
	if c.art == nil {
		src, err := png.Decode(bytes.NewReader(c.full))
		if err != nil {
			return nil, err
		}
		z := math.Min(600/float64(c.CardWidth), 700/float64(c.CardHeight))
		w, h := int(math.Round(z*float64(c.CardWidth))), int(math.Round(z*float64(c.CardHeight)))
		scale.CatmullRom.Scale(out, image.Rect(0, 0, w, h).Add(image.Pt((600-w)/2, (700-h)/2)), src, src.Bounds(), draw.Src, nil)
		return out, nil
	}
	suffix := ""
	if gold {
		suffix = "-gold"
	}
	mask, err := p.layer("mask" + suffix)
	if err != nil {
		return nil, err
	}
	frame, err := p.layer("frame" + suffix)
	if err != nil {
		return nil, err
	}
	w, h := float64(c.art.Bounds().Dx()), float64(c.art.Bounds().Dy())
	z := math.Max(350/w, 470/h)
	x, y := int(math.Round((w-350/z)*.5)), int(math.Round((h-470/z)*.46))
	src := image.Rect(x, y, x+int(math.Round(350/z)), y+int(math.Round(470/z)))
	scale.CatmullRom.Scale(out, image.Rect(125, 90, 475, 560), c.art, src, draw.Src, nil)
	draw.DrawMask(out, out.Bounds(), out, image.Point{}, mask, image.Point{}, draw.Src)
	over(out, frame, 0, 0)
	return out, nil
}
