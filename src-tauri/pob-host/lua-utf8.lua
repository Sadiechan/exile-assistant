-- Stand-in for the lua-utf8 C module. PoB uses it to group digits and move
-- the caret in text boxes; headless, plain string functions do (digits are ASCII).
return {
	find = string.find, gsub = string.gsub, match = string.match, sub = string.sub, reverse = string.reverse,
	next = function(s, i, dir)
		local j = i + (dir or 1)
		if j < 1 or j > #s then return nil end
		return j
	end,
}
