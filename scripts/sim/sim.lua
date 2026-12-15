-- Usage: luajit -e '...' run.lua <jobs.jsonl> <out.jsonl>
local dkjson = require "dkjson"
-- Leveling simulation: for each job (character level, weapon, skill) PoB
-- computes the skill's DPS with the gem level you can have and the supports
-- that add the most damage. Run through scripts/sim/run.sh; see the README.
local jobsPath, outPath = SIM_JOBS, SIM_OUT
local WEAPON_TYPE = { Quarterstaff = "Staff" }

local baseCache = {}
local function bestBase(wtype, level)
  local key = wtype .. level
  if baseCache[key] ~= nil then return baseCache[key] end
  local t = WEAPON_TYPE[wtype] or wtype
  local best, bestDps
  for name, b in pairs(data.itemBases) do
    if b.type == t and b.weapon and not b.hidden and not b.name:find("Runeforged") and (b.req.level or 1) <= level then
      local w = b.weapon
      local dps = ((w.PhysicalMin or 0) + (w.PhysicalMax or 0) + (w.FireMin or 0) + (w.FireMax or 0) + (w.ColdMin or 0) + (w.ColdMax or 0) + (w.LightningMin or 0) + (w.LightningMax or 0) + (w.ChaosMin or 0) + (w.ChaosMax or 0)) / 2 * (w.AttackRateBase or 1)
      if not bestDps or dps > bestDps then best, bestDps = b.name, dps end
    end
  end
  baseCache[key] = best or false
  return best or false
end

local current
local function setup(level, weapon)
  local key = level .. "|" .. tostring(weapon)
  if current == key then return end
  newBuild()
  build.characterLevel = level
  build.characterLevelAutoMode = false
  if weapon then
    local base = bestBase(weapon, level)
    if base then
      build.itemsTab:CreateDisplayItemFromRaw("New Item\n" .. base)
      build.itemsTab:AddDisplayItem()
    end
  end
  build.configTab.input.enemyIsBoss = "None"
  build.configTab:BuildModList()
  runCallback("OnFrame")
  current = key
end

local function setBoss(v)
  build.configTab.input.enemyIsBoss = v
  build.configTab:BuildModList()
end

local function calc(gemLevel, skill, supports)
  build.skillsTab.socketGroupList = {}
  local lines = { skill .. " " .. gemLevel .. "/0  1" }
  for _, s in ipairs(supports) do lines[#lines + 1] = s .. " 1/0  1" end
  build.skillsTab:PasteSocketGroup(table.concat(lines, "\n"))
  build.mainSocketGroup = 1
  -- What OnFrame does for a rebuild, without the UI work and the second calculator.
  build.buildFlag = false
  wipeGlobalCache()
  build.calcsTab:BuildOutput()
  local o = build.calcsTab.mainOutput
  return o
end

local out = io.open(outPath, "w")
for line in io.lines(jobsPath) do
  local job = dkjson.decode(line)
  setup(job.level, job.weapon)
  local ok, res = pcall(function()
    local o = calc(job.gemLevel, job.skill, {})
    local base = o.CombinedDPS or 0
    local res = { level = job.level, weapon = job.weapon, skill = job.skill, gemLevel = job.gemLevel, base = base,
      hit = o.AverageHit or o.AverageDamage, speed = o.Speed, aoe = o.AreaOfEffectRadiusMetres, proj = o.ProjectileCount,
      weaponBase = job.weapon and bestBase(job.weapon, job.level) or nil }
    if base > 0 then
      local aoe0 = o.AreaOfEffectRadiusMetres or 0
      local function value(out, mode)
        local d = out.CombinedDPS or 0
        -- Clearing: monsters hit grow with the area covered, the radius squared.
        if mode == "clear" and aoe0 > 0 and (out.AreaOfEffectRadiusMetres or 0) > 0 then
          d = d * (out.AreaOfEffectRadiusMetres / aoe0) ^ 2
        end
        return d
      end
      -- One support at a time against normal monsters picks the pool;
      -- then a greedy pick for clearing and another one for bosses.
      local single = {}
      for _, s in ipairs(job.supports) do
        local d = value(calc(job.gemLevel, job.skill, { s }), "clear")
        if d > base * 1.001 then single[#single + 1] = { s, d } end
      end
      table.sort(single, function(a, b) return a[2] > b[2] end)
      local pool = {}
      for i = 1, math.min(#single, 10) do pool[i] = single[i][1] end
      local function optimise(mode)
        setBoss(mode == "boss" and "Boss" or "None")
        local chosen, best = {}, value(calc(job.gemLevel, job.skill, {}), mode)
        for _ = 1, job.sockets do
          local pick, pickD
          for _, s in ipairs(pool) do
            local used = false
            for _, c in ipairs(chosen) do if c == s then used = true end end
            if not used then
              local trial = { unpack(chosen) }
              trial[#trial + 1] = s
              local d = value(calc(job.gemLevel, job.skill, trial), mode)
              if d > (pickD or best * 1.001) then pick, pickD = s, d end
            end
          end
          if not pick then break end
          chosen[#chosen + 1] = pick
          best = pickD
        end
        local out = calc(job.gemLevel, job.skill, chosen)
        return { supports = chosen, dps = out.CombinedDPS or 0, aoe = out.AreaOfEffectRadiusMetres, proj = out.ProjectileCount, speed = out.Speed }
      end
      res.clear = optimise("clear")
      res.boss = optimise("boss")
      setBoss("None")
    end
    return res
  end)
  if not ok then
    out:write(dkjson.encode({ level = job.level, weapon = job.weapon, skill = job.skill, error = tostring(res) }), "\n")
  else
    out:write(dkjson.encode(res), "\n")
  end
  out:flush()
end
out:close()
