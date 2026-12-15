// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // The overlay starts itself again as the Path of Building worker (see pob_engine.rs).
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    if args.get(1).and_then(|a| a.to_str()) == Some(exile_assistant_lib::pob_engine::WORKER_FLAG) {
        let dir = args.get(2).cloned().unwrap_or_default();
        if let Err(e) = exile_assistant_lib::pob_engine::worker_main(std::path::Path::new(&dir)) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    exile_assistant_lib::run()
}
