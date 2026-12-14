use crate::parser::{parse_line, LogEvent};
use serde::Serialize;

/// Estado actual de la partida deducido del log.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct GameState {
    pub area_id: Option<String>,
    pub area_level: Option<u32>,
    pub area_name: Option<String>,
    pub character: Option<String>,
    pub class: Option<String>,
    pub level: Option<u32>,
}

/// Aplica eventos del log a un [`GameState`].
///
/// Si se fija `character`, solo cuentan sus subidas de nivel, para ignorar a
/// los miembros del grupo. Sin él, se sigue al último personaje que subió.
#[derive(Debug, Default)]
pub struct Tracker {
    character: Option<String>,
    state: GameState,
}

impl Tracker {
    pub fn new(character: Option<String>) -> Self {
        let state = GameState {
            character: character.clone(),
            ..Default::default()
        };
        Self { character, state }
    }

    pub fn state(&self) -> &GameState {
        &self.state
    }

    /// Procesa una línea. Devuelve el evento si cambió el estado.
    pub fn feed_line(&mut self, line: &str) -> Option<LogEvent> {
        let ev = parse_line(line)?;
        self.apply(&ev).then_some(ev)
    }

    pub fn apply(&mut self, ev: &LogEvent) -> bool {
        match ev {
            LogEvent::AreaGenerated {
                area_id,
                area_level,
            } => {
                self.state.area_id = Some(area_id.clone());
                self.state.area_level = Some(*area_level);
                // El nombre llega en la línea SCENE siguiente.
                self.state.area_name = None;
                true
            }
            LogEvent::SceneSource { name } => {
                if self.state.area_name.as_deref() == Some(name) {
                    return false;
                }
                self.state.area_name = Some(name.clone());
                true
            }
            LogEvent::LevelUp {
                character,
                class,
                level,
            } => {
                if let Some(me) = &self.character {
                    if me != character {
                        return false;
                    }
                }
                self.state.character = Some(character.clone());
                self.state.class = Some(class.clone());
                self.state.level = Some(*level);
                true
            }
        }
    }
}
