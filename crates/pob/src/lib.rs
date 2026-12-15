//! Reads Path of Building (PoE 2) builds.
//!
//! A PoB code is the build's XML, zlib-compressed and base64-encoded with the
//! URL-safe alphabet. Share sites (pobb.in, maxroll, poe.ninja...) serve that
//! same code from a "raw" URL, which [`link::raw_url`] works out.

pub mod build;
pub mod code;
pub mod link;

pub use build::{parse_xml, Build, Gem, SkillGroup, SkillSet, TreeSpec};
pub use code::{decode, encode};

#[derive(Debug)]
pub enum Error {
    /// The text is not valid base64 or zlib data.
    BadCode(String),
    /// The decoded text is not a PoB build.
    BadXml(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::BadCode(e) => write!(f, "not a Path of Building code ({e})"),
            Error::BadXml(e) => write!(f, "not a Path of Building build ({e})"),
        }
    }
}

impl std::error::Error for Error {}

/// Decodes a PoB code and parses the build in one step.
pub fn parse_code(code: &str) -> Result<Build, Error> {
    parse_xml(&decode(code)?)
}
