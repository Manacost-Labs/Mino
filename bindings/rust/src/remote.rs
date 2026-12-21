use super::{invalid, load};
use image::{imageops, RgbaImage};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs, io,
    path::Path,
    time::{Duration, SystemTime},
};

fn fetch(path: &Path, url: &str, catalog: bool) -> io::Result<()> {
    if path.is_file()
        && (!catalog
            || path.metadata()?.modified()?.elapsed().unwrap_or_default()
                < Duration::from_secs(86400))
    {
        return Ok(());
    }
    let result = ureq::get(url)
        .config()
        .timeout_global(Some(Duration::from_secs(30)))
        .build()
        .call()
        .and_then(|mut response| {
            response
                .body_mut()
                .with_config()
                .limit(32 << 20)
                .read_to_vec()
        });
    let raw = match result {
        Ok(bytes) => bytes,
        Err(_) if path.exists() => return Ok(()),
        Err(e) => return Err(io::Error::other(format!("{url}: {e}"))),
    };
    if catalog {
        serde_json::from_slice::<Vec<serde::de::IgnoredAny>>(&raw)?;
    } else {
        image::load_from_memory(&raw).map_err(io::Error::other)?;
    }
    let stamp = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let tmp = path.with_extension(format!("{}-{stamp}.tmp", std::process::id()));
    fs::write(&tmp, raw)?;
    fs::rename(tmp, path)
}

pub fn lookup(pack: &Path, cache: &Path, data: &mut Value, cards: &[Value]) -> io::Result<()> {
    let mut missing = HashSet::new();
    for spec in cards {
        let id = spec["id"]
            .as_str()
            .ok_or_else(|| invalid("Invalid card ID"))?;
        if id.is_empty()
            || id.len() > 128
            || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
        {
            return Err(invalid("Invalid card ID"));
        }
        if data["catalog"][id].is_null() {
            missing.insert(id);
        }
    }
    if missing.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(cache)?;
    let cfg: Value = serde_json::from_slice(&fs::read(pack.join("remote.json"))?)?;
    let file = cache.join("cards.json");
    fetch(
        &file,
        cfg["catalog"]
            .as_str()
            .ok_or_else(|| invalid("Missing catalog URL"))?,
        true,
    )?;
    let images = cfg["images"]
        .as_str()
        .ok_or_else(|| invalid("Missing images URL"))?;
    let records: Vec<Value> = serde_json::from_slice(&fs::read(file)?)?;
    for r in &records {
        let Some(id) = r["id"].as_str() else { continue };
        if !missing.remove(id) {
            continue;
        }
        let gold = r["battlegroundsNormalDbfId"].is_number();
        let kind = if r["set"] == "BATTLEGROUNDS" {
            "bgs"
        } else {
            "render"
        };
        let suffix = if gold { "_triple" } else { "" };
        let full = cache.join(format!("{id}.png"));
        fetch(
            &full,
            &format!("{images}/{kind}/latest/ruRU/512x/{id}{suffix}.png"),
            false,
        )?;
        let (w, h) = image::image_dimensions(&full).map_err(io::Error::other)?;
        let name = r["name"].as_str().unwrap_or(id);
        let mut card =
            json!({"id":id,"name":name,"cardAlt":name,"cardWidth":w,"cardHeight":h,"full":full});
        if r["type"] == "MINION" && r["attack"].is_number() && r["health"].is_number() {
            let art = cache.join(format!("{id}.webp"));
            fetch(&art, &format!("{images}/512x/{id}.webp"), false)?;
            card["art"] = json!(art);
            let (a, h) = (&r["attack"], &r["health"]);
            card["stats"] = json!([a, h]);
            card["baseStats"] = json!([a, h]);
            card["cardAlt"] = json!(format!("{name}. Базовые характеристики {a} / {h}."));
            let mut flags = HashSet::new();
            if gold {
                flags.insert("gold");
            }
            if r["elite"] == true || r["rarity"] == "LEGENDARY" {
                flags.insert("legendary");
            }
            if let Some(tags) = r["mechanics"].as_array() {
                for tag in tags {
                    if let Some(flag) = cfg["keywords"][tag.as_str().unwrap_or("")].as_str() {
                        flags.insert(flag);
                    }
                }
            }
            if flags.contains("death") {
                flags.remove("poison");
            }
            if flags.contains("death") || flags.contains("poison") {
                flags.remove("trigger");
            }
            card["effects"] = json!(flags);
        }
        data["catalog"][id] = card;
        if missing.is_empty() {
            break;
        }
    }
    if let Some(key) = missing.iter().next() {
        return Err(invalid(&format!("Unknown card: {key}")));
    }
    Ok(())
}

pub fn draw(pack: &Path, file: &str, gold: bool, plain: bool) -> io::Result<RgbaImage> {
    let src = image::open(file).map_err(io::Error::other)?;
    let mut img = RgbaImage::new(600, 700);
    if plain {
        let full = src
            .resize(600, 700, imageops::FilterType::Lanczos3)
            .into_rgba8();
        imageops::overlay(
            &mut img,
            &full,
            ((600 - full.width()) / 2).into(),
            ((700 - full.height()) / 2).into(),
        );
        return Ok(img);
    }
    let (w, h) = (src.width() as f64, src.height() as f64);
    let z = (350. / w).max(470. / h);
    let crop = src.crop_imm(
        ((w - 350. / z) * 0.5).round() as u32,
        ((h - 470. / z) * 0.46).round() as u32,
        (350. / z).round() as u32,
        (470. / z).round() as u32,
    );
    let art = crop
        .resize_exact(350, 470, imageops::FilterType::Lanczos3)
        .into_rgba8();
    imageops::overlay(&mut img, &art, 125, 90);
    let suffix = if gold { "-gold" } else { "" };
    let mask = load(pack, &format!("mask{suffix}"))?;
    for (p, m) in img.pixels_mut().zip(mask.pixels()) {
        p[3] = m[3];
    }
    imageops::overlay(&mut img, &load(pack, &format!("frame{suffix}"))?, 0, 0);
    Ok(img)
}
