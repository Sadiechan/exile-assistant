//! Lector del `Client.txt` de Path of Exile 2.
//!
//! Solo lee el fichero de log que escribe el juego: no toca la memoria del
//! proceso ni automatiza nada, en línea con la política de terceros de GGG.

mod parser;
mod tail;
mod tracker;

pub use parser::{parse_line, LogEvent};
pub use tail::{LogTail, DEFAULT_RECOVERY_BYTES};
pub use tracker::{GameState, Tracker};
