//! Reads files the user picked with Android's pickers (`content://` addresses).
//!
//! The provider hands out a file descriptor. Asking for one per 512 KiB part would be slow, so an open
//! source is kept until the upload ends. Online providers can hand out a pipe, which cannot jump to an
//! offset. Such a file is copied into the app's cache first, and the copy is removed with the source.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Seek, SeekFrom};
use std::os::unix::fs::FileExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

/// Uploads run at most two at a time, plus one for Folder Sync and one for hashing.
const MAX_OPEN: usize = 6;
/// The page asks for 512 KiB parts. The ceiling keeps a faulty page from asking for gigabytes.
const MAX_READ: u64 = 8 * 1024 * 1024;

pub struct Source {
    file: File,
    len: u64,
    copy: Option<PathBuf>,
}

impl Source {
    fn new(mut file: File, copy_to: &Path) -> Result<Self, String> {
        // A content URI that can report its length is streamed. Seeking to the end first
        // can read an entire pipe, so that is only the fallback.
        if let Ok(meta) = file.metadata() {
            let len = meta.len();
            if len > 0 {
                let mut probe = [0u8; 1];
                if file.read_exact_at(&mut probe, 0).is_ok() {
                    return Ok(Self { file, len, copy: None });
                }
            } else if let Ok(seek_len) = file.seek(SeekFrom::End(0)) {
                return Ok(Self { file, len: seek_len, copy: None });
            }
        } else if let Ok(len) = file.seek(SeekFrom::End(0)) {
            return Ok(Self { file, len, copy: None });
        }
        if let Ok(len) = file.seek(SeekFrom::End(0)) {
            return Ok(Self { file, len, copy: None });
        }
        // Not seekable, so stream it into a private copy.
        if let Some(parent) = copy_to.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Cannot create the upload cache: {e}"))?;
        }
        let result = (|| -> std::io::Result<(File, u64)> {
            let mut out = std::fs::OpenOptions::new()
                .create(true)
                .truncate(true)
                .read(true)
                .write(true)
                .open(copy_to)?;
            let len = std::io::copy(&mut file, &mut out)?;
            Ok((out, len))
        })();
        match result {
            Ok((file, len)) => Ok(Self { file, len, copy: Some(copy_to.to_path_buf()) }),
            Err(e) => {
                let _ = std::fs::remove_file(copy_to);
                Err(format!("Cannot read the picked file: {e}"))
            }
        }
    }

    pub fn len(&self) -> u64 {
        self.len
    }

    pub fn read(&self, offset: u64, length: u64) -> Result<Vec<u8>, String> {
        let length = length.min(MAX_READ);
        let end = offset.checked_add(length).ok_or("The requested range is not valid")?;
        if end > self.len {
            return Err(format!("read({length} bytes @{offset}) is out of bounds ({} bytes)", self.len));
        }
        let mut buffer = vec![0u8; length as usize];
        self.file
            .read_exact_at(&mut buffer, offset)
            .map_err(|e| format!("read({length} bytes @{offset}) failed: {e}"))?;
        Ok(buffer)
    }
}

impl Drop for Source {
    fn drop(&mut self) {
        if let Some(copy) = &self.copy {
            let _ = std::fs::remove_file(copy);
        }
    }
}

struct Entry {
    source: Arc<Source>,
    last_use: u64,
}

#[derive(Default)]
struct Open {
    entries: HashMap<String, Entry>,
    clock: u64,
    copies: u64,
}

/// The sources that are open right now, by address.
#[derive(Default)]
pub struct Sources {
    open: Mutex<Open>,
}

impl Sources {
    fn lock(&self) -> MutexGuard<'_, Open> {
        self.open.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Returns the open source, or opens it. `cache` is the folder for copies of files that cannot seek.
    pub fn get(
        &self,
        uri: &str,
        cache: &Path,
        open: impl FnOnce() -> Result<File, String>,
    ) -> Result<Arc<Source>, String> {
        let copy_to = {
            let mut state = self.lock();
            state.clock += 1;
            let now = state.clock;
            if let Some(entry) = state.entries.get_mut(uri) {
                entry.last_use = now;
                return Ok(entry.source.clone());
            }
            state.copies += 1;
            cache.join(format!("source-{}.bin", state.copies))
        };
        // Opening can take seconds with an online provider, so the lock is not held meanwhile.
        let source = Arc::new(Source::new(open()?, &copy_to)?);
        let mut state = self.lock();
        while state.entries.len() >= MAX_OPEN {
            let oldest = state.entries.iter().min_by_key(|(_, e)| e.last_use).map(|(k, _)| k.clone());
            match oldest {
                Some(key) => state.entries.remove(&key),
                None => break,
            };
        }
        let last_use = state.clock;
        state.entries.insert(uri.to_string(), Entry { source: source.clone(), last_use });
        Ok(source)
    }

    /// Closes a source. Reads that are still running finish on their own copy of the handle.
    pub fn release(&self, uri: &str) {
        self.lock().entries.remove(uri);
    }
}

/// Removes copies left behind when the app was stopped in the middle of an upload.
pub fn clear_cache(cache: &Path) {
    let Ok(entries) = std::fs::read_dir(cache) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("source-") && name.ends_with(".bin") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::os::fd::OwnedFd;
    use std::os::unix::net::UnixStream;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn temp_dir(tag: &str) -> PathBuf {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "teledrive-source-{tag}-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn file_with(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn reads_ranges_and_opens_a_source_once() {
        let dir = temp_dir("ranges");
        let path = file_with(&dir, "a.bin", b"0123456789");
        let sources = Sources::default();
        let opened = AtomicUsize::new(0);
        let get = || {
            sources.get("content://a", &dir, || {
                opened.fetch_add(1, Ordering::Relaxed);
                File::open(&path).map_err(|e| e.to_string())
            })
        };
        assert_eq!(get().unwrap().read(0, 4).unwrap(), b"0123");
        assert_eq!(get().unwrap().read(6, 4).unwrap(), b"6789");
        assert_eq!(get().unwrap().len(), 10);
        assert_eq!(opened.load(Ordering::Relaxed), 1);
        sources.release("content://a");
        assert_eq!(get().unwrap().read(9, 1).unwrap(), b"9");
        assert_eq!(opened.load(Ordering::Relaxed), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuses_ranges_outside_the_file() {
        let dir = temp_dir("bounds");
        let path = file_with(&dir, "a.bin", b"0123456789");
        let source = Source::new(File::open(path).unwrap(), &dir.join("copy")).unwrap();
        assert!(source.read(8, 4).is_err());
        assert!(source.read(11, 0).is_err());
        assert!(source.read(u64::MAX, 2).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copies_a_source_that_cannot_seek_and_removes_the_copy() {
        let dir = temp_dir("pipe");
        let cache = dir.join("cache");
        let (mut writer, reader) = UnixStream::pair().unwrap();
        let payload: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        let sent = payload.clone();
        let sender = std::thread::spawn(move || writer.write_all(&sent).unwrap());
        let sources = Sources::default();
        let source = sources
            .get("content://online", &cache, || Ok(File::from(OwnedFd::from(reader))))
            .unwrap();
        sender.join().unwrap();
        assert_eq!(source.len(), payload.len() as u64);
        assert_eq!(source.read(150_000, 1_000).unwrap(), &payload[150_000..151_000]);
        assert_eq!(std::fs::read_dir(&cache).unwrap().count(), 1);
        sources.release("content://online");
        assert_eq!(source.read(0, 3).unwrap(), &payload[..3], "a running read keeps its handle");
        drop(source);
        assert_eq!(std::fs::read_dir(&cache).unwrap().count(), 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_a_limited_number_of_sources_open() {
        let dir = temp_dir("limit");
        let sources = Sources::default();
        for i in 0..MAX_OPEN + 3 {
            let path = file_with(&dir, &format!("{i}.bin"), &[i as u8]);
            sources
                .get(&format!("content://{i}"), &dir, || File::open(&path).map_err(|e| e.to_string()))
                .unwrap();
        }
        let state = sources.lock();
        assert_eq!(state.entries.len(), MAX_OPEN);
        assert!(!state.entries.contains_key("content://0"), "the longest unused source is closed first");
        drop(state);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn clears_only_its_own_leftovers() {
        let dir = temp_dir("leftovers");
        file_with(&dir, "source-7.bin", b"x");
        file_with(&dir, "keep.bin", b"x");
        clear_cache(&dir);
        assert!(!dir.join("source-7.bin").exists());
        assert!(dir.join("keep.bin").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_source_that_cannot_be_opened_is_reported() {
        let dir = temp_dir("error");
        let sources = Sources::default();
        let result = sources.get("content://gone", &dir, || Err("permission denied".to_string()));
        assert_eq!(result.err().unwrap(), "permission denied");
        assert!(sources.lock().entries.is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
