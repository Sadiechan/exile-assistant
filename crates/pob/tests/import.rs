//! Real build: Teyo's Monk (Acolyte of Chayula) exported from PoB-PoE2.

#[test]
fn reads_teyos_monk() {
    let code = include_str!("fixtures/teyo_build.txt");
    let b = pob::parse_code(code).expect("valid code");
    assert_eq!(b.class, "Monk");
    assert_eq!(b.ascendancy.as_deref(), Some("Acolyte of Chayula"));
    assert_eq!(b.level, 96);
    assert_eq!(b.main_group, Some(1));
    assert_eq!(b.skill_sets.len(), 1);
    assert_eq!(b.active_skill_set, 1);
    assert_eq!(b.trees.len(), 1);
    assert_eq!(b.trees[0].nodes.len(), 146);

    let groups = &b.skill_sets[0].groups;
    assert_eq!(groups.len(), 17);
    let names: Vec<_> = groups[2].gems.iter().map(|g| g.name.as_str()).collect();
    assert_eq!(
        names,
        ["Into the Breach", "Harmonic Remnants II", "Abundant Remnants II", "Remnant Resonance", "Khatal's Rejuvenation"]
    );
    assert_eq!(groups[2].gems[0].level, 20);
    assert_eq!(groups[2].gems[0].skill_id.as_deref(), Some("IntoTheBreachPlayer"));
    // Skills granted by weapons carry their slot.
    assert_eq!(groups[15].slot.as_deref(), Some("Weapon 1"));
    assert_eq!(groups[15].gems[0].name, "Dagger Stab");
}

#[test]
fn round_trips_through_encode() {
    let xml = pob::decode(include_str!("fixtures/teyo_build.txt")).unwrap();
    assert_eq!(pob::parse_code(&pob::encode(&xml)).unwrap(), pob::parse_xml(&xml).unwrap());
}

#[test]
fn reads_skill_sets_and_tree_titles() {
    let xml = r#"<PathOfBuilding2>
      <Build level="40" className="Sorceress" ascendClassName="None" mainSocketGroup="2"/>
      <Skills activeSkillSet="7">
        <SkillSet id="3" title="Act 1">
          <Skill enabled="true"><Gem nameSpec="Spark" skillId="SparkPlayer" level="3"/><Gem nameSpec="Arcane Tempo I" enabled="false"/></Skill>
        </SkillSet>
        <SkillSet id="7" title="Lvl 30">
          <Skill label="main"><Gem nameSpec="Arc" level="12" quality="5"/></Skill>
          <Skill enabled="false"><Gem nameSpec=""/></Skill>
        </SkillSet>
      </Skills>
      <Tree activeSpec="2"><Spec title="Early" nodes="1,2,3"/><Spec title="Mid" nodes=""/></Tree>
      <Notes>  Cap resists by act 3.  </Notes>
    </PathOfBuilding2>"#;
    let b = pob::parse_xml(xml).unwrap();
    assert_eq!(b.ascendancy, None);
    assert_eq!(b.active_skill_set, 2);
    assert_eq!(b.skill_sets[0].title, "Act 1");
    assert!(!b.skill_sets[0].groups[0].gems[1].enabled);
    assert_eq!(b.skill_sets[1].groups[0].gems[0].quality, 5);
    assert!(b.skill_sets[1].groups[1].gems.is_empty());
    assert!(!b.skill_sets[1].groups[1].enabled);
    assert_eq!(b.active_tree, 2);
    assert_eq!(b.trees[0].nodes, [1, 2, 3]);
    assert!(b.trees[1].nodes.is_empty());
    assert_eq!(b.notes, "Cap resists by act 3.");
}

#[test]
fn rejects_non_builds() {
    assert!(pob::parse_xml("<html/>").is_err());
    assert!(pob::parse_code(&pob::encode("<PathOfBuilding2/>")).is_err());
}

#[test]
fn reads_equipped_items() {
    let b = pob::parse_code(include_str!("fixtures/teyo_lvl35.txt")).unwrap();
    assert_eq!(b.level, 35);
    let slot = |s: &str| b.items.iter().find(|i| i.slot == s).map(|i| i.text.as_str());
    assert!(slot("Weapon 1").unwrap().contains("Engraved Knife"));
    assert!(slot("Weapon 2").unwrap().contains("Simple Dagger"));
    assert!(slot("Body Armour").unwrap().starts_with("Rarity: UNIQUE\nThe Wanderer"));
    assert_eq!(slot("Boots"), None);
    assert_eq!(b.items.len(), 12);
}
