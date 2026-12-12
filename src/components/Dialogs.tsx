import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import {
  ArrowRight,
  Check,
  Clipboard,
  Copy,
  Download,
  Eraser,
  FileText,
  FolderOpen,
  ImageDown,
  Keyboard,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react'
import { INITIAL_FEN, makeBoardFen, parseBoardFen, parsePiece } from 'chessops/fen'
import { makeSquare } from 'chessops/util'
import { atPly, exportPgn, gameLink, position } from '../lib/chess'
import {
  createPosition,
  addRecords,
  openGame,
  importLocal,
  importFiles,
  openModal,
  settingsPatch,
  get,
  fail,
  notify,
  navigate,
  enqueue,
  cancelJobs,
  pauseQueue,
  useApp,
} from '../lib/store'
import { message, type Service, type RecordGame } from '../lib/model'
import { keyValue, putKey } from '../lib/db'
import { chooseGames, importOnline, saveAs, resumeSchema, type ResumePoint } from '../lib/imports'
import { reportImage } from '../lib/report'
import { Button, Modal, Segment, Tool, Toggle } from './UI'
import { ProgressMeter } from './Review'

function close() {
  openModal(null)
}
export function ImportDialog() {
  const settings = useApp((s) => s.settings)
  const [tab, change] = useState<'Chess.com' | 'Lichess' | 'PGN / FEN'>(
    settings.offline ? 'PGN / FEN' : (settings.profiles[0]?.source ?? 'Chess.com'),
  )
  const [name, setName] = useState(settings.profiles[0]?.name ?? '')
  const [link, setLink] = useState('')
  const [count, setCount] = useState('10')
  const [month, setMonth] = useState('')
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState(true)
  const [save, setSave] = useState(true)
  const [info, setInfo] = useState('')
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const offline = tab === 'PGN / FEN'
  const [pending, resumable] = useState<ResumePoint>()
  useEffect(() => {
    void keyValue('pendingImport')
      .then((data) => {
        const checkpoint = resumeSchema.safeParse(data)
        if (checkpoint.success) resumable(checkpoint.data)
      })
      .catch(fail)
  }, [])
  async function checkpoint(next?: ResumePoint) {
    await putKey('pendingImport', next ?? null)
    resumable(next)
  }
  function choose(t: typeof tab) {
    if (busy) return
    change(t)
    setName(settings.profiles.find((p) => p.source === t)?.name ?? '')
    setLink('')
    setError('')
    setMonth('')
    setCount('10')
  }
  function cancel() {
    controller.current?.abort()
    if (busy && !offline) void invoke('cancel_import').catch(fail)
    close()
  }
  async function files() {
    const current = new AbortController()
    controller.current = current
    try {
      const paths = await chooseGames()
      if (paths?.length) {
        setError('')
        setBusy(true)
        await importFiles(paths, { review, signal: current.signal, status: setInfo })
      }
    } catch (e) {
      if (!current.signal.aborted) setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function run(resume?: ResumePoint) {
    if (busy) return
    setError('')
    setBusy(true)
    setInfo('')
    const current = new AbortController()
    controller.current = current
    try {
      if (offline && !resume) {
        await importLocal([async () => raw], { review, signal: current.signal, status: setInfo })
        return
      }
      const source: Service = resume?.source ?? (tab === 'Lichess' ? 'Lichess' : 'Chess.com')
      const username = resume?.name ?? name.trim()
      const gameUrl = resume ? '' : link.trim()
      const url = gameLink(gameUrl)
      const auto = resume?.review ?? review
      const remember = !!resume || save
      const single = !!gameUrl || (!resume && count === '1')
      if (resume) {
        change(source)
        setName(username)
        setMonth('')
        setLink('')
        setReview(auto)
      }
      if (url) {
        const found = get().library.find((s) => s.link === url.link || s.archiveUrl === url.link)
        if (found) {
          await openGame(found.id)
          return
        }
        if (source !== url.source) throw new Error('Choose the ' + url.source + ' tab for this game.')
      }
      let first = '',
        total = 0
      const added: string[] = []
      await importOnline(
        {
          source,
          name: username,
          link: gameUrl,
          month: resume ? undefined : month || undefined,
          count: resume?.count ?? +count,
          before: resume?.before,
          until: resume?.until,
          signal: current.signal,
        },
        async (games, status) => {
          current.signal.throwIfAborted()
          if (games.length) {
            if (
              !first &&
              username &&
              remember &&
              (!gameUrl || source === 'Chess.com') &&
              /^[\w-]+$/.test(username) &&
              !settings.profiles.some(
                (p) => p.source === source && p.name.toLowerCase() === username.toLowerCase(),
              )
            ) {
              settingsPatch({ profiles: [{ source, name: username }, ...settings.profiles] })
            }
            first = first || games[0].game.id
            total += games.length
            const ids = await addRecords(games, false)
            added.push(...ids)
            if (auto && !single && ids.length) enqueue(ids)
          }
          setInfo(status + (added.length ? ' · ' + added.length + ' added' : ''))
        },
        async (remaining, before, until) => {
          if (remember && !single)
            await checkpoint({ source, name: username, review: auto, count: remaining, before, until })
        },
      )
      current.signal.throwIfAborted()
      if (
        resume ||
        (!single && remember && (!pending || (pending.source === source && pending.name === username)))
      )
        await checkpoint()
      if (!first && !resume)
        throw new Error(
          url
            ? 'Game not found in that archive. Try another month or import the PGN.'
            : 'No completed standard chess games were found.',
        )
      if (total === 1 && (single || auto)) await openGame(first)
      else navigate('Library')
      notify(added.length + ' added · ' + (total - added.length) + ' already saved')
    } catch (e) {
      if (!current.signal.aborted) setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Import games" close={cancel}>
      <div>
        {!busy && !settings.offline && pending && (
          <div className="notice mb-4">
            <span className="grow">
              Continue importing {pending.name} from {pending.source}?
            </span>
            <Button onClick={() => void run(pending)}>Resume</Button>
            <Tool
              label="Discard import progress"
              icon={X}
              onClick={() => void checkpoint().catch(fail)}
            />
          </div>
        )}
      </div>
      <Segment
        label="Import source"
        items={['Chess.com', 'Lichess', 'PGN / FEN'] as const}
        value={tab}
        onChange={choose}
      />
      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        {offline ? (
          <>
            <button type="button" disabled={busy} className="file-drop" onClick={files}>
              <FolderOpen />
              <b>Choose files or drop them here</b>
              <small>PGN games or a FEN position</small>
            </button>
            <label className="field mt-4">
              Paste a game or position
              <textarea
                disabled={busy}
                rows={6}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder={'[White "Player 1"]\n[Black "Player 2"]\n\n1. e4 e5 2. Nf3 Nc6 …'}
              />
            </label>
          </>
        ) : settings.offline ? (
          <div className="notice">
            <WifiOff />
            Strict offline mode is on. Use PGN / FEN or change this in Settings.
          </div>
        ) : (
          <>
            <label className="field">
              Game link <span className="muted">(optional)</span>
              <input
                disabled={busy}
                value={link}
                placeholder={
                  tab === 'Lichess' ? 'https://lichess.org/…' : 'https://www.chess.com/game/live/…'
                }
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            {(!link || tab === 'Chess.com') && (
              <>
                <label className="field">
                  Player username
                  <input
                    disabled={busy}
                    value={name}
                    list="usernames"
                    placeholder={'Your ' + tab + ' username'}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <datalist id="usernames">
                  {settings.profiles
                    .filter((p) => p.source === tab)
                    .map((p) => (
                      <option key={p.name}>{p.name}</option>
                    ))}
                </datalist>
                {link && (
                  <p className="sub mb-3">
                    Chess.com groups games by player and month. Enter either player’s username to find
                    the game.
                  </p>
                )}
                <div className="flex gap-3">
                  {!link && (
                    <label className="field flex-1">
                      Games
                      <select disabled={busy} value={count} onChange={(e) => setCount(e.target.value)}>
                        {[1, 10, 25, 50, 100, 500, 1000000000].map((n) => (
                          <option key={n} value={n}>
                            {n === 1
                              ? 'Most recent'
                              : n === 1000000000
                                ? 'All available'
                                : 'Latest ' + n}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {tab === 'Chess.com' && (
                    <label className="field flex-1">
                      Month <span className="muted">(optional)</span>
                      <input
                        disabled={busy}
                        type="month"
                        value={month}
                        onChange={(e) => setMonth(e.target.value)}
                      />
                    </label>
                  )}
                </div>
                <div className="setting-line">
                  Remember username on this device
                  <Toggle label="Remember username" checked={save} onChange={setSave} />
                </div>
              </>
            )}
          </>
        )}
        {!link && count !== '1' && (
          <div className="setting-line">
            Review new games automatically
            <Toggle label="Review imported games" checked={review} onChange={setReview} />
          </div>
        )}
        {info && (
          <p className="mt-3 muted" aria-live="polite">
            {info}
          </p>
        )}
        {error && (
          <p role="alert" className="error-box">
            {error}
          </p>
        )}
        <div className="actions mt-5">
          <Button onClick={cancel}>Cancel</Button>
          <Button
            type="submit"
            variant="primary"
            icon={ArrowRight}
            busy={busy}
            disabled={offline ? !raw.trim() : settings.offline}
          >
            {busy ? 'Importing…' : offline ? 'Open game' : 'Import games'}
          </Button>
        </div>
      </form>
      <p className="sub mt-4">
        {offline
          ? 'Files stay on your computer.'
          : 'Public, completed games only. No password or account connection required.'}
      </p>
    </Modal>
  )
}
export function ExportDialog({ record }: { record: RecordGame }) {
  const { game, study, review } = record
  const fen = get().positionFen ?? atPly(game, study.ply)
  const stem = (game.white.name + ' vs ' + game.black.name).replace(/[^\p{L}\d -]/gu, '').slice(0, 108)
  const [saved, setSaved] = useState('')
  async function exportFile(ext: string, data: string | Uint8Array | Promise<Uint8Array>) {
    try {
      if (await saveAs(stem + '.' + ext, await data)) {
        notify('Saved ' + ext.toUpperCase())
        close()
      }
    } catch (e) {
      fail(e)
    }
  }
  async function copy(data: string, name: string) {
    try {
      await writeText(data)
      setSaved(name)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Modal title="Export game" description={game.white.name + ' vs ' + game.black.name} close={close}>
      <div className="options-list">
        <button onClick={() => void exportFile('pgn', exportPgn(record))}>
          <FileText />
          <div>
            <b>Annotated PGN</b>
            <p>Include comments, move grades and variations.</p>
          </div>
          <Download />
        </button>
        <button onClick={() => void exportFile('pgn', game.pgn)}>
          <Download />
          <div>
            <b>Original PGN</b>
            <p>Keep the original game without your additions.</p>
          </div>
          <Download />
        </button>
        {review && (
          <button onClick={() => void exportFile('png', reportImage(record))}>
            <ImageDown />
            <div>
              <b>Game report</b>
              <p>Save a shareable PNG with both players’ results.</p>
            </div>
            <Download />
          </button>
        )}
        <button onClick={() => void copy(exportPgn(record), 'pgn')}>
          <Clipboard />
          <div>
            <b>Copy annotated PGN</b>
          </div>
          {saved === 'pgn' ? <Check /> : <Copy />}
        </button>
        <button onClick={() => void copy(fen, 'fen')}>
          <Copy />
          <div>
            <b>Copy current position</b>
            <p>FEN for the position on the board.</p>
          </div>
          {saved === 'fen' ? <Check /> : <Copy />}
        </button>
      </div>
    </Modal>
  )
}
export function QueueDialog() {
  const { queue, library, progress, paused, jobError } = useApp()
  return (
    <Modal title="Analysis queue" close={close}>
      {progress && <ProgressMeter progress={progress} />}
      {jobError && (
        <p role="alert" className="error-box">
          {jobError}
        </p>
      )}
      <div className="job-list">
        {queue.map((job, i) => {
          const g = library.find((g) => g.id === job.id)
          return (
            g && (
              <div className="between job" key={job.id}>
                <button onClick={() => void openGame(g.id).catch(fail)}>
                  <b>
                    {g.white.name} vs {g.black.name}
                  </b>
                  <p>
                    {job.mode} · {i ? 'Waiting' : paused ? 'Paused' : 'Analyzing'}
                  </p>
                </button>
                <Tool label="Cancel review" icon={X} onClick={() => cancelJobs([job.id])} />
              </div>
            )
          )
        })}
      </div>
      {queue.length ? (
        <div className="actions mt-4">
          <Button variant="quiet" icon={Trash2} onClick={() => cancelJobs()}>
            Clear
          </Button>
          <Button icon={paused ? Play : Pause} onClick={() => pauseQueue(!paused)}>
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button variant="primary" onClick={close}>
            Run in background
          </Button>
        </div>
      ) : (
        <p className="muted">Your queue is empty.</p>
      )}
    </Modal>
  )
}
export function HelpDialog() {
  return (
    <Modal title="Keyboard shortcuts" close={close}>
      <div className="facts">
        {[
          ['Import games', 'Ctrl / ⌘ + O'],
          ['Review an example or game', 'Ctrl / ⌘ + 3'],
          ['Open section 1–7', 'Ctrl / ⌘ + 1–7'],
          ['Previous / next move', '←  →'],
          ['First / last move', 'Home  End'],
          ['Play or pause', 'Space'],
          ['Next key move', 'N'],
          ['Retry', 'R'],
          ['Flip board', 'F'],
          ['Review / analysis', 'A'],
          ['Fullscreen', 'F11'],
          ['Quit ReChess', 'Ctrl / ⌘ + Q'],
          ['Return or close', 'Esc'],
          ['This guide', '?'],
        ].map(([s, k]) => (
          <div key={s}>
            {s}
            <kbd>{k}</kbd>
          </div>
        ))}
      </div>
      <p className="notice">
        <Keyboard />
        Tab to the board to enter a move such as Nf3 or g1f3. Right-click and drag to draw an arrow.
      </p>
    </Modal>
  )
}

const pieces: Record<string, string> = {
  k: 'king',
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn',
}
export function Editor() {
  const record = get().active
  const current = get().positionFen ?? (record ? atPly(record.game, record.study.ply) : INITIAL_FEN)
  const [fen, setFen] = useState(current)
  const [selected, select] = useState('P')
  const [error, setError] = useState('')
  const [board, turn, castle, ep, half, full] = fen.trim().split(/\s+/)
  const parsed = parseBoardFen(board ?? '')
  function place(square: number, clear = false) {
    if (!parsed.isOk) return
    const b = parsed.value.clone()
    const piece = parsePiece(selected)
    if (!clear && piece) b.set(square, piece)
    else b.take(square)
    setFen([makeBoardFen(b), turn || 'w', '-', '-', 0, 1].join(' '))
  }
  function validate() {
    try {
      position(fen)
      void createPosition(fen).catch((e) => setError(message(e)))
    } catch {
      setError(
        'This position is illegal. Check the kings, castling rights, pawn ranks and whose turn it is.',
      )
    }
  }
  return (
    <Modal title="Position editor" close={close} wide>
      <div className="edit-grid">
        <div className="edit-board cg-wrap">
          {Array.from({ length: 64 }, (_, n) => {
            const s = 56 - (n >> 3) * 8 + (n % 8)
            const piece = parsed.isOk ? parsed.value.get(s) : undefined
            return (
              <button
                key={s}
                aria-label={makeSquare(s)}
                onClick={() => place(s)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  place(s, true)
                }}
              >
                {piece && <cg-piece className={piece.color + ' ' + piece.role} />}
              </button>
            )
          })}
        </div>
        <div>
          <div className="piece-grid cg-wrap">
            {[...'KQRBNPkqrbnp'].map((x) => (
              <button
                aria-pressed={selected === x}
                key={x}
                aria-label={(x === x.toLowerCase() ? 'Black ' : 'White ') + pieces[x.toLowerCase()]}
                onClick={() => select(x)}
              >
                <cg-piece
                  className={(x === x.toLowerCase() ? 'black ' : 'white ') + pieces[x.toLowerCase()]}
                />
              </button>
            ))}
          </div>
          <div className="flex gap-2 mt-3">
            <Button
              icon={Eraser}
              variant={selected === '-' ? 'soft' : 'secondary'}
              onClick={() => select('-')}
            >
              Eraser
            </Button>
            <Button onClick={() => setFen('8/8/8/8/8/8/8/8 w - - 0 1')}>Clear</Button>
          </div>
          <div className="setting-line mt-4">
            To move
            <Segment
              label="Side to move"
              value={turn === 'b' ? 'Black' : 'White'}
              items={['White', 'Black'] as const}
              onChange={(v) =>
                setFen(
                  [
                    board,
                    v === 'White' ? 'w' : 'b',
                    castle || '-',
                    ep || '-',
                    half || 0,
                    full || 1,
                  ].join(' '),
                )
              }
            />
          </div>
          <div className="sub my-3">Castling rights</div>
          <div className="flex gap-3">
            {[...'KQkq'].map((c) => (
              <label key={c}>
                <input
                  type="checkbox"
                  checked={!!castle?.includes(c)}
                  onChange={() => {
                    const rights = [...'KQkq']
                      .filter((x) => (x === c ? !castle?.includes(x) : castle?.includes(x)))
                      .join('')
                    setFen([board, turn, rights || '-', ep ?? '-', half ?? 0, full ?? 1].join(' '))
                  }}
                />{' '}
                {c}
              </label>
            ))}
          </div>
          <p className="sub mt-4">
            Placing pieces resets castling rights. Right-click a piece to remove it.
          </p>
        </div>
      </div>
      <label className="field mt-4">
        FEN
        <input className="mono" value={fen} onChange={(e) => setFen(e.target.value)} />
      </label>
      {error && <p className="error-box">{error}</p>}
      <div className="actions">
        <Button icon={RotateCcw} onClick={() => setFen(INITIAL_FEN)}>
          Starting position
        </Button>
        <Button icon={Plus} variant="primary" onClick={validate}>
          Open analysis
        </Button>
      </div>
    </Modal>
  )
}
