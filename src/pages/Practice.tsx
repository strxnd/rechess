import { useEffect, useState } from 'react'
import {
  AlarmClock,
  ArrowLeft,
  ArrowLeftRight,
  Clock3,
  History,
  Play,
  Shuffle,
  Target,
} from 'lucide-react'
import { useApp, openGame, fail, set, get, navigate } from '../lib/store'
import { atPly, clockText, moveLabel } from '../lib/chess'
import { type Puzzle, type RecordGame, sideName } from '../lib/model'
import { readOne } from '../lib/db'
import { BoardStage } from '../components/Board'
import { Button, Empty, GradeIcon, Metrics, MiniBoard, Tool } from '../components/UI'
import { useChallenge, ChallengeCard } from '../components/Review'

function Exercise({
  record,
  puzzle,
  exit,
  next,
  timed,
}: {
  record: RecordGame
  puzzle: Puzzle
  exit: () => void
  next: () => void
  timed: boolean
}) {
  const trial = useChallenge(record, puzzle.ply, true, true)
  const [flip, turn] = useState(puzzle.side === 'black')
  const [seconds, elapsed] = useState(0)
  const show = () => void openGame(puzzle.gameId, 'Review', puzzle.ply, 'moves').catch(fail)
  useEffect(() => {
    if (trial.complete) return
    const interval = setInterval(() => elapsed((s) => s + 1), 1000)
    return () => clearInterval(interval)
  }, [trial.complete])
  const expired = timed && seconds >= 60 && !trial.complete
  useEffect(() => {
    if (expired) trial.answer()
  }, [expired, trial])
  return (
    <div className="workspace">
      <header className="workspace-title between">
        <Button icon={ArrowLeft} variant="quiet" onClick={exit}>
          Practice
        </Button>
        <span className="eyeline">
          <Clock3 />
          {clockText(timed ? Math.max(0, 60 - seconds) : seconds)}
        </span>
      </header>
      <div className="split">
        <BoardStage
          game={record.game}
          ply={puzzle.ply - 1}
          flip={flip}
          fen={trial.fen}
          last={trial.last}
          hidden
          hideEval
          arrows={trial.arrows}
          onMove={
            trial.busy || trial.complete || trial.result ? undefined : (uci) => void trial.play(uci)
          }
          controls={
            <>
              <Tool label="Flip board" icon={ArrowLeftRight} onClick={() => turn(!flip)} />
              <Button icon={History} variant="quiet" onClick={show}>
                Original game
              </Button>
            </>
          }
        />
        <div />
        <aside className="review-panel">
          <ChallengeCard trial={trial} next={next} exit={show} practice />
          {trial.complete && (
            <div className="puzzle-result">
              <GradeIcon grade={puzzle.grade} />
              <b>Played in the game · {moveLabel(record.game.moves[puzzle.ply - 1])}</b>
              <p>{record.review?.moves[puzzle.ply - 1].text}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
export function Practice() {
  const puzzles = useApp((s) => s.puzzles),
    library = useApp((s) => s.library)
  const [theme, filter] = useState(() => get().practiceTheme ?? 'All themes')
  const [side, setSide] = useState('Both sides')
  const [timed, setTimed] = useState(false)
  const [onlyDue, setDue] = useState(false)
  const [active, start] = useState<{ record: RecordGame; puzzle: Puzzle }>()
  const [limit, show] = useState(24)
  const filtered = puzzles
    .filter(
      (p) =>
        (theme === 'All themes' || p.theme === theme) &&
        (side === 'Both sides' || library.find((g) => g.id === p.gameId)?.color === p.side) &&
        (!onlyDue || p.due <= Date.now()),
    )
    .sort((a, b) => a.due - b.due)
  const attempts = puzzles.flatMap((p) => p.attempts)
  async function begin(p?: Puzzle) {
    if (!p) return
    const record = await readOne(p.gameId)
    if (record?.review && record.game.moves[p.ply - 1]) start({ record, puzzle: p })
  }
  useEffect(() => {
    const id = get().practiceId
    if (id) {
      set({ practiceId: undefined })
      void begin(get().puzzles.find((p) => p.id === id)).catch(fail)
    }
  }, [])
  if (active)
    return (
      <Exercise
        key={active.puzzle.id}
        {...active}
        timed={timed}
        exit={() => start(undefined)}
        next={() => {
          const next = filtered.find((p) => p.id !== active.puzzle.id && p.due <= Date.now())
          if (next) void begin(next).catch(fail)
          else start(undefined)
        }}
      />
    )
  const due = puzzles.filter((p) => p.due <= Date.now()).length
  return (
    <div className="page scroll">
      <div className="page-content">
        <div className="page-header">
          <div>
            <h1>Practice</h1>
            <p>Replay the turning points from your own games.</p>
          </div>
          <Button
            variant="primary"
            icon={Play}
            disabled={!filtered.length}
            onClick={() => void begin(filtered[0]).catch(fail)}
          >
            Start practice
          </Button>
        </div>
        <Metrics
          items={[
            ['Due now', due],
            ['Total puzzles', puzzles.length],
            ['Attempts', attempts.length],
            [
              'Solved unaided',
              attempts.length
                ? Math.round(
                    (attempts.filter((a) => a.correct && !a.hint).length * 100) / attempts.length,
                  ) + '%'
                : '—',
            ],
          ]}
        />
        <div className="practice-tools">
          <select aria-label="Theme" value={theme} onChange={(e) => filter(e.target.value)}>
            {['All themes', ...new Set(puzzles.map((p) => p.theme))].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <select value={side} aria-label="Practice color" onChange={(e) => setSide(e.target.value)}>
            <option>Both sides</option>
            <option>My moves</option>
          </select>
          <Button
            icon={Clock3}
            variant={onlyDue ? 'soft' : 'secondary'}
            onClick={() => setDue(!onlyDue)}
          >
            Due only
          </Button>
          <Button
            icon={AlarmClock}
            variant={timed ? 'soft' : 'secondary'}
            onClick={() => setTimed(!timed)}
          >
            60 seconds
          </Button>
          <Tool
            label="Random exercise"
            icon={Shuffle}
            disabled={!filtered.length}
            onClick={() => void begin(filtered[Math.floor(Math.random() * filtered.length)]).catch(fail)}
          />
        </div>
        {filtered.length ? (
          <div className="puzzles">
            {filtered.slice(0, limit).map((p) => {
              const game = library.find((g) => g.id === p.gameId)
              return (
                game && (
                  <PuzzleCard
                    key={p.id}
                    puzzle={p}
                    title={game.white.name + ' vs ' + game.black.name}
                    open={() => void begin(p).catch(fail)}
                  />
                )
              )
            })}
          </div>
        ) : (
          <Empty
            title={puzzles.length ? 'No puzzles match' : 'No mistakes to practice yet'}
            text="Review more games to generate new exercises or change the practice filters."
            icon={Target}
          >
            <Button onClick={() => navigate('Library')}>Open library</Button>
          </Empty>
        )}
        {filtered.length > limit && (
          <Button className="mt-4" onClick={() => show(limit + 24)}>
            Show more
          </Button>
        )}
      </div>
    </div>
  )
}
function PuzzleCard({ puzzle: p, title, open }: { puzzle: Puzzle; title: string; open: () => void }) {
  const [fen, setFen] = useState('')
  useEffect(() => {
    let active = true
    void readOne(p.gameId)
      .then((r) => {
        if (r && active) setFen(atPly(r.game, p.ply - 1))
      })
      .catch(fail)
    return () => {
      active = false
    }
  }, [p.gameId, p.ply])
  return (
    <button className="card puzzle" onClick={open}>
      {fen ? <MiniBoard fen={fen} flip={p.side === 'black'} /> : <div className="aspect-square" />}
      <div>
        <div className="between">
          <strong>{sideName(p.side)} to play</strong>
          <span className="sub">
            {p.due <= Date.now() ? 'Due' : new Date(p.due).toLocaleDateString()}
          </span>
        </div>
        <div className="truncate sub">{title}</div>
      </div>
    </button>
  )
}
