use reqwest::{Client, header};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

pub struct Network {
    offline: AtomicBool,
    generation: AtomicU64,
    next: Mutex<Instant>,
}
impl Default for Network {
    fn default() -> Self {
        Self {
            offline: AtomicBool::new(true),
            generation: AtomicU64::new(0),
            next: Mutex::new(Instant::now()),
        }
    }
}
#[tauri::command]
pub fn set_offline(state: tauri::State<Network>, offline: bool) {
    state.offline.store(offline, Ordering::SeqCst);
    if offline {
        state.generation.fetch_add(1, Ordering::SeqCst);
    }
}
#[tauri::command]
pub fn cancel_import(state: tauri::State<Network>) {
    state.generation.fetch_add(1, Ordering::SeqCst);
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    kind: String,
    name: String,
    month: Option<String>,
    count: Option<u32>,
    until: Option<u64>,
    etag: Option<String>,
}
impl Request {
    fn url(&self) -> Result<String, String> {
        let name = &self.name;
        if name.is_empty()
            || name.len() > 60
            || !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        {
            return Err("Enter a valid username or game ID.".into());
        }
        match self.kind.as_str() {
            "archives" => Ok(format!(
                "https://api.chess.com/pub/player/{name}/games/archives"
            )),
            "month" => {
                let month = self.month.as_deref().unwrap_or_default();
                if !matches!(
                    month.as_bytes(),
                    [
                        b'0'..=b'9',
                        b'0'..=b'9',
                        b'0'..=b'9',
                        b'0'..=b'9',
                        b'/',
                        b'0'..=b'1',
                        b'0'..=b'9'
                    ]
                ) {
                    return Err("Invalid archive month".into());
                }
                if !matches!(month[5..].parse::<u8>(), Ok(1..=12)) {
                    return Err("Invalid archive month".into());
                }
                Ok(format!(
                    "https://api.chess.com/pub/player/{name}/games/{month}"
                ))
            }
            "game" if name.len() == 8 && name.bytes().all(|c| c.is_ascii_alphanumeric()) => {
                Ok(format!(
                    "https://lichess.org/game/export/{name}?moves=true&clocks=true&evals=false&opening=true"
                ))
            }
            "history" => {
                let count = self.count.unwrap_or(20).clamp(1, 200);
                let until = self
                    .until
                    .map(|v| format!("&until={v}"))
                    .unwrap_or_default();
                Ok(format!(
                    "https://lichess.org/api/games/user/{name}?max={count}&moves=true&clocks=true&opening=true&evals=false&finished=true&ongoing=false{until}"
                ))
            }
            _ => Err("Unknown import source".into()),
        }
    }
}
#[derive(Serialize)]
pub struct Reply {
    body: Option<String>,
    etag: Option<String>,
}
#[tauri::command]
pub async fn fetch_games(
    state: tauri::State<'_, Network>,
    request: Request,
) -> Result<Reply, String> {
    download(&state, request).await
}
async fn download(state: &Network, request: Request) -> Result<Reply, String> {
    if state.offline.load(Ordering::SeqCst) {
        return Err("Strict offline mode is enabled.".into());
    }
    let generation = state.generation.load(Ordering::SeqCst);
    let mut next = state.next.lock().await;
    let wait = next.saturating_duration_since(Instant::now());
    if wait.as_secs() > 0 {
        return Err(format!(
            "Rate limited. Try again in {} seconds.",
            wait.as_secs() + 1
        ));
    }
    tokio::time::sleep(wait).await;
    let url = request.url()?;
    let client = Client::builder()
        .user_agent(concat!(
            "ReChess/",
            env!("CARGO_PKG_VERSION"),
            " desktop chess archive importer"
        ))
        .timeout(Duration::from_secs(75))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let mut builder = client.get(url).header(
        header::ACCEPT,
        if matches!(request.kind.as_str(), "game" | "history") {
            "application/x-chess-pgn"
        } else {
            "application/json"
        },
    );
    if let Some(etag) = request.etag {
        builder = builder.header(header::IF_NONE_MATCH, etag);
    }
    let download = async {
        let mut response = builder.send().await.map_err(
            |_| "Could not reach the game archive. Check your connection or import a PGN file.",
        )?;
        let status = response.status().as_u16();
        *next = Instant::now() + Duration::from_millis(200);
        match status {
            304 => {
                return Ok(Reply {
                    body: None,
                    etag: None,
                });
            }
            404 | 410 => return Err("No public games found for that username or link.".into()),
            429 => {
                let delay = response
                    .headers()
                    .get(header::RETRY_AFTER)
                    .and_then(|x| x.to_str().ok()?.parse::<u64>().ok())
                    .unwrap_or(60)
                    .clamp(60, 86400);
                *next = Instant::now() + Duration::from_secs(delay);
                return Err(format!(
                    "The site is rate limiting requests. Retry in {delay} seconds."
                ));
            }
            200 => (),
            _ => {
                return Err(format!(
                    "The archive returned HTTP {status}. You can import a PGN instead."
                ));
            }
        }
        let etag = response
            .headers()
            .get(header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let mut body = vec![];
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "Incomplete download. Please retry.")?
        {
            if body.len() + chunk.len() > 64 * 1024 * 1024 {
                return Err("This archive exceeds 64 MB. Import a smaller PGN.".into());
            }
            body.extend_from_slice(&chunk);
        }
        Ok(Reply {
            body: Some(String::from_utf8(body).map_err(|_| "Invalid archive text.")?),
            etag,
        })
    };
    tokio::pin!(download);
    loop {
        if state.offline.load(Ordering::SeqCst) {
            return Err("Strict offline mode is enabled.".into());
        }
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("Cancelled".into());
        }
        tokio::select! {
            result=&mut download=>return result,
            _=tokio::time::sleep(Duration::from_millis(100))=>{}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn endpoints_are_constrained() {
        let mut r = Request {
            kind: "month".into(),
            name: "player".into(),
            month: Some("2024/02".into()),
            count: None,
            until: None,
            etag: None,
        };
        assert_eq!(
            r.url().unwrap(),
            "https://api.chess.com/pub/player/player/games/2024/02"
        );
        r.name = "player?x".into();
        assert!(r.url().is_err());
        r.name = "user".into();
        r.month = Some("2026/13".into());
        assert!(r.url().is_err());
    }
    fn public_request(kind: &str, name: &str) -> Request {
        Request {
            kind: kind.into(),
            name: name.into(),
            month: Some("2023/01".into()),
            until: None,
            count: Some(1),
            etag: None,
        }
    }
    #[tokio::test]
    async fn starts_disconnected_and_denies_imports() {
        let net = Network::default();
        for kind in ["archives", "month", "game", "history"] {
            let error = download(&net, public_request(kind, "L07dBpjM"))
                .await
                .err()
                .unwrap();
            assert!(error.contains("offline"));
        }
    }
    #[tokio::test]
    #[ignore = "explicit live test of the two public services"]
    async fn live_public_imports() {
        let net = Network::default();
        net.offline.store(false, Ordering::SeqCst);
        for (kind, name, marker) in [
            ("history", "DrNykterstein", "[Result "),
            ("game", "L07dBpjM", "[GameId "),
            ("archives", "magnuscarlsen", "archives"),
            ("month", "magnuscarlsen", "[Event "),
        ] {
            let result = download(&net, public_request(kind, name))
                .await
                .unwrap_or_else(|e| panic!("{kind}: {e}"));
            assert!(result.body.is_some_and(|b| b.contains(marker)), "{kind}");
        }
    }
}
