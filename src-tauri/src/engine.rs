use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc::{Receiver, RecvTimeoutError, sync_channel},
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, ipc::Channel};
use tauri_plugin_dialog::DialogExt;

type Response<T> = Result<T, String>;

#[derive(Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Resources {
    engine: Option<PathBuf>,
    tablebases: Option<PathBuf>,
}

// Executable paths never come from a game import, SQLite or a restored backup.
fn resource_file(app: &AppHandle) -> Response<PathBuf> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("engine.json"))
}

#[tauri::command]
pub fn resources(app: AppHandle) -> Response<Resources> {
    let file = resource_file(&app)?;
    if !file.exists() {
        return Ok(Resources::default());
    }
    serde_json::from_slice(&std::fs::read(file).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn choose_resource(app: AppHandle, engine: bool, reset: bool) -> Response<Resources> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut res = resources(app.clone())?;
        let chosen = if reset {
            None
        } else {
            let dialog = app.dialog().file();
            let selection = if engine {
                dialog
                    .set_title("Select a trusted UCI engine executable")
                    .blocking_pick_file()
            } else {
                dialog
                    .set_title("Select a Syzygy tablebase folder")
                    .blocking_pick_folder()
            };
            let Some(path) = selection else {
                return Ok(res);
            };
            let path = path.into_path().map_err(|e| e.to_string())?;
            if !path.is_absolute() || path.to_string_lossy().contains(['\n', '\r']) {
                return Err("Choose an absolute path without line breaks.".into());
            }
            Some(path)
        };
        if engine {
            res.engine = chosen
        } else {
            res.tablebases = chosen
        }
        let file = resource_file(&app)?;
        if let Some(parent) = file.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(file, serde_json::to_vec(&res).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        Ok(res)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn bundled_engine() -> Response<PathBuf> {
    let bin = std::env::current_exe().map_err(|e| e.to_string())?;
    let folder = bin.parent().ok_or("Missing application folder")?;
    Ok(folder.join(if cfg!(windows) {
        "rechess-stockfish.exe"
    } else {
        "rechess-stockfish"
    }))
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Search {
    pub id: u64,
    pub background: bool,
    pub start: String,
    pub moves: Vec<String>,
    pub lines: u8,
    pub threads: u16,
    pub hash: u32,
    pub limit: String,
    pub value: u64,
    pub skill: u8,
}

impl Search {
    fn validate(&self) -> Response<()> {
        if self.start.len() > 128
            || self.start.split_whitespace().count() != 6
            || !self
                .start
                .bytes()
                .all(|b| b" /-0123456789prnbqkPRNBQKwabcdefgh".contains(&b))
            || self.moves.len() > 4096
            || self.moves.iter().any(|m| {
                !matches!(
                    m.as_bytes(),
                    [b'a'..=b'h', b'1'..=b'8', b'a'..=b'h', b'1'..=b'8']
                        | [
                            b'a'..=b'h',
                            b'1'..=b'8',
                            b'a'..=b'h',
                            b'1'..=b'8',
                            b'q' | b'r' | b'n' | b'b'
                        ]
                )
            })
        {
            return Err("Invalid engine position".into());
        }
        if !matches!(
            self.limit.as_str(),
            "nodes" | "depth" | "movetime" | "infinite"
        ) || self.value == 0
        {
            return Err("Invalid search limit".into());
        }
        Ok(())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    engine: String,
    lines: Vec<String>,
    best_move: Option<String>,
}

struct Process {
    child: Child,
    rx: Receiver<String>,
    name: String,
    settings: Option<(u16, u32, u8, u8)>,
    resources: Resources,
}
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Process {
    fn start(path: &Path, resources: Resources) -> Response<Self> {
        let mut cmd = Command::new(path);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Could not launch {}: {e}", path.display()))?;
        let stdout = child.stdout.take().ok_or("Engine output unavailable")?;
        let (tx, rx) = sync_channel(2048);
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        let mut process = Self {
            child,
            rx,
            name: "UCI engine".into(),
            settings: None,
            resources,
        };
        process.send("uci")?;
        process.wait("uciok")?;
        process.send("setoption name UCI_ShowWDL value true")?;
        if let Some(path) = &process.resources.tablebases {
            process.send(&format!(
                "setoption name SyzygyPath value {}",
                path.display()
            ))?;
        }
        Ok(process)
    }
    fn send(&mut self, line: &str) -> Response<()> {
        writeln!(self.child.stdin.as_mut().ok_or("Engine closed")?, "{line}")
            .map_err(|e| e.to_string())
    }
    fn wait(&mut self, token: &str) -> Response<()> {
        let deadline = Instant::now() + Duration::from_secs(15);
        while let Ok(line) = self
            .rx
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
        {
            if line.trim() == token {
                return Ok(());
            }
            if let Some(name) = line.strip_prefix("id name ") {
                self.name = name.to_string()
            }
            if Instant::now() > deadline {
                break;
            }
        }
        Err("No response from the UCI engine. Check engine settings.".into())
    }
    fn run(
        &mut self,
        req: &Search,
        current: &AtomicU64,
        mut progress: impl FnMut(Output),
    ) -> Response<Output> {
        let threads = req.threads.clamp(1, 128);
        let hash = req.hash.clamp(1, 4096);
        let lines = req.lines.clamp(1, 8);
        let skill = req.skill.min(20);
        if self.settings != Some((threads, hash, lines, skill)) {
            for (key, val) in [
                ("Threads", threads as u32),
                ("Hash", hash),
                ("MultiPV", lines as u32),
                ("Skill Level", skill as u32),
            ] {
                self.send(&format!("setoption name {key} value {val}"))?;
            }
            self.settings = Some((threads, hash, lines, skill));
            self.send("isready")?;
            self.wait("readyok")?;
        }
        if current.load(Ordering::SeqCst) != req.id {
            return Err("Cancelled".into());
        }
        let history = if req.moves.is_empty() {
            String::new()
        } else {
            format!(" moves {}", req.moves.join(" "))
        };
        self.send(&format!("position fen {}{history}", req.start))?;
        self.send(&if req.limit == "infinite" {
            "go infinite".to_string()
        } else {
            format!("go {} {}", req.limit, req.value)
        })?;
        let mut pv = BTreeMap::<usize, String>::new();
        let mut last = Instant::now();
        let mut activity = Instant::now();
        loop {
            if current.load(Ordering::SeqCst) != req.id {
                self.send("stop")?;
                let end = Instant::now() + Duration::from_secs(2);
                while let Ok(line) = self
                    .rx
                    .recv_timeout(end.saturating_duration_since(Instant::now()))
                {
                    if line.starts_with("bestmove ") {
                        return Err("Cancelled".into());
                    }
                    if Instant::now() >= end {
                        break;
                    }
                }
                return Err("Engine failed to stop".into());
            }
            let line = match self.rx.recv_timeout(Duration::from_millis(30)) {
                Ok(line) => line,
                Err(RecvTimeoutError::Disconnected) => {
                    return Err("The engine stopped unexpectedly".into());
                }
                Err(RecvTimeoutError::Timeout) => {
                    if activity.elapsed() > Duration::from_secs(120) {
                        return Err("No engine activity for two minutes".into());
                    }
                    continue;
                }
            };
            activity = Instant::now();
            if line.starts_with("bestmove ") {
                return Ok(Output {
                    engine: self.name.clone(),
                    lines: pv.into_values().collect(),
                    best_move: line.split_whitespace().nth(1).map(String::from),
                });
            }
            if line.starts_with("info ")
                && line.contains(" score ")
                && line.contains(" pv ")
                && !line.contains("bound ")
            {
                let index = line
                    .split_once(" multipv ")
                    .and_then(|(_, rest)| rest.split_whitespace().next()?.parse().ok())
                    .unwrap_or(1);
                pv.insert(index, line);
                if !req.background && last.elapsed() > Duration::from_millis(90) {
                    progress(Output {
                        engine: self.name.clone(),
                        lines: pv.values().cloned().collect(),
                        best_move: None,
                    });
                    last = Instant::now();
                }
            }
        }
    }
}

#[derive(Default)]
struct Slot {
    current: AtomicU64,
    process: Mutex<Option<Process>>,
}
#[derive(Default)]
pub struct Engines([Arc<Slot>; 2]);

#[tauri::command]
pub fn stop_search(state: tauri::State<Engines>, background: bool, id: u64) {
    let slot = &state.0[usize::from(background)];
    let _ = slot
        .current
        .compare_exchange(id, 0, Ordering::SeqCst, Ordering::SeqCst);
}
#[tauri::command]
pub async fn search(
    app: AppHandle,
    state: tauri::State<'_, Engines>,
    request: Search,
    updates: Channel<Output>,
) -> Response<Output> {
    request.validate()?;
    let slot = state.0[usize::from(request.background)].clone();
    slot.current.store(request.id, Ordering::SeqCst);
    let res = resources(app)?;
    let path = match &res.engine {
        Some(p) => p.clone(),
        None => bundled_engine()?,
    };
    tauri::async_runtime::spawn_blocking(move || {
        slot.execute(&request, &res, &path, |out| {
            let _ = updates.send(out);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

impl Slot {
    fn execute(
        &self,
        request: &Search,
        res: &Resources,
        path: &Path,
        mut progress: impl FnMut(Output),
    ) -> Response<Output> {
        let mut guard = self.process.lock().map_err(|_| "Engine lock failed")?;
        if self.current.load(Ordering::SeqCst) != request.id {
            return Err("Cancelled".into());
        }
        for attempt in 0..2 {
            if guard.as_ref().is_none_or(|p| p.resources != *res) {
                *guard = Some(Process::start(path, res.clone())?);
            }
            let answer = guard.as_mut().ok_or("Engine unavailable")?.run(
                request,
                &self.current,
                &mut progress,
            );
            if let Err(e) = &answer
                && e != "Cancelled"
            {
                *guard = None;
                if attempt == 0 && self.current.load(Ordering::SeqCst) == request.id {
                    continue;
                }
            }
            return answer;
        }
        Err("Failed to restart engine".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn position() -> Search {
        Search {
            id: 1,
            background: false,
            start: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1".into(),
            moves: vec![],
            threads: 1,
            hash: 16,
            lines: 2,
            limit: "nodes".into(),
            value: 15000,
            skill: 20,
        }
    }
    #[test]
    fn rejects_protocol_breaks() {
        let mut req = position();
        assert!(req.validate().is_ok());
        req.moves.push("e2e4\nquit".into());
        assert!(req.validate().is_err());
    }
    fn test_engine() -> PathBuf {
        std::fs::read_dir("binaries")
            .unwrap()
            .flatten()
            .find(|x| {
                x.file_name()
                    .to_string_lossy()
                    .starts_with("rechess-stockfish-")
            })
            .unwrap()
            .path()
    }
    #[test]
    fn lost_engine_restarts_on_the_next_search() {
        let slot = Slot::default();
        let resources = Resources::default();
        let path = test_engine();
        let mut req = position();
        slot.current.store(req.id, Ordering::SeqCst);
        slot.execute(&req, &resources, &path, |_| {}).unwrap();
        {
            let mut guard = slot.process.lock().unwrap();
            let proc = guard.as_mut().unwrap();
            proc.child.kill().unwrap();
            proc.child.wait().unwrap();
        }
        req.id += 1;
        slot.current.store(req.id, Ordering::SeqCst);
        let next = slot.execute(&req, &resources, &path, |_| {}).unwrap();
        assert_eq!(next.lines.len(), 2);
        assert!(next.best_move.is_some());
    }
    #[test]
    fn actual_engine_finds_mate_and_cancels() {
        let path = test_engine();
        let mut engine = Process::start(&path, Resources::default()).unwrap();
        let mut req = position();
        req.moves = ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6"]
            .map(String::from)
            .to_vec();
        let current = AtomicU64::new(1);
        let r = engine.run(&req, &current, |_| {}).unwrap();
        assert_eq!(r.best_move.as_deref(), Some("h5f7"));
        assert!(r.lines[0].contains("score mate 1"));
        req.moves.clear();
        req.limit = "infinite".into();
        let err = engine
            .run(&req, &current, |_| current.store(2, Ordering::SeqCst))
            .err()
            .unwrap();
        assert_eq!(err, "Cancelled");
        req.limit = "nodes".into();
        req.id = 2;
        assert_eq!(engine.run(&req, &current, |_| {}).unwrap().lines.len(), 2);
    }
}
