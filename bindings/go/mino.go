// Package mino renders local card assets in Go without external processes.
package mino

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"strings"

	scale "golang.org/x/image/draw"
)

type Card map[string]any
type Board struct {
	Mode       string
	Cards      []Card
	Out, Cache string
	WordPress  bool
}
type Files struct{ PNG, HTML, ZIP string }

type cardData struct {
	full                  []byte
	art                   image.Image
	ID, Name, CardAlt     string
	CardWidth, CardHeight int
	Stats, BaseStats      [2]int64
	MaxHealth             *int64
	Effects               []string
}
type pack struct {
	dir     string
	Titles  map[string]string
	Catalog map[string]cardData
	Boards  map[string][]cardData
	Centers [2][2]int
	Layers  []string
}

func (p pack) read(name string) ([]byte, error) { return os.ReadFile(filepath.Join(p.dir, name)) }
func (p pack) layer(name string) (image.Image, error) {
	b, err := p.read(name + ".png")
	if err != nil {
		return nil, err
	}
	return png.Decode(bytes.NewReader(b))
}
func encode(img image.Image) ([]byte, error) {
	var buf bytes.Buffer
	err := png.Encode(&buf, img)
	return buf.Bytes(), err
}
func over(dst draw.Image, src image.Image, x, y int) {
	draw.Draw(dst, src.Bounds().Add(image.Pt(x, y)), src, image.Point{}, draw.Over)
}
func (p pack) label(value int64, color string) (image.Image, error) {
	s := fmt.Sprint(value)
	if value >= 1000 {
		n := (value + 50) / 100
		s = fmt.Sprint(n / 10)
		if n%10 != 0 {
			s += fmt.Sprintf(",%d", n%10)
		}
		s += "k"
	}
	width := 7
	var glyphs []image.Image
	for _, c := range s {
		g, err := p.layer(color + "-" + string(c))
		if err != nil {
			return nil, err
		}
		glyphs = append(glyphs, g)
		width += g.Bounds().Dx() - 7
	}
	img := image.NewRGBA(image.Rect(0, 0, width, 84))
	x := 0
	for _, g := range glyphs {
		over(img, g, x, (84-g.Bounds().Dy())/2)
		x += g.Bounds().Dx() - 7
	}
	if width <= 196 {
		return img, nil
	}
	small := image.NewRGBA(image.Rect(0, 0, 196, 84))
	scale.CatmullRom.Scale(small, small.Bounds(), img, img.Bounds(), draw.Src, nil)
	return small, nil
}

func (p pack) portrait(base cardData, spec Card) (image.Image, map[string]any, error) {
	if base.full != nil && base.art == nil {
		img, err := p.remoteLayer(base, false)
		return img, map[string]any{"label": base.Name, "cardAlt": base.Name, "cardWidth": base.CardWidth, "cardHeight": base.CardHeight}, err
	}
	raw, err := json.Marshal(spec)
	if err != nil {
		return nil, nil, err
	}
	var v struct {
		Attack, Health, MaxHealth *int64
		Stats                     []int64
		Effects                   []string
	}
	if err = json.Unmarshal(raw, &v); err != nil {
		return nil, nil, err
	}
	stats := base.Stats
	if v.Stats != nil {
		if len(v.Stats) != 2 {
			return nil, nil, fmt.Errorf("expected two stats")
		}
		copy(stats[:], v.Stats)
	}
	if v.Attack != nil {
		stats[0] = *v.Attack
	}
	if v.Health != nil {
		stats[1] = *v.Health
	}
	if v.MaxHealth != nil {
		base.MaxHealth = v.MaxHealth
	}
	maximum := base.BaseStats[1]
	if base.MaxHealth != nil {
		maximum = *base.MaxHealth
	}
	if stats[0] < 0 || stats[1] < 0 || stats[0] >= 1<<53 || stats[1] >= 1<<53 || maximum >= 1<<53 || base.MaxHealth != nil && maximum < stats[1] {
		return nil, nil, fmt.Errorf("Invalid attack, health or maxHealth")
	}
	flags := map[string]bool{"gold": false, "taunt": false}
	for _, k := range p.Layers {
		flags[k] = false
	}
	if v.Effects != nil {
		base.Effects = v.Effects
	}
	for _, k := range base.Effects {
		if _, ok := flags[k]; !ok {
			return nil, nil, fmt.Errorf("unknown effect %s", k)
		}
		flags[k] = true
	}
	for k, val := range spec {
		if _, ok := flags[k]; ok {
			b, ok := val.(bool)
			if !ok {
				return nil, nil, fmt.Errorf("%s must be boolean", k)
			}
			flags[k] = b
		} else if spec["baseStats"] == nil {
			switch k {
			case "id", "attack", "health", "stats", "maxHealth", "effects":
			default:
				return nil, nil, fmt.Errorf("unknown property %s", k)
			}
		}
	}
	icons := 0
	for _, k := range []string{"trigger", "death", "poison"} {
		if flags[k] {
			icons++
		}
	}
	if icons > 1 {
		return nil, nil, fmt.Errorf("choose one bottom icon")
	}
	img := image.NewRGBA(image.Rect(0, 0, 600, 700))
	for _, k := range append([]string{"taunt", base.ID}, p.Layers...) {
		if k != base.ID && !flags[k] {
			continue
		}
		if k == base.ID && base.art != nil {
			layer, err := p.remoteLayer(base, flags["gold"])
			if err != nil {
				return nil, nil, err
			}
			over(img, layer, 0, 0)
			continue
		}
		if flags["gold"] && (k == base.ID || k == "taunt" || k == "legendary") {
			k += "-gold"
		}
		layer, err := p.layer(k)
		if err != nil {
			return nil, nil, err
		}
		over(img, layer, 0, 0)
	}
	info := p.Catalog[base.ID]
	for i, n := range stats {
		color := "normal"
		if i == 1 && n < maximum {
			color = "hit"
		} else if n > base.BaseStats[i] {
			color = "buff"
		}
		g, err := p.label(n, color)
		if err != nil {
			return nil, nil, err
		}
		over(img, g, p.Centers[i][0]-g.Bounds().Dx()/2, p.Centers[i][1]-42)
	}
	entry := map[string]any{"label": fmt.Sprintf("%s, атака %d, здоровье %d", info.Name, stats[0], stats[1]), "cardAlt": info.CardAlt, "cardWidth": info.CardWidth, "cardHeight": info.CardHeight}
	return img, entry, nil
}

func trim(img *image.RGBA) image.Image {
	var box image.Rectangle
	for y := 0; y < img.Rect.Dy(); y++ {
		for x := 0; x < img.Rect.Dx(); x++ {
			if img.RGBAAt(x, y).A > 0 {
				box = box.Union(image.Rect(x, y, x+1, y+1))
			}
		}
	}
	return img.SubImage(box.Inset(-20).Intersect(img.Rect))
}

func RenderBoard(root string, b Board) (Files, error) {
	if b.Mode == "" {
		b.Mode = "battlegrounds"
	}
	packDir := filepath.Join(root, "assets", "portable")
	if b.Cache == "" {
		b.Cache = filepath.Join(root, "build", "cache")
	} else if _, err := os.Stat(filepath.Join(b.Cache, "portable", "manifest.json")); err == nil {
		packDir = filepath.Join(b.Cache, "portable")
	}
	if b.Out == "" {
		b.Out = "dist"
	}
	out, err := filepath.Abs(b.Out)
	if err != nil {
		return Files{}, err
	}
	p := pack{dir: packDir}
	manifest, err := p.read("manifest.json")
	if err != nil {
		return Files{}, err
	}
	if err = json.Unmarshal(manifest, &p); err != nil {
		return Files{}, err
	}
	title, ok := p.Titles[b.Mode]
	if !ok {
		return Files{}, fmt.Errorf("unknown mode")
	}
	preset := map[string]cardData{}
	usePreset := b.Cards == nil
	for _, c := range p.Boards[b.Mode] {
		preset[c.ID] = c
		if usePreset {
			b.Cards = append(b.Cards, Card{"id": c.ID})
		}
	}
	count := len(b.Cards)
	if count < 1 || count > 7 {
		return Files{}, fmt.Errorf("expected 1–7 minions")
	}
	if err := p.lookup(filepath.Join(b.Cache, "remote"), b.Cards); err != nil {
		return Files{}, err
	}
	row := image.NewRGBA(image.Rect(0, 0, 600+526*(count-1), 700))
	var entries []map[string]any
	files := map[string][]byte{}
	for i, spec := range b.Cards {
		id, _ := spec["id"].(string)
		base, ok := preset[id]
		if !ok {
			base, ok = p.Catalog[id]
		}
		if !ok {
			return Files{}, fmt.Errorf("unknown minion %q", id)
		}
		img, entry, err := p.portrait(base, spec)
		if err != nil {
			return Files{}, err
		}
		over(row, img, 526*i, 0)
		portrait, err := encode(img)
		if err != nil {
			return Files{}, err
		}
		full := base.full
		if full == nil {
			full, err = p.read(id + "-card.png")
		}
		if err != nil {
			return Files{}, err
		}
		if b.WordPress {
			entry["id"] = fmt.Sprint(i)
			files[fmt.Sprintf("assets/cards/%d-portrait.png", i)] = portrait
			files[fmt.Sprintf("assets/cards/%d.png", i)] = full
		} else {
			entry["portrait"] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(portrait)
			entry["card"] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(full)
		}
		entries = append(entries, entry)
	}
	payload, err := json.Marshal(entries)
	if err != nil {
		return Files{}, err
	}
	data, err := encode(trim(row))
	if err != nil {
		return Files{}, err
	}
	if err = os.MkdirAll(out, 0755); err != nil {
		return Files{}, err
	}
	if b.WordPress {
		const slug = "manacost-bg-board"
		files["assets/lineup-portrait.png"] = data
		files["assets/board-data.json"] = payload
		for _, name := range []string{"board.css", "board.js", "plugin.php"} {
			content, err := p.read(name)
			if err != nil {
				return Files{}, err
			}
			if name == "plugin.php" {
				files[slug+".php"] = bytes.ReplaceAll(content, []byte("Существа Полей сражений"), []byte(title))
			} else {
				files["assets/"+name] = content
			}
		}
		var buf bytes.Buffer
		z := zip.NewWriter(&buf)
		for name, content := range files {
			w, err := z.Create(slug + "/" + name)
			if err != nil {
				return Files{}, err
			}
			if _, err = w.Write(content); err != nil {
				return Files{}, err
			}
		}
		if err = z.Close(); err != nil {
			return Files{}, err
		}
		path := filepath.Join(out, slug+".zip")
		return Files{ZIP: path}, os.WriteFile(path, buf.Bytes(), 0644)
	}
	prefix := b.Mode
	if count == 7 && prefix == "battlegrounds" {
		prefix += "-seven"
	}
	result := Files{PNG: filepath.Join(out, prefix+"-minions.png"), HTML: filepath.Join(out, b.Mode+"-hover.html")}
	template, err := p.read("index.html")
	if err != nil {
		return Files{}, err
	}
	page := strings.NewReplacer("__TITLE__", title, "__ASSETS__", string(payload)).Replace(string(template))
	if err = os.WriteFile(result.PNG, data, 0644); err != nil {
		return Files{}, err
	}
	return result, os.WriteFile(result.HTML, []byte(page), 0644)
}
