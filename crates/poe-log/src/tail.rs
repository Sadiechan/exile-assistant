use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// Bytes del final del log que se releen al arrancar para recuperar la zona y
/// el nivel actuales. El fichero crece sin límite (el de Teyo pesa 111 MB),
/// así que nunca se lee entero.
pub const DEFAULT_RECOVERY_BYTES: u64 = 2 * 1024 * 1024;

/// Sigue un fichero de log que crece, como `tail -f`.
///
/// Se reabre en cada lectura para no bloquear el fichero al juego en Windows
/// y para detectar si se ha truncado o recreado.
pub struct LogTail {
    path: PathBuf,
    offset: u64,
    partial: String,
}

impl LogTail {
    /// Empieza al final del fichero, sin leer el histórico.
    pub fn from_end(path: impl AsRef<Path>) -> io::Result<Self> {
        let path = path.as_ref().to_path_buf();
        let offset = std::fs::metadata(&path)?.len();
        Ok(Self {
            path,
            offset,
            partial: String::new(),
        })
    }

    /// Devuelve las líneas completas de los últimos `bytes` del fichero y deja
    /// el cursor al final. Sirve para recuperar el estado al arrancar.
    pub fn recover(path: impl AsRef<Path>, bytes: u64) -> io::Result<(Self, Vec<String>)> {
        let path = path.as_ref().to_path_buf();
        let len = std::fs::metadata(&path)?.len();
        let start = len.saturating_sub(bytes);
        let mut f = File::open(&path)?;
        f.seek(SeekFrom::Start(start))?;
        let mut buf = Vec::with_capacity((len - start) as usize);
        f.take(len - start).read_to_end(&mut buf)?;
        let text = String::from_utf8_lossy(&buf);
        let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
        // Si no empezamos en 0, la primera línea puede estar cortada.
        if start > 0 && !lines.is_empty() {
            lines.remove(0);
        }
        // Si el fichero no acaba en salto de línea, la última está a medias.
        let mut partial = String::new();
        if !buf.ends_with(b"\n") {
            partial = lines.pop().unwrap_or_default();
        }
        Ok((
            Self {
                path,
                offset: len,
                partial,
            },
            lines,
        ))
    }

    /// Lee las líneas nuevas desde la última llamada.
    pub fn poll(&mut self) -> io::Result<Vec<String>> {
        let len = std::fs::metadata(&self.path)?.len();
        if len < self.offset {
            // Fichero truncado o recreado: volvemos a empezar.
            self.offset = 0;
            self.partial.clear();
        }
        if len == self.offset {
            return Ok(Vec::new());
        }
        let mut f = File::open(&self.path)?;
        f.seek(SeekFrom::Start(self.offset))?;
        let mut reader = BufReader::new(f.take(len - self.offset));
        let mut out = Vec::new();
        let mut raw = Vec::new();
        loop {
            raw.clear();
            let n = reader.read_until(b'\n', &mut raw)?;
            if n == 0 {
                break;
            }
            self.offset += n as u64;
            let chunk = String::from_utf8_lossy(&raw);
            if raw.ends_with(b"\n") {
                let mut line = std::mem::take(&mut self.partial);
                line.push_str(chunk.trim_end_matches(['\r', '\n']));
                out.push(line);
            } else {
                self.partial.push_str(&chunk);
            }
        }
        Ok(out)
    }
}
