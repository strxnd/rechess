# ReChess

A free, open-source, offline-first desktop app for reviewing, analyzing, and practicing chess games locally on your own computer.

![ReChess Game Review](docs/review.png)

## Highlights

- **100% local & offline-first** — Bundled with native **Stockfish 19** (including embedded NNUE weights), local SQLite storage, offline opening recognition (Lichess CC0 dataset), and an offline voice narrator (meSpeak in a Web Worker). Strict offline mode blocks all network requests by default until you explicitly enable imports.
- **Interactive game review** — Multi-pass Stockfish analysis, evaluation and time-usage graphs, accuracy and estimated performance ratings, phase breakdowns (Opening / Middlegame / Endgame), all 10 move classifications (**Brilliant**, **Great**, **Best**, **Excellent**, **Good**, **Book**, **Inaccuracy**, **Mistake**, **Miss**, **Blunder**), key-moment navigation, and completion report cards.
- **Deterministic chess coach** — Tactical and positional motif detection with engine-verified continuations, **Show line** animations, **Best move** previews, interactive **Try again** retries with progressive hints, three coach personalities, adjustable depth of explanation, and optional offline speech narration.
- **Standalone analysis board** — Live MultiPV engine lines, custom arrows & square highlights, nested variation trees, comments, FEN/position editor, opening explorer with personal statistics, play-against-Stockfish mode, Syzygy tablebase directory support, custom UCI engine support, and annotated PGN / PNG export.
- **Chess.com, Lichess & PGN library** — Import public completed games from Chess.com or Lichess by username or link (with ETag caching, rate-limit handling, and resumable archive imports), drag-and-drop or bulk-import PGN files, organize collections and favorites, batch-analyze games in a pausable queue, and create/restore atomic JSON backups.
- **Personalized practice & insights** — Spaced-repetition puzzles generated from your own mistakes, timed and untimed drills, interactive skill lessons, accuracy trends, opening performance, and separate rating histories per platform.
- **Desktop polish & accessibility** — Midnight, Light, System, and High-Contrast themes; 5 board palettes; Classic and Studio piece sets; scalable typography; compact navigation; reduced-motion mode; keyboard shortcuts; window-state persistence; and `.pgn` file associations.

## Scoring & Transparency

ReChess publishes its scoring model directly in [`src/lib/scoring.ts`](src/lib/scoring.ts):

- **Expected score** blends a logistic win-probability curve (`1 / (1 + exp(-0.00368208 * cp))`, 65%) with Stockfish's WDL model (`win + 0.5 * draw`, 35%).
- **Move quality** is based on expected score lost from the mover's perspective:
  - **Best**: engine's top move
  - **Excellent**: `< 2%` loss
  - **Good**: `2% – 5%` loss
  - **Inaccuracy**: `5% – 10%` loss
  - **Mistake**: `10% – 20%` loss
  - **Blunder**: `>= 20%` loss
  - **Book**, **Miss**, **Great**, and **Brilliant** apply verified opening, opportunity, uniqueness, and sound-sacrifice checks (with deeper second-pass verification on critical moves).
- **Accuracy** adapts the public Lichess accuracy curve to expected score loss (`103.1668 * exp(-4.354 * loss) - 3.1668`).

## Architecture

- **Frontend**: React 19, TypeScript (strict), Vite, Tailwind CSS, Radix UI, Motion, Lucide, Chessground, `chessops`, Zustand
- **Native layer (Rust / Tauri 2)**: Stockfish sidecar & custom UCI process management (`src-tauri/src/engine.rs`), constrained Chess.com/Lichess HTTP importer with strict offline enforcement (`src-tauri/src/network.rs`), SQLite migrations & pre-upgrade safety snapshots (`src-tauri/src/snapshot.rs`), single-instance `.pgn` handling, and rolling daily backups (`src-tauri/src/lib.rs`)

## Development

### Prerequisites

- [Bun](https://bun.sh/) (package manager & script runner)
- [Rust toolchain](https://rustup.rs/) (`cargo`, `rustfmt`, `clippy`)
- Platform Tauri 2 system libraries (on Linux: WebKitGTK 4.1, GTK 3, OpenSSL, `libxdo`, `librsvg`, `patchelf`)

### Setup & Run

```bash
bun install
bun run dev
```

`bun run dev` automatically downloads and checksum-verifies the official Stockfish 19 binary for your platform via [`scripts/engine.ts`](scripts/engine.ts), then launches the Tauri desktop app.

### Scripts

| Command | Description |
|---|---|
| `bun run dev` | Run the Tauri desktop app in development mode |
| `bun run dev:ui` | Run only the Vite frontend server |
| `bun run check` | TypeScript typecheck (`tsc --noEmit`) |
| `bun run lint` | Run ESLint across `src`, `tests`, and `scripts` |
| `bun run format` | Format code with Prettier |
| `bun run format:check` | Verify Prettier formatting |
| `bun run test` | Run Vitest unit tests (`tests/unit`) |
| `bun run native:check` | Run `cargo fmt --check`, `cargo check --locked`, `cargo clippy -D warnings`, and `cargo test` |
| `bun run build` | Typecheck and build production frontend assets |
| `bun run test:e2e` | Run Playwright end-to-end tests (`tests/e2e`) with real Stockfish + SQLite |
| `bun run verify` | Run all checks, builds, unit tests, Rust tests, and E2E tests |
| `bun run package` | Build release desktop installers/bundles for the current OS |
| `bun run smoke:linux` | Launch the native Linux app in a clean isolated Xvfb sandbox and verify end-to-end desktop flows |
| `bun run notices` | Regenerate third-party dependency notices (`src-tauri/resources/dependency-notices.txt`) |

## License & Attribution

ReChess is licensed under the **GNU General Public License v3.0 or later** — see [`LICENSE`](LICENSE).

Third-party software, Stockfish 19 source archive references, opening data (CC0), piece artwork (CC BY-SA 3.0), fonts (OFL), and icon notices are documented in [`src-tauri/resources/THIRD_PARTY.txt`](src-tauri/resources/THIRD_PARTY.txt) and [`src-tauri/resources/dependency-notices.txt`](src-tauri/resources/dependency-notices.txt).

ReChess is an independent open-source project and is not affiliated with Chess.com or Lichess.
