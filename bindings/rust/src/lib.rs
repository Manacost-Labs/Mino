use serde_json::Value;
use std::io::{self, Write};
use std::path::Path;
use std::process::{Command, Stdio};

pub fn render_board(root: impl AsRef<Path>, board: Value) -> io::Result<Value> {
    let mut child = Command::new("node")
        .arg(root.as_ref().join("bindings/render.mjs"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let written = child
        .stdin
        .take()
        .unwrap()
        .write_all(board.to_string().as_bytes());
    let output = child.wait_with_output()?;
    if !output.status.success() {
        return Err(io::Error::other(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ));
    }
    written?;
    Ok(serde_json::from_slice(&output.stdout)?)
}
