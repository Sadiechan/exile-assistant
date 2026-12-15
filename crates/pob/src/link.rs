//! Share links: where to download the raw PoB code for each site.
//!
//! The patterns mirror PoB-PoE2's own `Modules/BuildSiteTools.lua`, so any
//! link PoB can import, we can too.

/// If `input` is a share link we know, the URL that returns its raw code.
pub fn raw_url(input: &str) -> Option<String> {
    let s = input.trim();
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))
        .unwrap_or(s);
    let rest = rest.strip_prefix("www.").unwrap_or(rest);
    let (host, path) = rest.split_once('/')?;
    let path = path.trim_end_matches('/');
    let first = |p: &str| -> Option<String> {
        let id: String = p
            .split(['/', '?', '#'])
            .next()?
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        (!id.is_empty()).then_some(id)
    };
    match host {
        "pobb.in" => first(path).map(|id| format!("https://pobb.in/pob/{id}")),
        "maxroll.gg" => first(path.strip_prefix("poe2/pob/")?)
            .map(|id| format!("https://maxroll.gg/poe2/api/pob/{id}")),
        "poe.ninja" => first(path.strip_prefix("poe2/pob/")?)
            .map(|id| format!("https://poe.ninja/poe2/pob/raw/{id}")),
        "pob.codes" => first(path.strip_prefix("b/")?)
            .map(|id| format!("https://api.pob.codes/{id}/raw")),
        "poe2db.tw" => first(path.strip_prefix("pob/")?)
            .map(|id| format!("https://poe2db.tw/pob/{id}/raw")),
        "pastebin.com" => first(path).map(|id| format!("https://pastebin.com/raw/{id}")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::raw_url;

    #[test]
    fn known_sites() {
        let cases = [
            ("https://pobb.in/AbC-12_x", "https://pobb.in/pob/AbC-12_x"),
            ("pobb.in/AbC12/", "https://pobb.in/pob/AbC12"),
            ("https://maxroll.gg/poe2/pob/xyz123", "https://maxroll.gg/poe2/api/pob/xyz123"),
            ("https://poe.ninja/poe2/pob/1a2b", "https://poe.ninja/poe2/pob/raw/1a2b"),
            ("https://pob.codes/b/q9w8?x=1", "https://api.pob.codes/q9w8/raw"),
            ("https://poe2db.tw/pob/abc", "https://poe2db.tw/pob/abc/raw"),
            ("https://pastebin.com/zzz", "https://pastebin.com/raw/zzz"),
        ];
        for (input, want) in cases {
            assert_eq!(raw_url(input).as_deref(), Some(want), "{input}");
        }
    }

    #[test]
    fn not_links() {
        assert_eq!(raw_url("eNrtWVtv2zYU"), None);
        assert_eq!(raw_url("https://example.com/abc"), None);
        assert_eq!(raw_url("https://maxroll.gg/poe2/build-guides/x"), None);
    }
}
