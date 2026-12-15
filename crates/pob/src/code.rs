use crate::Error;
use base64::engine::general_purpose::{GeneralPurpose, GeneralPurposeConfig};
use base64::engine::DecodePaddingMode;
use base64::{alphabet, Engine};
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use std::io::{Read, Write};

/// URL-safe alphabet; PoB writes padding, some sites strip it.
const B64: GeneralPurpose = GeneralPurpose::new(
    &alphabet::URL_SAFE,
    GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent),
);

/// Turns a PoB code into the build XML.
pub fn decode(code: &str) -> Result<String, Error> {
    // Codes pasted from chat or forums often carry line breaks or spaces, and
    // older tools used the standard alphabet.
    let clean: String = code
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            '+' => '-',
            '/' => '_',
            c => c,
        })
        .collect();
    if clean.is_empty() {
        return Err(Error::BadCode("empty".into()));
    }
    let bytes = B64.decode(clean).map_err(|e| Error::BadCode(e.to_string()))?;
    let mut xml = String::new();
    ZlibDecoder::new(&bytes[..])
        .read_to_string(&mut xml)
        .map_err(|e| Error::BadCode(e.to_string()))?;
    Ok(xml)
}

/// Turns build XML into a PoB code (used by tests and, later, export).
pub fn encode(xml: &str) -> String {
    let mut z = ZlibEncoder::new(Vec::new(), Compression::default());
    z.write_all(xml.as_bytes()).expect("writing to a Vec cannot fail");
    B64.encode(z.finish().expect("writing to a Vec cannot fail"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let xml = "<PathOfBuilding2><Build level=\"1\"/></PathOfBuilding2>";
        assert_eq!(decode(&encode(xml)).unwrap(), xml);
    }

    #[test]
    fn tolerates_whitespace_and_standard_alphabet() {
        let xml = "<PathOfBuilding2>".repeat(40);
        let code = encode(&xml).replace('-', "+").replace('_', "/");
        let wrapped = format!("  {}\n{}  ", &code[..20], &code[20..]);
        assert_eq!(decode(&wrapped).unwrap(), xml);
    }

    #[test]
    fn rejects_garbage() {
        assert!(decode("hello world!").is_err());
        assert!(decode("").is_err());
    }
}
