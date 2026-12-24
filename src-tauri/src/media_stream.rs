//! Plays a Telegram video while it is still downloading.
//!
//! The Telegram session lives in the page, so native code cannot fetch the video itself:
//!
//! 1. The page opens a stream and points `<video>` at `tdstream://localhost/<id>`.
//! 2. The player asks this protocol for byte ranges. Parts that are already on disk are answered
//!    at once. For missing parts the page is told which ones to fetch, most urgent first.
//! 3. The page downloads those parts from Telegram and hands them over with `media_stream_put`.
//!
//! Only the parts the player needs are fetched, so playback starts without the whole file and a
//! seek jumps straight to the new position. Disk use has a fixed limit: a file that fits is kept
//! whole and becomes a normal cached file, a larger one reuses the space of its oldest parts.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State, UriSchemeContext, UriSchemeResponder};

pub const SCHEME: &str = "tdstream";

/// Size of one part. Telegram accepts it as a request size, and it arrives quickly on slow links.
const CHUNK: u64 = 256 * 1024;
/// Largest single answer. The WebView keeps an answer in memory and asks again for the rest.
const MAX_BODY: u64 = 1024 * 1024;
/// Parts fetched ahead of the player (4 MiB).
const READ_AHEAD: u32 = 16;
/// A stream always gets at least this many parts of disk space (16 MiB).
const MIN_SLOTS: u32 = 64;
/// The list of stored parts is saved after this many new parts, so a killed app keeps its progress.
const SAVE_EVERY: u32 = 32;
/// How often a waiting player repeats its request to the page.
const REPEAT_DEMAND: Duration = Duration::from_millis(1500);
/// How long an answer may be held back. Android drops a request after 30 seconds, and the player
/// repeats a dropped request by itself.
const MAX_WAIT: Duration = if cfg!(target_os = "android") {
    Duration::from_secs(8)
} else {
    Duration::from_secs(20)
};

/// Tells the page which parts to fetch.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Demand {
    /// The part the player is waiting for right now.
    waiting: Option<u32>,
    /// Missing parts from the playback position onwards, nearest first.
    missing: Vec<u32>,
}

/// What is stored in the data file. Saved next to it, so reopening a video continues from disk.
#[derive(Serialize, Deserialize)]
struct SavedParts {
    size: u64,
    chunk: u64,
    slots: u32,
    /// Pairs of part number and slot number.
    parts: Vec<(u32, u32)>,
}

/// Parts of one video on disk. Slot `n` is the space at `n * CHUNK` in the data file. When every
/// part fits, part `n` lives in slot `n`, so a finished data file is the video itself.
struct PartStore {
    size: u64,
    path: PathBuf,
    file: File,
    slot_of: HashMap<u32, u32>,
    part_in: Vec<Option<u32>>,
    last_used: Vec<u64>,
    clock: u64,
    unsaved: u32,
}

fn list_path(data: &Path) -> PathBuf {
    let mut name = data.as_os_str().to_owned();
    name.push(".map");
    PathBuf::from(name)
}

fn io_err(action: &str, path: &Path, e: std::io::Error) -> String {
    format!("Failed to {action} {}: {e}", path.display())
}

impl PartStore {
    fn open(path: PathBuf, size: u64, max_bytes: u64) -> Result<Self, String> {
        if size == 0 {
            return Err("The video is empty".to_string());
        }
        let total = u32::try_from(size.div_ceil(CHUNK)).map_err(|_| "The video is too large".to_string())?;
        let room = u32::try_from(max_bytes / CHUNK).unwrap_or(u32::MAX).max(MIN_SLOTS);
        let slots = total.min(room);

        let saved = std::fs::read(list_path(&path))
            .ok()
            .and_then(|raw| serde_json::from_slice::<SavedParts>(&raw).ok())
            .filter(|s| s.size == size && s.chunk == CHUNK && s.slots == slots);
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .truncate(saved.is_none())
            .open(&path)
            .map_err(|e| io_err("open", &path, e))?;
        let on_disk = file.seek(SeekFrom::End(0)).map_err(|e| io_err("read", &path, e))?;

        let mut store = Self {
            size,
            path,
            file,
            slot_of: HashMap::new(),
            part_in: vec![None; slots as usize],
            last_used: vec![0; slots as usize],
            clock: 0,
            unsaved: 0,
        };
        for (part, slot) in saved.map(|s| s.parts).unwrap_or_default() {
            let fits = part < total
                && slot < slots
                && (!store.keeps_everything() || part == slot)
                && u64::from(slot) * CHUNK + store.part_len(part) <= on_disk;
            if fits && store.part_in[slot as usize].is_none() && !store.slot_of.contains_key(&part) {
                store.part_in[slot as usize] = Some(part);
                store.slot_of.insert(part, slot);
            }
        }
        if !store.keeps_everything() {
            // Slots are reused from here on, so a list left behind by a crash would be wrong.
            let _ = std::fs::remove_file(list_path(&store.path));
        }
        Ok(store)
    }

    fn total(&self) -> u32 {
        self.size.div_ceil(CHUNK) as u32
    }

    fn part_len(&self, part: u32) -> u64 {
        CHUNK.min(self.size - u64::from(part) * CHUNK)
    }

    fn keeps_everything(&self) -> bool {
        self.part_in.len() as u32 == self.total()
    }

    fn is_complete(&self) -> bool {
        self.keeps_everything() && self.slot_of.len() as u32 == self.total()
    }

    fn touch(&mut self, slot: u32) {
        self.clock += 1;
        self.last_used[slot as usize] = self.clock;
    }

    fn put(&mut self, part: u32, data: &[u8]) -> Result<(), String> {
        if part >= self.total() || data.len() as u64 != self.part_len(part) {
            return Err(format!("Part {part} does not fit this video ({} bytes)", data.len()));
        }
        if self.slot_of.contains_key(&part) {
            return Ok(());
        }
        let slot = if self.keeps_everything() {
            part
        } else {
            // An empty slot was never used (0), so it is taken before any stored part.
            let oldest = (0..self.last_used.len()).min_by_key(|&i| self.last_used[i]).unwrap_or(0);
            oldest as u32
        };
        if let Some(old) = self.part_in[slot as usize].take() {
            self.slot_of.remove(&old);
        }
        self.file
            .seek(SeekFrom::Start(u64::from(slot) * CHUNK))
            .and_then(|_| self.file.write_all(data))
            .map_err(|e| io_err("write", &self.path, e))?;
        self.part_in[slot as usize] = Some(part);
        self.slot_of.insert(part, slot);
        self.touch(slot);
        self.unsaved += 1;
        if self.unsaved >= SAVE_EVERY && self.keeps_everything() {
            self.save_list()?;
        }
        Ok(())
    }

    /// Bytes from `start` on, up to `end` (inclusive), as far as they are stored without a gap.
    fn read(&mut self, start: u64, end: u64) -> Result<Option<Vec<u8>>, String> {
        let end = end.min(self.size - 1).min(start + MAX_BODY - 1);
        let mut out = Vec::new();
        let mut at = start;
        while at <= end {
            let part = (at / CHUNK) as u32;
            let Some(&slot) = self.slot_of.get(&part) else { break };
            let inside = at % CHUNK;
            let len = (self.part_len(part) - inside).min(end - at + 1) as usize;
            let from = out.len();
            out.resize(from + len, 0);
            self.file
                .seek(SeekFrom::Start(u64::from(slot) * CHUNK + inside))
                .and_then(|_| self.file.read_exact(&mut out[from..]))
                .map_err(|e| io_err("read", &self.path, e))?;
            self.touch(slot);
            at += len as u64;
        }
        Ok((!out.is_empty()).then_some(out))
    }

    fn missing_from(&self, position: u64) -> Vec<u32> {
        let first = (position / CHUNK) as u32;
        let last = first.saturating_add(READ_AHEAD).min(self.total());
        (first..last).filter(|part| !self.slot_of.contains_key(part)).collect()
    }

    fn save_list(&mut self) -> Result<(), String> {
        self.unsaved = 0;
        self.file.sync_data().map_err(|e| io_err("save", &self.path, e))?;
        let list = SavedParts {
            size: self.size,
            chunk: CHUNK,
            slots: self.part_in.len() as u32,
            parts: self.slot_of.iter().map(|(&part, &slot)| (part, slot)).collect(),
        };
        let raw = serde_json::to_vec(&list).map_err(|e| format!("Failed to save the part list: {e}"))?;
        crate::atomic_write_with_perms(&list_path(&self.path), &raw, false)
    }
}

type OnDemand = Box<dyn Fn(Demand) + Send + Sync>;

/// One open video.
struct Stream {
    mime: String,
    size: u64,
    /// Where a completely downloaded video goes. The preview finds it there without this module.
    finished_path: PathBuf,
    /// `None` once the stream is closed.
    store: Mutex<Option<PartStore>>,
    changed: tokio::sync::Notify,
    on_demand: Mutex<OnDemand>,
    /// Set once the player received data. It tells a wrong format from an unreachable stream.
    served: AtomicBool,
}

enum Piece {
    Ready(Vec<u8>),
    /// Nothing arrived in time. The player may ask again.
    NotYet,
    Closed,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Stream {
    fn put(&self, part: u32, data: &[u8]) -> Result<(), String> {
        {
            let mut store = lock(&self.store);
            store.as_mut().ok_or("The video was closed")?.put(part, data)?;
        }
        self.changed.notify_waiters();
        Ok(())
    }

    fn demand(&self, position: u64, waiting: bool) {
        let missing = match lock(&self.store).as_ref() {
            Some(store) => store.missing_from(position),
            None => return,
        };
        if missing.is_empty() {
            return;
        }
        let waiting = waiting.then_some((position / CHUNK) as u32);
        lock(&self.on_demand)(Demand { waiting, missing });
    }

    fn try_read(&self, start: u64, end: u64) -> Result<Piece, String> {
        match lock(&self.store).as_mut() {
            Some(store) => Ok(store.read(start, end)?.map_or(Piece::NotYet, Piece::Ready)),
            None => Ok(Piece::Closed),
        }
    }

    /// Waits until the bytes at `start` are there, and asks the page for them meanwhile.
    async fn read(&self, start: u64, end: u64, wait: Duration) -> Result<Piece, String> {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            // Registered before looking, so a part that arrives in between is not missed.
            let changed = self.changed.notified();
            tokio::pin!(changed);
            changed.as_mut().enable();
            match self.try_read(start, end)? {
                Piece::NotYet => {}
                done => {
                    if let Piece::Ready(bytes) = &done {
                        self.demand((start + bytes.len() as u64).min(self.size - 1), false);
                    }
                    return Ok(done);
                }
            }
            if tokio::time::Instant::now() >= deadline {
                return Ok(Piece::NotYet);
            }
            self.demand(start, true);
            let repeat = tokio::time::Instant::now() + REPEAT_DEMAND;
            // Other parts wake this up too. Then the loop looks again and keeps waiting.
            let _ = tokio::time::timeout_at(repeat.min(deadline), changed).await;
        }
    }

    /// Ends the stream. A finished video becomes a normal cached file, a partial one is kept.
    fn close(&self) -> Result<(), String> {
        let store = lock(&self.store).take();
        self.changed.notify_waiters();
        let Some(mut store) = store else { return Ok(()) };
        if !store.is_complete() {
            return store.save_list();
        }
        let data = store.path.clone();
        let _ = std::fs::remove_file(list_path(&data));
        store.file.sync_data().map_err(|e| io_err("save", &data, e))?;
        drop(store);
        std::fs::rename(&data, &self.finished_path).map_err(|e| io_err("keep", &data, e))
    }
}

/// Every open video, by the random id in its address.
#[derive(Default)]
pub struct MediaStreams(Mutex<HashMap<String, Arc<Stream>>>);

impl MediaStreams {
    fn get(&self, id: &str) -> Option<Arc<Stream>> {
        lock(&self.0).get(id).cloned()
    }

    /// Files that must not be deleted, because a video is playing from them.
    pub fn files_in_use(&self) -> Vec<PathBuf> {
        lock(&self.0)
            .values()
            .filter_map(|stream| lock(&stream.store).as_ref().map(|s| s.path.clone()))
            .flat_map(|data| [list_path(&data), data])
            .collect()
    }
}

/// First and last byte of a `Range` header, or `None` when it starts after the end of the file.
/// A missing or unusual header means the whole file.
fn parse_range(value: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let all = Some((0, size - 1));
    let Some(spec) = value.and_then(|v| v.trim().strip_prefix("bytes=")) else {
        return all;
    };
    let Some((from, to)) = spec.split_once('-') else { return all };
    match (from.trim().parse::<u64>(), to.trim().parse::<u64>()) {
        (Ok(start), _) if start >= size => None,
        (Ok(start), Ok(end)) if end >= start => Some((start, end.min(size - 1))),
        (Ok(start), Err(_)) if to.trim().is_empty() => Some((start, size - 1)),
        (Err(_), Ok(0)) => None,
        (Err(_), Ok(tail)) if from.trim().is_empty() => Some((size.saturating_sub(tail), size - 1)),
        _ => all,
    }
}

fn plain(status: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = status;
    response
}

/// Answers one request of the player. `None` means "ask again".
async fn answer(stream: &Stream, range: Option<&str>, wait: Duration) -> Option<Response<Vec<u8>>> {
    let builder = Response::builder()
        .header(header::CONTENT_TYPE, stream.mime.as_str())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store")
        // Lets the page draw a frame of the video for its preview picture.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    let Some((start, end)) = parse_range(range, stream.size) else {
        return builder
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{}", stream.size))
            .body(Vec::new())
            .ok();
    };
    match stream.read(start, end, wait).await {
        Ok(Piece::Ready(bytes)) => {
            stream.served.store(true, Ordering::Relaxed);
            let last = start + bytes.len() as u64 - 1;
            builder
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_RANGE, format!("bytes {start}-{last}/{}", stream.size))
                .header(header::CONTENT_LENGTH, bytes.len())
                .body(bytes)
                .ok()
        }
        Ok(Piece::NotYet) => None,
        Ok(Piece::Closed) => Some(plain(StatusCode::GONE)),
        Err(e) => {
            eprintln!("[media_stream] {e}");
            Some(plain(StatusCode::INTERNAL_SERVER_ERROR))
        }
    }
}

pub fn handle<R: Runtime>(ctx: UriSchemeContext<'_, R>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let id = request.uri().path().trim_matches('/').to_string();
    let stream = ctx.app_handle().state::<MediaStreams>().get(&id);
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    tauri::async_runtime::spawn(async move {
        let Some(stream) = stream else {
            responder.respond(plain(StatusCode::NOT_FOUND));
            return;
        };
        match answer(&stream, range.as_deref(), MAX_WAIT).await {
            Some(response) => responder.respond(response),
            // On Android an unanswered request fails like a lost connection, and the player repeats
            // it. An error status would end playback instead.
            None if cfg!(target_os = "android") => drop(responder),
            None => responder.respond(plain(StatusCode::GATEWAY_TIMEOUT)),
        }
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedStream {
    id: String,
    chunk_size: u64,
}

fn new_id() -> Result<String, String> {
    let mut raw = [0u8; 16];
    getrandom::getrandom(&mut raw).map_err(|e| format!("No random numbers: {e}"))?;
    Ok(raw.iter().map(|b| format!("{b:02x}")).collect())
}

/// A name that is safe in a header. The player looks at the content, so a fallback is harmless.
fn safe_mime(mime: &str) -> String {
    let ok = mime.starts_with("video/") && mime.bytes().all(|b| b.is_ascii_alphanumeric() || b"/.+-".contains(&b));
    if ok { mime.to_string() } else { "video/mp4".to_string() }
}

/// Opens a video under the same cache name that the preview uses for complete files.
#[tauri::command]
pub async fn media_stream_open(
    app: AppHandle,
    streams: State<'_, MediaStreams>,
    file_name: String,
    size: u64,
    mime: String,
    on_demand: Channel<Demand>,
) -> Result<OpenedStream, String> {
    let root = crate::preview_cache_root(&app)?;
    let name = crate::sanitize_preview_cache_filename(&file_name);
    let data = root.join(crate::sanitize_preview_cache_filename(&format!("stream_{name}")));

    // Left open by a page that was reloaded. Two streams must not write to one file.
    let stale: Vec<Arc<Stream>> = {
        let mut open = lock(&streams.0);
        let ids: Vec<String> = open
            .iter()
            .filter(|(_, s)| lock(&s.store).as_ref().is_some_and(|store| store.path == data))
            .map(|(id, _)| id.clone())
            .collect();
        ids.iter().filter_map(|id| open.remove(id)).collect()
    };
    for stream in stale {
        let _ = stream.close();
    }

    let store = PartStore::open(data, size, crate::PREVIEW_CACHE_LIMIT)?;
    let id = new_id()?;
    let stream = Stream {
        mime: safe_mime(&mime),
        size,
        finished_path: root.join(name),
        store: Mutex::new(Some(store)),
        changed: tokio::sync::Notify::new(),
        on_demand: Mutex::new(Box::new(move |demand| {
            let _ = on_demand.send(demand);
        })),
        served: AtomicBool::new(false),
    };
    lock(&streams.0).insert(id.clone(), Arc::new(stream));
    Ok(OpenedStream { id, chunk_size: CHUNK })
}

/// Stores one downloaded part. Base64, because Android has no binary channel from the page.
#[tauri::command]
pub async fn media_stream_put(
    streams: State<'_, MediaStreams>,
    id: String,
    part: u32,
    data_b64: String,
) -> Result<(), String> {
    let stream = streams.get(&id).ok_or("The video was closed")?;
    tauri::async_runtime::spawn_blocking(move || stream.put(part, &crate::decode_base64(&data_b64)?))
        .await
        .map_err(|e| format!("media_stream_put join error: {e}"))?
}

/// True when the player got at least one answer with video data.
#[tauri::command]
pub fn media_stream_served(streams: State<'_, MediaStreams>, id: String) -> bool {
    streams.get(&id).is_some_and(|s| s.served.load(Ordering::Relaxed))
}

#[tauri::command]
pub async fn media_stream_close(streams: State<'_, MediaStreams>, id: String) -> Result<(), String> {
    let Some(stream) = lock(&streams.0).remove(&id) else { return Ok(()) };
    tauri::async_runtime::spawn_blocking(move || stream.close())
        .await
        .map_err(|e| format!("media_stream_close join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU32;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new() -> Self {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("td_stream_{}_{n}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn file(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn video(len: u64) -> Vec<u8> {
        (0..len).map(|i| (i * 31 + i / 977) as u8).collect()
    }

    fn part(video: &[u8], n: u32) -> &[u8] {
        let from = n as usize * CHUNK as usize;
        &video[from..video.len().min(from + CHUNK as usize)]
    }

    fn stream(dir: &TempDir, size: u64, demands: Arc<Mutex<Vec<Demand>>>) -> Stream {
        Stream {
            mime: "video/mp4".into(),
            size,
            finished_path: dir.file("clip.mp4"),
            store: Mutex::new(Some(PartStore::open(dir.file("stream_clip.mp4"), size, u64::MAX).unwrap())),
            changed: tokio::sync::Notify::new(),
            on_demand: Mutex::new(Box::new(move |d| lock(&demands).push(d))),
            served: AtomicBool::new(false),
        }
    }

    #[test]
    fn reads_only_stored_bytes_and_stops_at_a_gap() {
        let dir = TempDir::new();
        let v = video(CHUNK * 3 + 100);
        let mut store = PartStore::open(dir.file("a"), v.len() as u64, u64::MAX).unwrap();
        store.put(0, part(&v, 0)).unwrap();
        store.put(1, part(&v, 1)).unwrap();
        store.put(3, part(&v, 3)).unwrap();
        let end = v.len() as u64 - 1;
        assert_eq!(store.read(10, end).unwrap().unwrap(), &v[10..CHUNK as usize * 2]);
        assert!(store.read(CHUNK * 2, end).unwrap().is_none());
        assert_eq!(store.read(CHUNK * 3 + 5, end).unwrap().unwrap(), &v[CHUNK as usize * 3 + 5..]);
        assert_eq!(store.read(CHUNK - 2, CHUNK + 1).unwrap().unwrap(), &v[CHUNK as usize - 2..CHUNK as usize + 2]);
    }

    #[test]
    fn refuses_parts_of_the_wrong_size_or_position() {
        let dir = TempDir::new();
        let mut store = PartStore::open(dir.file("a"), CHUNK + 5, u64::MAX).unwrap();
        assert!(store.put(0, &[1, 2, 3]).is_err());
        assert!(store.put(1, &[0; 6]).is_err());
        assert!(store.put(2, &[0; 5]).is_err());
        assert!(store.put(1, &[0; 5]).is_ok());
        assert!(PartStore::open(dir.file("b"), 0, u64::MAX).is_err());
    }

    #[test]
    fn a_video_larger_than_the_limit_reuses_its_oldest_space() {
        let dir = TempDir::new();
        let total = MIN_SLOTS + 40;
        let v = video(CHUNK * u64::from(total));
        let mut store = PartStore::open(dir.file("a"), v.len() as u64, 1).unwrap();
        for n in 0..total {
            store.put(n, part(&v, n)).unwrap();
        }
        assert_eq!(std::fs::metadata(dir.file("a")).unwrap().len(), CHUNK * u64::from(MIN_SLOTS));
        assert!(store.read(0, 10).unwrap().is_none(), "the oldest part made room");
        for n in 40..total {
            let at = u64::from(n) * CHUNK;
            assert_eq!(store.read(at, at + CHUNK - 1).unwrap().unwrap(), part(&v, n));
        }
        assert!(!store.is_complete());
    }

    #[test]
    fn reopening_continues_from_disk() {
        let dir = TempDir::new();
        for max in [u64::MAX, 1] {
            let v = video(CHUNK * 100 + 7);
            let path = dir.file(&format!("a{max}"));
            let mut store = PartStore::open(path.clone(), v.len() as u64, max).unwrap();
            for n in [0, 5, 100] {
                store.put(n, part(&v, n)).unwrap();
            }
            store.save_list().unwrap();
            drop(store);
            let mut again = PartStore::open(path.clone(), v.len() as u64, max).unwrap();
            assert_eq!(again.read(CHUNK * 5, CHUNK * 6 - 1).unwrap().unwrap(), part(&v, 5));
            assert_eq!(again.read(CHUNK * 100, u64::MAX).unwrap().unwrap(), part(&v, 100));
            drop(again);
            // A different size means a different file under the same name: nothing may be reused.
            let mut other = PartStore::open(path, v.len() as u64 + 1, max).unwrap();
            assert!(other.read(0, 1).unwrap().is_none());
        }
    }

    #[test]
    fn a_damaged_or_cut_off_cache_is_not_trusted() {
        let dir = TempDir::new();
        let v = video(CHUNK * 4);
        let path = dir.file("a");
        let mut store = PartStore::open(path.clone(), v.len() as u64, u64::MAX).unwrap();
        store.put(0, part(&v, 0)).unwrap();
        store.put(3, part(&v, 3)).unwrap();
        store.save_list().unwrap();
        drop(store);
        File::options().write(true).open(&path).unwrap().set_len(CHUNK * 2).unwrap();
        let mut again = PartStore::open(path.clone(), v.len() as u64, u64::MAX).unwrap();
        assert!(again.read(0, 1).unwrap().is_some());
        assert!(again.read(CHUNK * 3, CHUNK * 3 + 1).unwrap().is_none());
        drop(again);
        std::fs::write(list_path(&path), b"not json").unwrap();
        let mut fresh = PartStore::open(path, v.len() as u64, u64::MAX).unwrap();
        assert!(fresh.read(0, 1).unwrap().is_none());
    }

    #[test]
    fn a_complete_video_becomes_a_normal_cached_file() {
        let dir = TempDir::new();
        let v = video(CHUNK * 2 + 9);
        let s = stream(&dir, v.len() as u64, Arc::default());
        for n in [2, 0, 1] {
            s.put(n, part(&v, n)).unwrap();
        }
        s.close().unwrap();
        assert_eq!(std::fs::read(dir.file("clip.mp4")).unwrap(), v);
        assert!(!dir.file("stream_clip.mp4").exists());
        assert!(!dir.file("stream_clip.mp4.map").exists());
        assert!(s.put(0, part(&v, 0)).is_err());
    }

    #[test]
    fn understands_the_ranges_players_send() {
        assert_eq!(parse_range(None, 100), Some((0, 99)));
        assert_eq!(parse_range(Some("bytes=0-"), 100), Some((0, 99)));
        assert_eq!(parse_range(Some("bytes=10-19"), 100), Some((10, 19)));
        assert_eq!(parse_range(Some("bytes=90-500"), 100), Some((90, 99)));
        assert_eq!(parse_range(Some("bytes=-20"), 100), Some((80, 99)));
        assert_eq!(parse_range(Some("bytes=-500"), 100), Some((0, 99)));
        assert_eq!(parse_range(Some("bytes=100-"), 100), None);
        assert_eq!(parse_range(Some("bytes=-0"), 100), None);
        assert_eq!(parse_range(Some("bytes=9-3"), 100), Some((0, 99)));
        assert_eq!(parse_range(Some("items=1-2"), 100), Some((0, 99)));
    }

    #[test]
    fn a_waiting_player_gets_the_part_as_soon_as_it_arrives() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new();
            let v = Arc::new(video(CHUNK * 40));
            let demands = Arc::new(Mutex::new(Vec::new()));
            let s = Arc::new(stream(&dir, v.len() as u64, demands.clone()));
            let (writer, bytes) = (s.clone(), v.clone());
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(30)).await;
                writer.put(21, part(&bytes, 21)).unwrap();
                tokio::time::sleep(Duration::from_millis(30)).await;
                writer.put(20, part(&bytes, 20)).unwrap();
            });
            let range = format!("bytes={}-", CHUNK * 20);
            let r = answer(&s, Some(&range), Duration::from_secs(5)).await.unwrap();
            assert_eq!(r.status(), StatusCode::PARTIAL_CONTENT);
            assert!(s.served.load(Ordering::Relaxed));
            assert_eq!(r.body().as_slice(), &v[CHUNK as usize * 20..CHUNK as usize * 22]);
            assert_eq!(
                r.headers()[header::CONTENT_RANGE],
                format!("bytes {}-{}/{}", CHUNK * 20, CHUNK * 22 - 1, v.len())
            );
            let demands = lock(&demands);
            assert_eq!(demands[0].waiting, Some(20));
            assert_eq!(demands[0].missing, (20..36).collect::<Vec<_>>());
            // After the answer the page is told what comes next, without urgency.
            let last = demands.last().unwrap();
            assert_eq!((last.waiting, last.missing[0]), (None, 22));
        });
    }

    #[test]
    fn a_stalled_or_closed_stream_never_hangs() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new();
            let s = Arc::new(stream(&dir, CHUNK * 3, Arc::default()));
            assert!(answer(&s, None, Duration::from_millis(40)).await.is_none());
            let closer = s.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(20)).await;
                closer.close().unwrap();
            });
            let r = answer(&s, None, Duration::from_secs(5)).await.unwrap();
            assert_eq!(r.status(), StatusCode::GONE);
            let past_the_end = format!("bytes={}-", CHUNK * 3);
            let r = answer(&s, Some(&past_the_end), Duration::ZERO).await.unwrap();
            assert_eq!(r.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        });
    }

    #[test]
    fn only_plain_video_types_reach_the_header() {
        assert_eq!(safe_mime("video/x-matroska"), "video/x-matroska");
        assert_eq!(safe_mime("video/mp4\r\nX: y"), "video/mp4");
        assert_eq!(safe_mime(""), "video/mp4");
    }
}
