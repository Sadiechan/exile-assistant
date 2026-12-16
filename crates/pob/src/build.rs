use crate::Error;
use roxmltree::{Document, Node};
use serde::Serialize;

/// What the planner needs from a PoB build. Config is skipped.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Build {
    pub class: String,
    pub ascendancy: Option<String>,
    pub level: u32,
    /// 1-based index of the main skill group in the active skill set.
    pub main_group: Option<usize>,
    /// 1-based index into `skill_sets` of the set PoB had open.
    pub active_skill_set: usize,
    pub skill_sets: Vec<SkillSet>,
    pub active_tree: usize,
    pub trees: Vec<TreeSpec>,
    /// What the character wears in PoB's active item set, in PoB's own item text.
    pub items: Vec<EquippedItem>,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct EquippedItem {
    /// PoB's slot name: "Weapon 1", "Body Armour", "Ring 2"...
    pub slot: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SkillSet {
    pub title: String,
    pub groups: Vec<SkillGroup>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SkillGroup {
    pub label: String,
    pub slot: Option<String>,
    pub enabled: bool,
    pub gems: Vec<Gem>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Gem {
    pub name: String,
    /// Game id such as `Metadata/Items/Gems/SkillGemIceNova`, the key of `data/gems.json`.
    pub gem_id: Option<String>,
    pub skill_id: Option<String>,
    pub level: u32,
    pub quality: u32,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TreeSpec {
    pub title: String,
    pub nodes: Vec<u32>,
}

fn attr(n: Node, name: &str) -> Option<String> {
    n.attribute(name).map(str::to_owned).filter(|s| !s.is_empty())
}

fn num(n: Node, name: &str) -> Option<u32> {
    n.attribute(name)?.trim().parse().ok()
}

fn flag(n: Node, name: &str) -> bool {
    n.attribute(name) != Some("false")
}

fn child<'a, 'i>(n: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    n.children().find(|c| c.has_tag_name(name))
}

fn children<'a, 'i: 'a>(n: Node<'a, 'i>, name: &'a str) -> impl Iterator<Item = Node<'a, 'i>> + 'a {
    n.children().filter(move |c| c.has_tag_name(name))
}

fn gem(n: Node) -> Gem {
    Gem {
        name: attr(n, "nameSpec").unwrap_or_default(),
        gem_id: attr(n, "gemId"),
        skill_id: attr(n, "skillId"),
        level: num(n, "level").unwrap_or(1),
        quality: num(n, "quality").unwrap_or(0),
        enabled: flag(n, "enabled"),
    }
}

fn group(n: Node) -> SkillGroup {
    SkillGroup {
        label: attr(n, "label").unwrap_or_default(),
        slot: attr(n, "slot"),
        enabled: flag(n, "enabled"),
        gems: children(n, "Gem").map(gem).filter(|g| !g.name.is_empty()).collect(),
    }
}

/// Items in the active item set's slots. Older builds keep the slots straight under <Items>.
fn equipped(items: Node) -> Vec<EquippedItem> {
    let text: std::collections::HashMap<&str, &str> = children(items, "Item")
        .filter_map(|i| Some((i.attribute("id")?, i.text()?.trim())))
        .collect();
    let active = items.attribute("activeItemSet");
    let set = children(items, "ItemSet").find(|s| s.attribute("id") == active);
    let slots: Vec<Node> = match set {
        Some(s) => children(s, "Slot").collect(),
        None => children(items, "Slot").collect(),
    };
    slots
        .into_iter()
        .filter_map(|s| {
            let id = s.attribute("itemId").filter(|&id| id != "0")?;
            let t = text.get(id).filter(|t| !t.is_empty())?;
            Some(EquippedItem { slot: attr(s, "name")?, text: (*t).to_owned() })
        })
        .collect()
}

/// Parses build XML, as returned by [`crate::decode`].
pub fn parse_xml(xml: &str) -> Result<Build, Error> {
    let doc = Document::parse(xml).map_err(|e| Error::BadXml(e.to_string()))?;
    let root = doc.root_element();
    if !root.tag_name().name().starts_with("PathOfBuilding") {
        return Err(Error::BadXml(format!("root is <{}>", root.tag_name().name())));
    }
    let b = child(root, "Build").ok_or_else(|| Error::BadXml("no <Build>".into()))?;

    let mut skill_sets = Vec::new();
    let mut active_skill_set = 1;
    if let Some(skills) = child(root, "Skills") {
        let sets: Vec<_> = children(skills, "SkillSet").collect();
        if sets.is_empty() {
            // Builds without skill sets keep their groups straight under <Skills>.
            skill_sets.push(SkillSet {
                title: String::new(),
                groups: children(skills, "Skill").map(group).collect(),
            });
        } else {
            let active_id = skills.attribute("activeSkillSet");
            for (i, s) in sets.iter().enumerate() {
                if s.attribute("id") == active_id {
                    active_skill_set = i + 1;
                }
                skill_sets.push(SkillSet {
                    title: attr(*s, "title").unwrap_or_default(),
                    groups: children(*s, "Skill").map(group).collect(),
                });
            }
        }
    }

    let mut trees = Vec::new();
    let mut active_tree = 1;
    if let Some(tree) = child(root, "Tree") {
        let active = num(tree, "activeSpec").unwrap_or(1) as usize;
        for spec in children(tree, "Spec") {
            trees.push(TreeSpec {
                title: attr(spec, "title").unwrap_or_default(),
                nodes: spec
                    .attribute("nodes")
                    .unwrap_or("")
                    .split(',')
                    .filter_map(|s| s.trim().parse().ok())
                    .collect(),
            });
        }
        active_tree = active.clamp(1, trees.len().max(1));
    }

    let items = child(root, "Items").map(equipped).unwrap_or_default();

    let notes = child(root, "Notes")
        .and_then(|n| n.text())
        .unwrap_or("")
        .trim()
        .to_owned();

    Ok(Build {
        class: attr(b, "className").unwrap_or_default(),
        ascendancy: attr(b, "ascendClassName").filter(|a| a != "None"),
        level: num(b, "level").unwrap_or(1),
        main_group: num(b, "mainSocketGroup").map(|n| n as usize).filter(|&n| n > 0),
        active_skill_set,
        skill_sets,
        active_tree,
        trees,
        items,
        notes,
    })
}
