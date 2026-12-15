//! Loads Path of Building builds for the planner, from a pasted code or a share link.

use std::time::Duration;

const USER_AGENT: &str = concat!("ExileAssistant/", env!("CARGO_PKG_VERSION"));

fn download(url: &str) -> Result<String, String> {
    let resp = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .user_agent(USER_AGENT)
        .build()
        .get(url)
        .call()
        .map_err(|e| format!("Could not download the build: {e}"))?;
    resp.into_string()
        .map_err(|e| format!("Could not read the build: {e}"))
}

/// Accepts a PoB code or a link from pobb.in, maxroll, poe.ninja, pob.codes,
/// poe2db or pastebin, and returns the parsed build.
pub fn load(input: &str) -> Result<pob::Build, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Paste a Path of Building code or link first.".into());
    }
    let code = match pob::link::raw_url(input) {
        Some(url) => download(&url)?,
        None if input.starts_with("http") => {
            return Err("That link is not from a site we can import from yet.".into())
        }
        None => input.to_owned(),
    };
    pob::parse_code(&code).map_err(|e| format!("Could not import: {e}."))
}
