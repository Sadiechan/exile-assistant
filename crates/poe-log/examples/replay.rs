//! Reproduce un Client.txt y muestra cada cambio de zona y nivel.
//! Uso: cargo run --release --example replay -- <ruta a Client.txt> [personaje]
use poe_log::{LogEvent, Tracker};
use std::io::{BufRead, BufReader};

fn main() -> std::io::Result<()> {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("ruta a Client.txt");
    let mut t = Tracker::new(args.next());
    let reader = BufReader::new(std::fs::File::open(path)?);
    let (mut zones, mut levels) = (0u32, 0u32);
    for line in reader.split(b'\n') {
        let line = line?;
        match t.feed_line(&String::from_utf8_lossy(&line)) {
            Some(LogEvent::AreaGenerated { .. }) => zones += 1,
            Some(LogEvent::LevelUp { .. }) => levels += 1,
            _ => {}
        }
    }
    println!("zonas: {zones}, subidas de nivel: {levels}");
    println!("{:#?}", t.state());
    Ok(())
}
