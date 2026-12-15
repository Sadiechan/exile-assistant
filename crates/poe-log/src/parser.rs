use regex::Regex;
use serde::Serialize;
use std::sync::OnceLock;

/// Evento relevante extraído de una línea del log.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum LogEvent {
    /// `Generating level 3 area "G1_3" with seed ...`: el juego carga una zona.
    /// Es la señal principal porque usa el id interno, que no depende del idioma.
    AreaGenerated { area_id: String, area_level: u32 },
    /// `[SCENE] Set Source [Clearfell]`: nombre visible de la zona.
    /// Se ignoran los valores `(null)` y `(unknown)`.
    SceneSource { name: String },
    /// `: Nombre (Clase) is now level 12`: subida de nivel.
    LevelUp {
        character: String,
        class: String,
        level: u32,
    },
}

fn area_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"Generating level (\d+) area "([^"]+)""#).unwrap())
}

fn scene_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[SCENE\] Set Source \[(.*)\]\s*$").unwrap())
}

fn level_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\] : (.+) \(([^()]+)\) is now level (\d+)\s*$").unwrap())
}

/// Interpreta una línea del log. Devuelve `None` si no es un evento relevante.
pub fn parse_line(line: &str) -> Option<LogEvent> {
    // Filtro barato antes de las regex: la mayoría de líneas no interesan.
    if line.contains("Generating level") {
        let c = area_re().captures(line)?;
        return Some(LogEvent::AreaGenerated {
            area_level: c[1].parse().ok()?,
            area_id: c[2].to_string(),
        });
    }
    if line.contains("[SCENE] Set Source") {
        let c = scene_re().captures(line)?;
        let name = c[1].trim();
        if name.is_empty() || name == "(null)" || name == "(unknown)" {
            return None;
        }
        return Some(LogEvent::SceneSource {
            name: name.to_string(),
        });
    }
    if line.contains("is now level") {
        let c = level_re().captures(line)?;
        return Some(LogEvent::LevelUp {
            character: c[1].to_string(),
            class: c[2].to_string(),
            level: c[3].parse().ok()?,
        });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn area_generated() {
        let l = r#"2026/12/14 18:48:32 416601812 2caa05ff [DEBUG Client 21224] Generating level 1 area "G1_1" with seed 29390267"#;
        assert_eq!(
            parse_line(l),
            Some(LogEvent::AreaGenerated {
                area_id: "G1_1".into(),
                area_level: 1
            })
        );
    }

    #[test]
    fn scene_source_and_placeholders() {
        let l = "2026/12/14 18:48:32 416602328 775ae813 [INFO Client 21224] [SCENE] Set Source [The Riverbank]";
        assert_eq!(
            parse_line(l),
            Some(LogEvent::SceneSource {
                name: "The Riverbank".into()
            })
        );
        let null = "2026/12/14 18:48:31 416601671 775ae813 [INFO Client 21224] [SCENE] Set Source [(null)]";
        let unk = "2026/12/14 05:30:47 368732875 775ae813 [INFO Client 13900] [SCENE] Set Source [(unknown)]";
        assert_eq!(parse_line(null), None);
        assert_eq!(parse_line(unk), None);
    }

    #[test]
    fn level_up_with_spaces_in_class() {
        let l = "2026/10/07 12:03:16 721837937 3ef23348 [INFO Client 2008] : SomeExile (Acolyte of Chayula) is now level 98";
        assert_eq!(
            parse_line(l),
            Some(LogEvent::LevelUp {
                character: "SomeExile".into(),
                class: "Acolyte of Chayula".into(),
                level: 98
            })
        );
    }

    #[test]
    fn chat_message_is_not_a_level_up() {
        // Un mensaje de chat que imita el texto no lleva el prefijo "] : Nombre (Clase)".
        let l = "2026/10/07 12:03:16 721837937 3ef23348 [INFO Client 2008] #Global: alguien dice is now level 5";
        assert_eq!(parse_line(l), None);
    }

    #[test]
    fn irrelevant_line() {
        let l = "2026/09/05 09:24:34 1818272656 a1e2d5d4 [INFO Client 8200] [HTTP2] User agent: PoE poe2_production";
        assert_eq!(parse_line(l), None);
    }
}
