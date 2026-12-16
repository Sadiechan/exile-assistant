import { describe, expect, it } from "vitest";
import { gearFlatEs, keystoneNeed } from "./needs";

describe("keystone needs", () => {
  it("counts flat Energy Shield on gear", () => {
    const helmet = "Item Class: Helmets\nRarity: Rare\nX\nIron Cap\n--------\nEnergy Shield: 9\nEvasion Rating: 40\n--------\n+12 to maximum Energy Shield";
    const ring = "Item Class: Rings\nRarity: Magic\nRing\n--------\n+20 to maximum Energy Shield";
    const boots = "Item Class: Boots\nRarity: Normal\nLeather Boots\n--------\nEvasion Rating: 30";
    // The helmet's +12 is already in its "Energy Shield: 9" line.
    expect(gearFlatEs([helmet, ring, boots])).toBe(29);
  });

  it("holds Chaos Inoculation until ES covers your Life, with the flat ES to get", () => {
    // Teyo at 36: 600 Life, 35 ES, 9 flat ES on gear.
    const n = keystoneNeed("Chaos Inoculation", { life: 600, es: 35, mana: 246 }, 9)!;
    expect(n.met).toBe(false);
    expect(n.text).toContain("at least 600 Energy Shield");
    expect(n.text).toContain("about 574 flat ES on gear (565 more)");
  });

  it("takes Chaos Inoculation once ES covers Life, or when you already have it", () => {
    expect(keystoneNeed("Chaos Inoculation", { life: 600, es: 650, mana: 100 }, 400)!.met).toBe(true);
    expect(keystoneNeed("Chaos Inoculation", { life: 1, es: 700, mana: 100 }, 400)!.met).toBe(true);
  });

  it("leaves keystones without needs alone, and waits for PoB", () => {
    expect(keystoneNeed("Iron Reflexes", { life: 600, es: 0, mana: 100 }, 0)).toBeNull();
    expect(keystoneNeed("Chaos Inoculation", null, 0)!.met).toBe(false);
    expect(keystoneNeed("Pain Attunement", { life: 600, es: 0, mana: 100 }, 0)!.met).toBe(false);
  });
});
