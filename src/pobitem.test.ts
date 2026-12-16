import { describe, expect, it } from "vitest";
import bases from "../data/bases.json";
import modsJson from "../data/mods.json";
import { parseItem, type ModDb } from "./items";
import { pobItemToGame } from "./pobitem";

const knife = `Rarity: RARE
Phoenix Song
Engraved Knife
Unique ID: 64bd3abe
Item Level: 27
Quality: 20
Sockets: S
Rune: Iron Rune
LevelReq: 27
Implicits: 3
{enchant}{rune}16% increased Physical Damage
{enchant}{rune}Bonded: 20% increased effect of Fully Broken Armour
Damage of Ambushing Hits with this weapon is Lucky
{fractured}65% increased Physical Damage
30% increased Physical Damage
6% increased Attack Speed`;

describe("pobItemToGame", () => {
  it("writes a rare weapon the way the game copies it", () => {
    const t = pobItemToGame(knife, bases)!;
    expect(t).toBe(`Item Class: Daggers
Rarity: Rare
Phoenix Song
Engraved Knife
--------
Quality: +20%
--------
Requires: Level 27
--------
Item Level: 27
--------
16% increased Physical Damage (rune)
Bonded: 20% increased effect of Fully Broken Armour (rune)
--------
Damage of Ambushing Hits with this weapon is Lucky (implicit)
--------
65% increased Physical Damage
30% increased Physical Damage
6% increased Attack Speed`);
    const item = parseItem(t, modsJson as unknown as ModDb)!;
    expect(item.slot).toBe("weapon");
    expect(item.itemLevel).toBe(27);
  });

  it("finds the base of a magic item and keeps defences", () => {
    const t = pobItemToGame(`Rarity: MAGIC
Sturdy Leather Vest of the Fox
Evasion: 36
Item Level: 30
LevelReq: 25
Implicits: 0
+12 to Dexterity`, bases)!;
    expect(t.split("\n").slice(0, 3)).toEqual(["Item Class: Body Armours", "Rarity: Magic", "Sturdy Leather Vest of the Fox"]);
    expect(t).toContain("Evasion Rating: 36");
    expect(parseItem(t, modsJson as unknown as ModDb)!.slot).toBe("body");
  });

  it("skips what it can't place", () => {
    expect(pobItemToGame("Rarity: MAGIC\nInvestigator's Sapphire Charm of the Wide\nImplicits: 0", bases)).toBeNull();
    expect(pobItemToGame("not an item", bases)).toBeNull();
  });
});

it("knows the bases only uniques use", () => {
  const t = pobItemToGame("Rarity: UNIQUE\nSeven-League Step\nFeatherweight Boots\nItem Level: 80\nImplicits: 0\n40% increased Movement Speed", bases)!;
  expect(t.split("\n")[0]).toBe("Item Class: Boots");
});
