//! Items copied in the game: PoE 2 puts an item's text on the clipboard with
//! Ctrl+C (Ctrl+Alt+C adds mod tiers). We watch the clipboard and send the
//! text to the overlay when it looks like an item. Nothing else is read.

use std::time::Duration;
use tauri::{AppHandle, Emitter};

const POLL: Duration = Duration::from_millis(400);

/// True for text the game writes when you copy an item or a gem. Gems copied
/// from the skills panel may start at "Rarity: Gem", without an item class.
pub fn is_item(text: &str) -> bool {
    let t = text.trim_start();
    (t.starts_with("Item Class:") || t.starts_with("Rarity: Gem")) && t.contains("--------")
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let mut board = None;
        let mut last = String::new();
        loop {
            std::thread::sleep(POLL);
            if board.is_none() {
                board = arboard::Clipboard::new().ok();
            }
            let Some(cb) = board.as_mut() else { continue };
            let Ok(text) = cb.get_text() else { continue };
            if text == last {
                continue;
            }
            if is_item(&text) {
                let _ = app.emit("item-copied", text.clone());
            }
            last = text;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::is_item;

    #[test]
    fn spots_items() {
        assert!(is_item("Item Class: Daggers\nRarity: Rare\nX\n--------\nItem Level: 20"));
        assert!(!is_item("hello"));
        assert!(!is_item("Item Class: Daggers"));
        assert!(is_item("Rarity: Gem\nIce Strike\n--------\nAttack, Melee\nLevel: 6\n--------\n"));
        assert!(is_item("Item Class: Skill Gems\nRarity: Gem\nIce Strike\n--------\nLevel: 6"));
    }
}
