use mino::render_board;
use serde_json::json;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args().nth(1).as_deref() == Some("--json") {
        let request = serde_json::from_reader(std::io::stdin())?;
        println!("{}", render_board(".", request)?);
        return Ok(());
    }
    let mut args = std::env::args().skip(1);
    let bonus: i64 = args.next().unwrap_or("6".into()).parse()?;
    let damage: i64 = args.next().unwrap_or("2".into()).parse()?;
    let max = 3 + bonus;
    let files = render_board(
        ".",
        json!({
            "mode": "standard",
            "out": "dist/rust",
            "cards": [
                {"id":"CORE_ULD_723", "attack":1+bonus, "health":1+bonus, "shield":true},
                {"id":"RLK_223", "attack":max, "health":max-damage, "maxHealth":max, "gold":true},
                {"id":"CORE_ULD_723", "attack":1+bonus, "health":1, "reborn":false}
            ]
        }),
    )?;
    println!("{} {}", files["png"], files["html"]);
    Ok(())
}
