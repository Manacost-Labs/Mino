mod remote;
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{imageops, ImageFormat, RgbaImage};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::{self, Cursor, Write},
    path::Path,
};
use zip::{write::SimpleFileOptions, ZipWriter};

fn invalid(msg: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, msg)
}
fn png(img: &RgbaImage) -> io::Result<Vec<u8>> {
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Png)
        .map_err(io::Error::other)?;
    Ok(buf.into_inner())
}
fn load(pack: &Path, name: &str) -> io::Result<RgbaImage> {
    Ok(image::open(pack.join(format!("{name}.png")))
        .map_err(io::Error::other)?
        .into_rgba8())
}
fn label(pack: &Path, value: u64, color: &str) -> io::Result<RgbaImage> {
    let n = (value + 50) / 100;
    let text = if value < 1000 {
        value.to_string()
    } else if n % 10 == 0 {
        format!("{}k", n / 10)
    } else {
        format!("{},{}k", n / 10, n % 10)
    };
    let glyphs = text
        .chars()
        .map(|c| load(pack, &format!("{color}-{c}")))
        .collect::<io::Result<Vec<_>>>()?;
    let width = 7 + glyphs.iter().map(|g| g.width() - 7).sum::<u32>();
    let mut img = RgbaImage::new(width, 84);
    let mut x = 0;
    for g in glyphs {
        imageops::overlay(&mut img, &g, x, (84 - g.height() as i64) / 2);
        x += g.width() as i64 - 7;
    }
    Ok(if width <= 196 {
        img
    } else {
        imageops::resize(&img, 196, 84, imageops::FilterType::Lanczos3)
    })
}
fn number(v: &Value) -> io::Result<u64> {
    v.as_u64()
        .filter(|n| *n < 1 << 53)
        .ok_or_else(|| invalid("Invalid attack, health or maxHealth"))
}
fn names(v: &Value) -> io::Result<Vec<&str>> {
    v.as_array()
        .ok_or_else(|| invalid("Expected array"))?
        .iter()
        .map(|x| x.as_str().ok_or_else(|| invalid("Expected name")))
        .collect()
}
fn portrait(
    pack: &Path,
    data: &Value,
    base: &Value,
    spec: &Value,
) -> io::Result<(RgbaImage, Value)> {
    let id = base["id"]
        .as_str()
        .ok_or_else(|| invalid("Unknown minion"))?;
    if let Some(file) = base["full"].as_str().filter(|_| base["art"].is_null()) {
        return Ok((
            remote::draw(pack, file, false, true)?,
            json!({"label":base["name"],"cardAlt":base["name"],"cardWidth":base["cardWidth"],"cardHeight":base["cardHeight"]}),
        ));
    }
    let stats = spec.get("stats").unwrap_or(&base["stats"]);
    if stats.as_array().map(Vec::len) != Some(2) {
        return Err(invalid("Expected two stats"));
    }
    let a = number(spec.get("attack").unwrap_or(&stats[0]))?;
    let h = number(spec.get("health").unwrap_or(&stats[1]))?;
    let max = spec
        .get("maxHealth")
        .or_else(|| base.get("maxHealth"))
        .map(number)
        .transpose()?;
    if max.is_some_and(|m| m < h) {
        return Err(invalid("Invalid attack, health or maxHealth"));
    }
    let layers = names(&data["layers"])?;
    let allowed = |name: &str| matches!(name, "gold" | "taunt") || layers.contains(&name);
    let mut effects: HashSet<_> = names(spec.get("effects").unwrap_or(&base["effects"]))?
        .into_iter()
        .collect();
    if effects.iter().any(|k| !allowed(k)) {
        return Err(invalid("Unknown effect"));
    }
    for (key, v) in spec.as_object().ok_or_else(|| invalid("Expected card"))? {
        if allowed(key) {
            if v.as_bool().ok_or_else(|| invalid("Expected boolean"))? {
                effects.insert(key.as_str());
            } else {
                effects.remove(key.as_str());
            }
        } else if spec.get("baseStats").is_none()
            && !matches!(
                key.as_str(),
                "id" | "stats" | "attack" | "health" | "maxHealth" | "effects"
            )
        {
            return Err(invalid("Unknown property"));
        }
    }
    if ["death", "poison", "trigger"]
        .into_iter()
        .filter(|k| effects.contains(k))
        .count()
        > 1
    {
        return Err(invalid("Choose one bottom icon"));
    }
    let mut img = RgbaImage::new(600, 700);
    for k in ["taunt", id].into_iter().chain(layers) {
        if k != id && !effects.contains(k) {
            continue;
        }
        let gold = effects.contains("gold") && (k == id || matches!(k, "taunt" | "legendary"));
        if let Some(file) = base["art"].as_str().filter(|_| k == id) {
            imageops::overlay(&mut img, &remote::draw(pack, file, gold, false)?, 0, 0);
            continue;
        }
        let layer = load(pack, &format!("{}{}", k, if gold { "-gold" } else { "" }))?;
        imageops::overlay(&mut img, &layer, 0, 0);
    }
    for (i, n) in [a, h].into_iter().enumerate() {
        let normal = number(&base["baseStats"][i])?;
        let color = if i == 1 && n < max.unwrap_or(normal) {
            "hit"
        } else if n > normal {
            "buff"
        } else {
            "normal"
        };
        let g = label(pack, n, color)?;
        let center = &data["centers"][i];
        imageops::overlay(
            &mut img,
            &g,
            number(&center[0])? as i64 - (g.width() / 2) as i64,
            number(&center[1])? as i64 - 42,
        );
    }
    let info = &data["catalog"][id];
    let name = info["name"]
        .as_str()
        .ok_or_else(|| invalid("Unknown minion"))?;
    Ok((
        img,
        json!({"label":format!("{name}, атака {a}, здоровье {h}"),"cardAlt":info["cardAlt"],"cardWidth":info["cardWidth"],"cardHeight":info["cardHeight"]}),
    ))
}
fn trim(row: &RgbaImage) -> RgbaImage {
    let (mut l, mut t) = row.dimensions();
    let (mut r, mut b) = (0, 0);
    for (x, y, p) in row.enumerate_pixels() {
        if p[3] > 0 {
            l = l.min(x);
            t = t.min(y);
            r = r.max(x + 1);
            b = b.max(y + 1)
        }
    }
    l = l.saturating_sub(20);
    t = t.saturating_sub(20);
    imageops::crop_imm(
        row,
        l,
        t,
        (r + 20).min(row.width()) - l,
        (b + 20).min(row.height()) - t,
    )
    .to_image()
}
pub fn render_board(root: impl AsRef<Path>, board: Value) -> io::Result<Value> {
    let mode = board["mode"].as_str().unwrap_or("battlegrounds");
    let cache = board["cache"]
        .as_str()
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| root.as_ref().join("build/cache"));
    let pack = if board["cache"].is_string() && cache.join("portable/manifest.json").is_file() {
        cache.join("portable")
    } else {
        root.as_ref().join("assets/portable")
    };
    let mut data: Value = serde_json::from_slice(&fs::read(pack.join("manifest.json"))?)?;
    let title = data["titles"][mode]
        .as_str()
        .ok_or_else(|| invalid("Unknown mode"))?
        .to_owned();
    let cards = board
        .get("cards")
        .unwrap_or(&data["boards"][mode])
        .as_array()
        .filter(|a| (1..=7).contains(&a.len()))
        .ok_or_else(|| invalid("Expected 1–7 minions"))?
        .clone();
    remote::lookup(&pack, &cache.join("remote"), &mut data, &cards)?;
    let preset = &data["boards"][mode];
    let wp = board["wordpress"].as_bool().unwrap_or(false);
    let mut files = Vec::new();
    let mut entries = Vec::new();
    let mut row = RgbaImage::new(600 + 526 * (cards.len() as u32 - 1), 700);
    for (i, spec) in cards.iter().enumerate() {
        let id = spec["id"].as_str().ok_or_else(|| invalid("Expected id"))?;
        let base = preset
            .as_array()
            .ok_or_else(|| invalid("Unknown mode"))?
            .iter()
            .find(|c| c["id"] == id)
            .unwrap_or(&data["catalog"][id]);
        let (img, mut entry) = portrait(&pack, &data, base, spec)?;
        imageops::overlay(&mut row, &img, i as i64 * 526, 0);
        let full = if let Some(file) = base["full"].as_str() {
            fs::read(file)?
        } else {
            fs::read(pack.join(format!("{id}-card.png")))?
        };
        if wp {
            entry["id"] = json!(i.to_string());
            files.push((format!("assets/cards/{i}-portrait.png"), png(&img)?));
            files.push((format!("assets/cards/{i}.png"), full));
        } else {
            entry["portrait"] = json!(format!(
                "data:image/png;base64,{}",
                STANDARD.encode(png(&img)?)
            ));
            entry["card"] = json!(format!("data:image/png;base64,{}", STANDARD.encode(full)));
        }
        entries.push(entry);
    }
    let payload = serde_json::to_string(&entries)?.replace('<', "\\u003c");
    let out = std::env::current_dir()?.join(board["out"].as_str().unwrap_or("dist"));
    fs::create_dir_all(&out)?;
    let data = png(&trim(&row))?;
    if wp {
        let slug = "manacost-bg-board";
        let path = out.join(format!("{slug}.zip"));
        files.push(("assets/lineup-portrait.png".into(), data));
        files.push(("assets/board-data.json".into(), payload.into_bytes()));
        files.push((
            format!("{slug}.php"),
            fs::read_to_string(pack.join("plugin.php"))?
                .replace("Существа Полей сражений", &title)
                .into_bytes(),
        ));
        for name in ["board.js", "board.css"] {
            files.push((format!("assets/{name}"), fs::read(pack.join(name))?));
        }
        let mut zip = ZipWriter::new(fs::File::create(&path)?);
        for (name, content) in files {
            zip.start_file(format!("{slug}/{name}"), SimpleFileOptions::default())?;
            zip.write_all(&content)?;
        }
        zip.finish()?;
        return Ok(json!({"zip":path}));
    }
    let prefix = if mode == "battlegrounds" && cards.len() == 7 {
        "battlegrounds-seven"
    } else {
        mode
    };
    let image = out.join(format!("{prefix}-minions.png"));
    let page = out.join(format!("{mode}-hover.html"));
    fs::write(&image, data)?;
    fs::write(
        &page,
        fs::read_to_string(pack.join("index.html"))?
            .replace("__TITLE__", &title)
            .replace("__ASSETS__", &payload),
    )?;
    Ok(json!({"png":image,"html":page}))
}
