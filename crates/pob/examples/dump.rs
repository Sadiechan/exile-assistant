//! Prints a PoB code (file path or stdin) as the JSON the overlay receives.
//!
//!     cargo run -p pob --example dump -- crates/pob/tests/fixtures/teyo_build.txt

use std::io::Read;

fn main() {
    let mut code = String::new();
    match std::env::args().nth(1) {
        Some(path) => code = std::fs::read_to_string(path).expect("read file"),
        None => {
            std::io::stdin().read_to_string(&mut code).expect("read stdin");
        }
    }
    match pob::parse_code(&code) {
        Ok(b) => println!("{}", serde_json::to_string_pretty(&b).unwrap()),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
