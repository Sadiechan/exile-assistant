-- ExileAssistant's bridge to Path of Building. Loaded after PoB's
-- HeadlessWrapper.lua; the app calls ea_setup and ea_compare with JSON.
-- Pure glue: every number comes from PoB's own calculations.
local dkjson = require "dkjson"

-- The overlay's gear slots -> PoB's slot names.
local SLOT = {
	weapon = "Weapon 1", offhand = "Weapon 2", helmet = "Helmet", body = "Body Armour",
	gloves = "Gloves", boots = "Boots", belt = "Belt", amulet = "Amulet", ring1 = "Ring 1", ring2 = "Ring 2",
}

local function num(x)
	if type(x) ~= "number" or x ~= x or x == math.huge or x == -math.huge then return 0 end
	return x
end

-- Hits plus damage over time. PoB's CombinedDPS can leave poison out (Viper
-- Strike: 54 combined, 183 hit + 609 poison), so take the larger of the two.
local function damage(o)
	local full = num(o.FullDPS ~= nil and o.FullDPS > 0 and o.FullDPS or o.CombinedDPS)
	return math.max(full, num(o.TotalDPS) + num(o.TotalDotDPS))
end

local function stats(o)
	return {
		dps = damage(o),
		hit = num(o.AverageHit or o.AverageDamage),
		speed = num(o.Speed),
		life = num(o.Life), es = num(o.EnergyShield), mana = num(o.Mana), spirit = num(o.Spirit),
		armour = num(o.Armour), evasion = num(o.Evasion),
		fire = num(o.FireResist), cold = num(o.ColdResist), lightning = num(o.LightningResist), chaos = num(o.ChaosResist),
		ehp = num(o.TotalEHP),
		str = num(o.Str), dex = num(o.Dex), int = num(o.Int),
	}
end

local function itemFrom(raw)
	local ok, item = pcall(function() return new("Item"):Item(raw) end)
	if ok and item and item.base then
		item:BuildModList()
		return item
	end
	return nil
end

local equipped = {}
local setupSkills, setupBoss = {}, "None"

local function useSkills(list)
	build.skillsTab.socketGroupList = {}
	for _, text in ipairs(list) do
		if text ~= "" then build.skillsTab:PasteSocketGroup(text) end
	end
	build.mainSocketGroup = 1
end

local function calc(boss)
	build.configTab.input.enemyIsBoss = boss
	build.configTab:BuildModList()
	build.buildFlag = true
	runCallback("OnFrame")
	return build.calcsTab.mainOutput
end

--- c: { className, ascendancy?, level, nodes = {ids}, gear = { slot = raw },
---      skills = { "PoB socket group text", ... } (main skill first), boss?, resPenalty? (0..-60),
---      act? (nil in the endgame), areaLevel? : quest rewards (resists, Spirit) count up to there }
function ea_setup(json)
	local c = dkjson.decode(json)
	newBuild()
	build.characterLevel = c.level or 1
	build.characterLevelAutoMode = false
	-- Nodes with a choice (Lucid Dreaming's flame colour): node id -> PoB effect id.
	local overrides = {}
	for id, effect in pairs(c.variants or {}) do overrides[tonumber(id)] = { variantEffectId = effect } end
	build.spec:ImportFromNodeList(c.ascendancy or c.className, nil, nil, nil, c.nodes or {}, {}, overrides, {})
	equipped = {}
	local skipped = {}
	for slot, raw in pairs(c.gear or {}) do
		local item = SLOT[slot] and itemFrom(raw)
		if item then
			build.itemsTab:AddItem(item, true)
			build.itemsTab.slots[SLOT[slot]]:SetSelItemId(item.id)
			equipped[slot] = item
		else
			skipped[#skipped + 1] = slot
		end
	end
	setupSkills, setupBoss = c.skills or {}, c.boss or "None"
	useSkills(setupSkills)
	build.configTab.input.enemyIsBoss = setupBoss
	if c.resPenalty then build.configTab.input.resistancePenalty = c.resPenalty end
	-- Any other PoB config option, by its name (purpleFlameStacks = 5...).
	for k, v in pairs(c.config or {}) do build.configTab.input[k] = v end
	if c.areaLevel then
		-- PoB counts every quest reward by default: only those you have reached count here.
		local act = c.act ~= dkjson.null and c.act or nil
		for _, q in ipairs(data.questRewards) do
			if q.useConfig ~= false and q.Stat then
				local reached
				if act == nil then
					reached = c.areaLevel >= 65 or (q.AreaLevel or 0) <= c.areaLevel
				else
					reached = q.Act < act or (q.Act == act and (q.AreaLevel or 0) <= c.areaLevel)
				end
				build.configTab.input["quest" .. q.Description .. q.Area .. q.Info] = reached
			end
		end
	end
	build.configTab:BuildModList()
	build.buildFlag = true
	runCallback("OnFrame")
	return dkjson.encode({ stats = stats(build.calcsTab.mainOutput), skipped = skipped })
end

--- Stats with `raw` in `slot` instead of what's there, next to the current ones.
function ea_compare(slot, raw)
	local item = itemFrom(raw)
	if not item or not SLOT[slot] then return dkjson.encode({ error = "PoB couldn't read this item" }) end
	local calcFunc = build.calcsTab:GetMiscCalculator()
	local out = calcFunc({ repSlotName = SLOT[slot], repItem = item })
	return dkjson.encode({ before = stats(build.calcsTab.mainOutput), after = stats(out) })
end

--- DPS of each skill (a PoB socket group text) on the current character, on
--- normal monsters and on a boss. The character's own skills are put back after.
function ea_rate(json)
	local list = dkjson.decode(json) or {}
	local out = {}
	for i, text in ipairs(list) do
		useSkills({ text })
		local clear = stats(calc("None"))
		local boss = stats(calc("Boss"))
		out[i] = { clear = clear.dps, boss = boss.dps, hit = boss.hit, speed = boss.speed }
	end
	useSkills(setupSkills)
	calc(setupBoss)
	return dkjson.encode({ rates = out })
end
