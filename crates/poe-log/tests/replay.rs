use poe_log::{LogTail, Tracker};
use std::io::Write;

const FIXTURE: &str = include_str!("fixtures/act1_session.txt");

#[test]
fn replay_act1_session() {
    let mut t = Tracker::new(None);
    for line in FIXTURE.lines() {
        t.feed_line(line);
    }
    let s = t.state();
    assert_eq!(s.area_id.as_deref(), Some("G1_8"));
    assert_eq!(s.area_level, Some(8));
    assert_eq!(s.character.as_deref(), Some("TestChar"));
    assert!(s.level.unwrap() >= 2);
}

#[test]
fn ignores_party_members_when_character_is_set() {
    let mut t = Tracker::new(Some("Yo".into()));
    t.feed_line("2026/12/14 18:00:00 1 a [INFO Client 1] : Otro (Witch) is now level 9");
    assert_eq!(t.state().level, None);
    t.feed_line("2026/12/14 18:00:01 1 a [INFO Client 1] : Yo (Duelist) is now level 3");
    assert_eq!(t.state().level, Some(3));
    assert_eq!(t.state().class.as_deref(), Some("Duelist"));
}

#[test]
fn tail_reads_appended_lines_and_partial_writes() {
    let dir = std::env::temp_dir().join(format!("poe-log-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("Client.txt");
    std::fs::write(&path, "vieja 1\nvieja 2\n").unwrap();

    let (mut tail, recovered) = LogTail::recover(&path, 1024).unwrap();
    assert_eq!(recovered, vec!["vieja 1", "vieja 2"]);
    assert!(tail.poll().unwrap().is_empty());

    let mut f = std::fs::OpenOptions::new().append(true).open(&path).unwrap();
    write!(f, "nueva 1\r\nnue").unwrap();
    f.flush().unwrap();
    assert_eq!(tail.poll().unwrap(), vec!["nueva 1"]);
    write!(f, "va 2\n").unwrap();
    f.flush().unwrap();
    assert_eq!(tail.poll().unwrap(), vec!["nueva 2"]);

    // Truncado: el juego recrea el log.
    std::fs::write(&path, "reinicio\n").unwrap();
    assert_eq!(tail.poll().unwrap(), vec!["reinicio"]);
    std::fs::remove_dir_all(&dir).ok();
}
