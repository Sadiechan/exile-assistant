-- Stand-in for sha2: PoB only needs it to sign in to the game's API, which the overlay doesn't use.
return { hex_to_bin = function(s) return s end, sha256 = function(s) return s end }
