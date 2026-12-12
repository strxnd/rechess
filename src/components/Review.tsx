import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ChartSpline,
  CircleHelp,
  Lightbulb,
  ListFilter,
  Pause,
  Play,
  RefreshCcw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Target,
  Volume2,
  X,
} from 'lucide-react'
import { makeSquare, parseSquare } from 'chessops/util'
import {
  type RecordGame,
  type Summary,
  type Skill,
  sideName,
  phaseNames,
  grades,
  badGrades,
  sides,
} from '../lib/model'
import { type Progress, afterCandidate, search } from '../lib/engine'
import { atPly, clockText, lineMoves, moveLabel, pathAt, position, winningSide } from '../lib/chess'
import { coachText } from '../lib/coach'
import { bestHint, compareCandidate, feedback, performance, reviewStats, signed } from '../lib/scoring'
import {
  updateStudy,
  settingsPatch,
  fail,
  get,
  logAttempt,
  navigate,
  openModal,
  set,
  useApp,
  enqueue,
  cancelJobs,
  pauseQueue,
} from '../lib/store'
import { attempt, lessons } from '../lib/training'
import { narrate, silence, sound } from '../lib/media'
import { Button, CoachAvatar, GradeIcon, Graph, Modal, Tool, Toggle, Avatar } from './UI'
import { arrow } from './Board'
import { Lesson } from './Lesson'

type Reviewed = RecordGame & { review: NonNullable<RecordGame['review']> }
export type LineKind = 'response' | 'best' | 'example'
export function useChallenge(record: RecordGame, ply: number, enabled: boolean, practice = false) {
  const { game, review } = record
  const [hint, setHint] = useState(0)
  const [tried, setTried] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ correct: boolean; text: string; uci: string; value: string }>()
  const [revealed, setRevealed] = useState(false)
  const job = useRef<AbortController | undefined>(undefined)
  const start = useRef(Date.now())
  const recorded = useRef(false)
  const base = atPly(game, ply - 1)
  const best = review?.positions[ply - 1]?.lines[0]
  const move = best?.pv[0]
  const san = move ? lineMoves(base, [move])[0]?.san : ''
  const check = !!result?.correct
  const complete = check || revealed
  useEffect(() => {
    setHint(0)
    setTried(undefined)
    setResult(undefined)
    setRevealed(false)
    setBusy(false)
    start.current = Date.now()
    recorded.current = false
    return () => job.current?.abort()
  }, [game.id, ply, enabled])
  function log(correct: boolean, help = false) {
    const state = get()
    if (!practice && state.active?.game.id === game.id) {
      const retries = state.active.study.retries
      updateStudy({ retries: { ...retries, [ply]: [...(retries[ply] ?? []), correct] } })
    }
    const p = state.puzzles.find((p) => p.gameId === game.id && p.ply === ply)
    if (p && !recorded.current) {
      logAttempt(attempt(p, correct, help || hint > 0, (Date.now() - start.current) / 1000))
      recorded.current = true
    }
  }
  async function play(uci: string) {
    if (!review || !best || complete || busy) return
    const controller = new AbortController()
    job.current = controller
    setBusy(true)
    setTried(uci)
    setResult(undefined)
    try {
      const fen = afterCandidate(base, uci)
      const candidate =
        uci === move
          ? best
          : uci === game.moves[ply - 1].uci
            ? review.positions[ply].lines[0]
            : (
                await search(
                  game.initial,
                  [...pathAt(game, ply - 1), uci],
                  fen,
                  get().settings,
                  { limit: 'nodes', value: 125000 },
                  { signal: controller.signal, lines: 1 },
                )
              ).lines[0]
      if (controller.signal.aborted) return
      const { correct } = compareCandidate(base, best, candidate, uci)
      const reply = uci !== move ? lineMoves(fen, candidate.pv.slice(0, 2))[0]?.san : undefined
      const text = correct
        ? uci === move
          ? 'You found the engine’s first choice.'
          : 'That also preserves the position. Another strong choice is ' + san + '.'
        : reply
          ? 'Consider the reply ' + reply + '. Try another idea.'
          : 'There’s a stronger move. Try again.'
      setResult({ correct, text, uci, value: signed(candidate) })
      log(correct)
      sound(correct ? 'success' : 'error')
    } catch (e) {
      if (!controller.signal.aborted) {
        fail(e)
        setTried(undefined)
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const answer = () => {
    if (!move || complete) return
    job.current?.abort()
    setBusy(false)
    log(false, true)
    setRevealed(true)
    setResult(undefined)
    setTried(move)
  }
  return {
    busy,
    play,
    complete,
    ply,
    side: position(base).turn,
    fen: tried && enabled ? afterCandidate(base, tried) : base,
    last: tried,
    arrows:
      hint > 1 && move && !tried
        ? hint === 3
          ? arrow(move)
          : [{ orig: makeSquare(parseSquare(move.slice(0, 2))!), brush: 'yellow' }]
        : [],
    result,
    revealed,
    answer,
    san,
    hint: hint && best && move ? bestHint(base, move, hint) : '',
    giveHint: () => setHint((n) => Math.min(3, n + 1)),
    reset: () => {
      setTried(undefined)
      setResult(undefined)
    },
  }
}
export type Challenge = ReturnType<typeof useChallenge>
export function ChallengeCard({
  trial,
  next,
  exit,
  practice = false,
}: {
  trial: Challenge
  next: () => void
  exit: () => void
  practice?: boolean
}) {
  return (
    <div className="challenge">
      <div className="between mb-4">
        <span className="eyeline">
          <Target /> {practice ? 'Practice' : 'Try again'}
        </span>
        <Tool label={practice ? 'Leave exercise' : 'Exit retry'} icon={X} onClick={exit} />
      </div>
      <div className="flex items-start gap-4">
        <CoachAvatar />
        <div aria-live="polite">
          <h3>
            {trial.busy
              ? 'Checking your move…'
              : trial.revealed
                ? 'Best move: ' + trial.san
                : trial.result?.correct
                  ? 'Well played!'
                  : trial.result
                    ? 'One more try'
                    : sideName(trial.side) + ' to move'}
          </h3>
          <p>
            {trial.revealed
              ? 'Play through the continuation to see why it works.'
              : trial.result?.text ||
                'Find the strongest move on the board. The evaluation and move list are hidden.'}
          </p>
          {trial.result && (
            <div className="mt-2 text-sm muted">Evaluation after your move · {trial.result.value}</div>
          )}
        </div>
      </div>
      {trial.hint && !trial.complete && (
        <div className="hint">
          <Lightbulb />
          {trial.hint}
        </div>
      )}
      <div className="actions mt-5">
        {trial.complete ? (
          <>
            <Button onClick={exit}>Review position</Button>
            <Button variant="primary" onClick={next} icon={SkipForward}>
              {practice ? 'Next puzzle' : 'Next moment'}
            </Button>
          </>
        ) : trial.result ? (
          <Button variant="primary" icon={RotateCcw} onClick={trial.reset}>
            Try again
          </Button>
        ) : (
          <>
            <Button disabled={trial.busy} icon={Lightbulb} onClick={trial.giveHint}>
              Hint
            </Button>
            <Button disabled={trial.busy} onClick={trial.answer}>
              Show answer
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
export type MoveFilter = { color: string; grade: string }
export function MoveList({
  record,
  ply,
  go,
  hide = false,
  filter,
}: {
  record: RecordGame
  ply: number
  go: (n: number) => void
  hide?: boolean
  filter?: MoveFilter
}) {
  const { game, review } = record
  const times = useApp((s) => s.settings.showTime) && game.moves.some((m) => m.spent !== undefined)
  const container = useRef<HTMLDivElement>(null)
  const offset = game.moves[0]?.side === 'black' ? 1 : 0
  useLayoutEffect(() => {
    const area = container.current
    if (!area) return
    const el = area.querySelector<HTMLElement>('[aria-current="step"]')
    if (el) {
      const b = area.getBoundingClientRect(),
        r = el.getBoundingClientRect()
      area.scrollTop += r.top - b.top - b.height / 2 + r.height / 2
    } else if (!ply) area.scrollTop = 0
  }, [ply, game.id, filter])
  function included(j: number) {
    const m = game.moves[j]
    return (
      !!m &&
      (!filter?.color || sideName(m.side) === filter.color) &&
      (!filter?.grade || review?.moves[j]?.grade === filter.grade)
    )
  }
  const empty = filter && game.moves.length && !game.moves.some((_, j) => included(j))
  return (
    <div className="moves-scroll" ref={container}>
      {Array.from({ length: Math.ceil((game.moves.length + offset) / 2) }, (_, i) => {
        const first = i * 2 - offset
        if (!included(first) && !included(first + 1)) return null
        return (
          <div className="move-row" key={i}>
            <span className="move-num">{(game.moves[first] ?? game.moves[first + 1]).num}.</span>
            {[first, first + 1].map((j) => {
              const m = game.moves[j]
              const mark = review?.moves[j]
              return included(j) ? (
                <button
                  type="button"
                  key={j}
                  onClick={() => go(j + 1)}
                  aria-current={ply === j + 1 ? 'step' : undefined}
                  aria-label={moveLabel(m) + (mark && !hide ? ' ' + mark.grade : '')}
                >
                  <span>{m.san}</span>
                  {!hide && mark && <GradeIcon grade={mark.grade} />}
                  {times && m.spent !== undefined && <small>{clockText(m.spent)}</small>}
                </button>
              ) : (
                <span key={j} />
              )
            })}
          </div>
        )
      })}
      {empty ? <p className="p-4 muted">No moves match. Change the filters above.</p> : null}
      {!game.moves.length && <p className="p-4 muted">Play a move on the board to start a new line.</p>}
    </div>
  )
}
function ChooseCoach({ close }: { close: () => void }) {
  const settings = useApp((s) => s.settings)
  return (
    <Modal title="Choose a coach" close={close}>
      <div className="coach-choices">
        {(['Guide', 'Analyst', 'Encourager'] as const).map((variant, i) => (
          <button
            key={variant}
            aria-pressed={settings.coach === variant}
            onClick={() => settingsPatch({ coach: variant })}
          >
            <CoachAvatar variant={variant} />
            <span>
              <b>{variant}</b>
              <small>
                {
                  [
                    'Focus on the idea behind the move.',
                    'Include the expected score and evaluation.',
                    'Recognize strong play as you progress.',
                  ][i]
                }
              </small>
            </span>
          </button>
        ))}
      </div>
      <div className="setting-line">
        Read moves aloud
        <Toggle
          label="Coach narration"
          checked={settings.voice}
          onChange={(voice) => settingsPatch({ voice })}
        />
      </div>
      <div className="actions mt-4">
        <Button variant="primary" onClick={close}>
          Done
        </Button>
      </div>
    </Modal>
  )
}
function OpeningMoment({ record }: { record: Reviewed }) {
  const library = useApp((s) => s.library)
  const recommendations = useApp((s) => s.settings.recommendations)
  const [show, open] = useState(false)
  const [lesson, choose] = useState<Skill>()
  const game = record.game
  const past = library.filter(
    (g) => g.id !== game.id && g.source !== 'Example' && g.opening === game.opening && g.result !== '*',
  )
  const wins = past.filter((g) => winningSide(g.result) === g.color).length
  const draws = past.filter((g) => g.result === '1/2-1/2').length
  return (
    <>
      <button type="button" className="opening-brief" onClick={() => open(true)}>
        <BookOpen />
        <span>
          {game.eco} · {game.opening}
        </span>
        <ChevronRight />
      </button>
      {show && (
        <Modal title={game.opening} close={() => open(false)}>
          <p className="muted mb-3">{game.eco} · Last known opening position</p>
          <div className="line-steps">
            {game.moves.slice(0, game.lastBook).map((m, i) => (
              <button
                key={i}
                onClick={() => {
                  updateStudy({ ply: i + 1 })
                  open(false)
                }}
              >
                {m.side === 'white' || !i ? moveLabel(m) : m.san}
              </button>
            ))}
          </div>
          <p className="my-4">
            {past.length
              ? (() => {
                  const losses = past.length - draws - wins
                  return `In ${past.length} other ${past.length === 1 ? 'game' : 'games'} with this opening, you had ${wins} ${wins === 1 ? 'win' : 'wins'}, ${draws} ${draws === 1 ? 'draw' : 'draws'} and ${losses} ${losses === 1 ? 'loss' : 'losses'}.`
                })()
              : 'This is the first game with this opening in your personal library.'}
          </p>
          {recommendations && (
            <Button
              icon={BookOpen}
              variant="soft"
              onClick={() => {
                open(false)
                choose('Development')
              }}
            >
              Lesson · Get pieces into play
            </Button>
          )}
          <div className="actions">
            <Button onClick={() => open(false)}>Close</Button>
          </div>
        </Modal>
      )}
      {lesson && <Lesson key={lesson} skill={lesson} change={choose} close={() => choose(undefined)} />}
    </>
  )
}
export function CoachCard({
  record,
  ply,
  show,
  retry,
  go,
}: {
  record: Reviewed
  ply: number
  show: (kind: LineKind) => void
  retry: () => void
  go: (ply: number) => void
}) {
  const settings = useApp((s) => s.settings)
  const { game, review } = record
  const [explain, setExplain] = useState(false)
  const [coaches, choose] = useState(false)
  const mark = review.moves[ply - 1],
    move = game.moves[ply - 1]
  const text = mark ? coachText(mark, settings) : feedback(game, review)
  const before = review.positions[ply - 1]?.lines[0]
  const after = review.positions[ply].lines[0]
  const best = before?.pv[0]
  const better = best && best !== move?.uci
  const poor = mark && badGrades.includes(mark.grade)
  const nextLine = after.pv.length > 0
  const canRetry = !!best && before.pv[0] !== undefined
  useEffect(() => {
    if (settings.voice) narrate(text)
    return silence
  }, [text, settings.voice])
  return (
    <div className="coach-card">
      <div className="coach-copy">
        {settings.avatar && (
          <button
            type="button"
            className="coach-avatar"
            aria-label="Choose coach"
            onClick={() => choose(true)}
          >
            <CoachAvatar />
          </button>
        )}
        {coaches && <ChooseCoach close={() => choose(false)} />}
        <div className="grow min-w-0">
          <div className="coach-head">
            {mark ? (
              <>
                <GradeIcon grade={mark.grade} />
                <b>{moveLabel(move)}</b>
                <strong className={'tone ' + mark.grade}>{mark.grade}</strong>
              </>
            ) : (
              <strong>Opening position</strong>
            )}
            <Tool className="ml-auto" icon={Volume2} label="Read aloud" onClick={() => narrate(text)} />
            {mark && <Tool icon={CircleHelp} label="Why this grade?" onClick={() => setExplain(true)} />}
          </div>
          <p aria-live="polite">{text}</p>
          {ply > 0 && ply === game.lastBook && <OpeningMoment record={record} />}
        </div>
      </div>
      <div className="coach-actions">
        {nextLine && (
          <Button icon={Play} onClick={() => show(mark?.example ? 'example' : 'response')}>
            Show line
          </Button>
        )}
        {better && (
          <Button icon={Sparkles} onClick={() => show('best')}>
            Best move
          </Button>
        )}
        {canRetry && (
          <Button icon={RotateCcw} onClick={retry}>
            {poor ? 'Retry' : 'Practice'}
          </Button>
        )}
        {!nextLine && (
          <Button icon={RefreshCcw} onClick={() => go(0)}>
            Replay
          </Button>
        )}
      </div>
      {explain && mark && (
        <Modal title={moveLabel(move) + ' · ' + mark.grade} close={() => setExplain(false)}>
          <p>{mark.text}</p>
          <p className="muted mt-2">{mark.detail}</p>
          {after.pv.length > 0 && (
            <div className="mt-4">
              <span className="eyeline">Engine response</span>
              <button
                className="hint w-full text-left"
                onClick={() => {
                  setExplain(false)
                  show('response')
                }}
              >
                <Play />
                {lineMoves(move.fen, after.pv.slice(0, 5))
                  .map((m) => m.san)
                  .join('  ')}
              </button>
            </div>
          )}
          {better && (
            <div className="mt-3">
              <span className="eyeline">Alternative</span>
              <button
                className="hint w-full text-left"
                onClick={() => {
                  setExplain(false)
                  show('best')
                }}
              >
                <Play />
                {lineMoves(atPly(game, ply - 1), before.pv.slice(0, 5))
                  .map((m) => m.san)
                  .join('  ')}
              </button>
            </div>
          )}
          <div className="facts my-4">
            <div>
              Evaluation{' '}
              <b>
                {signed(before)} → {signed(after)}
              </b>
            </div>
            <div>
              Expected score lost <b>{(mark.loss * 100).toFixed(1)}%</b>
            </div>
            <div>
              Move accuracy <b>{mark.accuracy}%</b>
            </div>
            <div>
              Phase <b>{mark.phase}</b>
            </div>
            <div>
              Motif <b>{mark.motif}</b>
            </div>
            <div>
              Engine{' '}
              <b>
                {review.engine} · depth {before.depth}
              </b>
            </div>
          </div>
          <p className="muted text-sm">
            Grades use ReChess’s independent scoring model. A sound sacrifice, a critical move or a
            missed opportunity can take priority over the score-loss bands. Model v{review.version}.
          </p>
        </Modal>
      )}
    </div>
  )
}
export function LineCard({
  steps,
  step,
  select,
  playing,
  toggle,
  exit,
  label,
}: {
  steps: ReturnType<typeof lineMoves>
  step: number
  select: (n: number) => void
  playing: boolean
  toggle: () => void
  exit: () => void
  label: string
}) {
  return (
    <div className="coach-card">
      <div className="between">
        <div className="flex items-center gap-2 min-w-0">
          <b>{label}</b>
          <span className="muted text-xs">
            {step} / {steps.length}
          </span>
        </div>
        <Tool label="Return to game" icon={X} onClick={exit} />
      </div>
      <div className="line-steps">
        {steps.map((m, i) => (
          <button
            type="button"
            key={i}
            aria-current={step === i + 1 ? 'step' : undefined}
            onClick={() => select(i + 1)}
          >
            {m.side === 'white' || !i ? moveLabel(m) : m.san}
          </button>
        ))}
      </div>
      <div className="actions line-actions">
        <Tool
          label="Previous line move"
          icon={ChevronLeft}
          disabled={step === 0}
          onClick={() => select(Math.max(0, step - 1))}
        />
        <Button
          variant="soft"
          icon={ChevronRight}
          disabled={step === steps.length}
          onClick={() => select(Math.min(steps.length, step + 1))}
        >
          Next
        </Button>
        <Tool
          label={playing ? 'Pause' : step === steps.length ? 'Replay' : 'Autoplay'}
          icon={playing ? Pause : Play}
          onClick={toggle}
        />
        <Button className="ml-auto" icon={RotateCcw} onClick={exit}>
          Return
        </Button>
      </div>
    </div>
  )
}
export function GraphStrip({
  record,
  ply,
  go,
}: {
  record: Reviewed
  ply: number
  go: (n: number) => void
}) {
  const { review, game } = record
  const visible = useApp((s) => s.settings.showTime)
  const [timing, display] = useState(false)
  const hasClock = visible && game.moves.some((m) => m.spent !== undefined)
  const time = timing && hasClock
  const max = time ? Math.max(1, ...game.moves.map((m) => m.spent ?? 0)) : 1
  const value = game.moves[ply - 1]?.spent
  return (
    <div className="graph-strip">
      <div className="between">
        {hasClock ? (
          <button
            className="plot-switch"
            onClick={() => display((v) => !v)}
            title="Switch between evaluation and move times"
          >
            {time ? <ChartSpline /> : <Clock3 />}
            {time ? 'Time used' : 'Evaluation'}
          </button>
        ) : (
          <span>Evaluation</span>
        )}
        <b>
          {time
            ? value === undefined
              ? '—'
              : clockText(value)
            : signed(review.positions[ply].lines[0])}
        </b>
      </div>
      {time ? (
        <div className="graph time-chart">
          {game.moves.map((m, i) => (
            <button
              key={i}
              aria-current={ply === i + 1 ? 'step' : undefined}
              onClick={() => go(i + 1)}
              title={moveLabel(m) + ' · ' + (m.spent === undefined ? 'Unknown' : clockText(m.spent))}
              aria-label={
                moveLabel(m) + ' time used ' + (m.spent === undefined ? 'unknown' : clockText(m.spent))
              }
            >
              <span
                className={m.side}
                style={{
                  height: (m.spent === undefined ? 0 : Math.max(3, (100 * m.spent) / max)) + '%',
                }}
              />
            </button>
          ))}
        </div>
      ) : (
        <Graph game={game} review={review} ply={ply} onPly={go} />
      )}
    </div>
  )
}
export function Breakdown({ record, go }: { record: Reviewed; go?: (n: number) => void }) {
  const { review, game, study } = record
  const stats = reviewStats(game, review, study)
  return (
    <>
      <div className="score-pair">
        {sides.map((side) => (
          <div key={side}>
            <div className="flex items-center gap-2">
              <Avatar side={side} player={game[side]} />
              <span className="truncate">{game[side].name}</span>
            </div>
            <strong>{stats.accuracy[side]?.toFixed(1) ?? '—'}</strong>
            <span>Accuracy</span>
          </div>
        ))}
      </div>
      <div className="grades-table">
        {grades.map((g) => {
          const [w, b] = sides.map((s) => stats.counts[s][g] ?? 0)
          return (
            <button
              type="button"
              className={'tone ' + g}
              disabled={!go || !(w + b)}
              key={g}
              onClick={() => go?.(review.moves.findIndex((m) => m.grade === g) + 1)}
            >
              <span>{w}</span>
              <div>
                <GradeIcon grade={g} />
                {g}
              </div>
              <span>{b}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}
export function Overview({
  record,
  go,
  start,
}: {
  record: Reviewed
  go: (n: number) => void
  start: () => void
}) {
  const { review, game } = record
  return (
    <>
      <div className="overview scroll">
        <h3>{game.event && game.source === 'Example' ? game.event : game.opening}</h3>
        <p>{feedback(game, review)}</p>
        <Graph game={game} review={review} ply={record.study.ply} onPly={go} />
        <Breakdown record={record} go={go} />
        <div className="between engine-note">
          <span>
            {review.engine} · {review.mode}
          </span>
          <button onClick={() => openModal('report')}>
            Full report <ArrowRight />
          </button>
        </div>
      </div>
      <div className="panel-footer">
        <Button variant="primary" icon={Play} onClick={start}>
          Start review
        </Button>
      </div>
    </>
  )
}
export function Report({ record, close }: { record: Reviewed; close: () => void }) {
  const { game, review, study } = record
  const settings = useApp((s) => s.settings)
  const [lesson, choose] = useState<Skill>()
  const stats = reviewStats(game, review, study)
  const side = study.color ?? 'white'
  const mine = review.moves.filter((_, i) => game.moves[i].side === side)
  const strongest =
    mine.find((m) => m.grade === 'Brilliant') ??
    mine.find((m) => m.grade === 'Great') ??
    mine.find((m) => m.skill)
  const cost = mine.filter((m) => m.loss > 0).sort((a, b) => b.loss - a.loss)[0]
  const retries = Object.values(study.retries).flat()
  const target: Skill =
    cost?.phase === 'Endgame'
      ? 'Endgames'
      : cost?.phase === 'Opening'
        ? 'Development'
        : cost?.motif === 'Hanging piece'
          ? 'Defense'
          : 'Tactics'
  if (lesson)
    return <Lesson key={lesson} skill={lesson} change={choose} close={() => choose(undefined)} />
  return (
    <Modal title="Game report" close={close} wide>
      <p className="muted">{feedback(game, review)}</p>
      <div className="report-grid">
        <div>
          <Breakdown
            record={record}
            go={(n) => {
              close()
              updateStudy({ ply: n })
              set({ panel: 'moves' })
            }}
          />
        </div>
        <div className="report-details">
          <h3>Accuracy by phase</h3>
          {phaseNames.map((p) => (
            <div key={p} className="between">
              <span>{stats.phases.white[p] ?? '—'}</span>
              {p}
              <span>{stats.phases.black[p] ?? '—'}</span>
            </div>
          ))}
          <h3 className="mt-4">Performance estimate</h3>
          <p>
            {sides.map((c) => sideName(c) + ' ' + (performance(game, review, c) ?? '—')).join('  ·  ')}
          </p>
          <small>
            An informal range, independent of site ratings. Requires a player rating and eight non-book
            moves.
          </small>
          <h3 className="mt-4">{game[side].name}’s takeaways</h3>
          {strongest && (
            <p>
              <strong>Strength · </strong>
              {strongest.motif}. {strongest.text}
            </p>
          )}
          {cost && (
            <p>
              <strong>Work on · </strong>
              {cost.motif}. {lessons[target].goal}
            </p>
          )}
          {settings.recommendations && (
            <button className="link my-2" onClick={() => choose(target)}>
              <BookOpen />
              Lesson · {lessons[target].name}
            </button>
          )}
          <p>
            {retries.length
              ? retries.filter(Boolean).length + ' of ' + retries.length + ' retries correct. '
              : ''}
            {settings.skills && stats.skills.length + ' skill points earned.'}
          </p>
        </div>
      </div>
      <div className="actions mt-4">
        <Button
          icon={RotateCcw}
          onClick={() => {
            updateStudy({ ply: 0, finished: false })
            set({ panel: 'moves' })
            close()
          }}
        >
          Review again
        </Button>
        <Button
          icon={Target}
          variant="primary"
          onClick={() => {
            navigate('Practice')
            set({ practiceId: useApp.getState().puzzles.find((p) => p.gameId === game.id)?.id })
          }}
        >
          Practice mistakes
        </Button>
      </div>
    </Modal>
  )
}
export function ReviewSettings({ close }: { close: () => void }) {
  const s = useApp((x) => x.settings)
  return (
    <Modal title="Review options" close={close}>
      <div className="field">
        <label htmlFor="focus">Highlight key moves for</label>
        <select
          id="focus"
          value={s.focus}
          onChange={(e) => settingsPatch({ focus: e.target.value as typeof s.focus })}
        >
          {['Both', 'My moves', 'Opponent'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </div>
      <p className="mb-2 font-semibold">Pause on</p>
      <div className="grade-choices">
        {grades.map((g) => (
          <button
            className="btn"
            aria-pressed={s.pause.includes(g)}
            key={g}
            onClick={() =>
              settingsPatch({
                pause: s.pause.includes(g) ? s.pause.filter((x) => x !== g) : [...s.pause, g],
              })
            }
          >
            <GradeIcon grade={g} />
            {g}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {(
          [
            ['arrows', 'Best move arrows'],
            ['threats', 'Tactical highlights'],
            ['badges', 'Show grades on board'],
            ['autoplay', 'Play suggested lines automatically'],
            ['showTime', 'Move times'],
            ['bar', 'Evaluation bar'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="setting-line">
            {label}
            <Toggle checked={s[key]} label={label} onChange={(v) => settingsPatch({ [key]: v })} />
          </div>
        ))}
      </div>
    </Modal>
  )
}
export function Waiting({ id, game }: { id: string; game: Summary }) {
  const { queue, progress, jobError, paused } = useApp()
  const index = queue.findIndex((j) => j.id === id)
  return (
    <div className="waiting">
      <div className="mb-5">
        <CoachAvatar />
      </div>
      <h2>
        {index === -1
          ? 'Ready to review'
          : paused
            ? 'Review paused'
            : index
              ? 'In the queue'
              : 'Analyzing your game'}
      </h2>
      <p>{game.opening}</p>
      {index === 0 && progress && <ProgressMeter progress={progress} />}
      {jobError && <p className="danger-text">{jobError}</p>}
      <div className="actions mt-4">
        {index < 0 ? (
          <Button variant="primary" onClick={() => enqueue([id])} icon={Play}>
            Run review
          </Button>
        ) : (
          <>
            <Button icon={paused ? Play : Pause} onClick={() => pauseQueue(!paused)}>
              {paused ? 'Resume' : 'Pause'}
            </Button>
            <Button icon={X} onClick={() => cancelJobs([id])}>
              Cancel
            </Button>
          </>
        )}
      </div>
      <Button variant="quiet" onClick={() => navigate('Analysis')} icon={BookOpen}>
        Open analysis
      </Button>
    </div>
  )
}
export function ProgressMeter({ progress: p }: { progress: Progress }) {
  return (
    <div className="progress-block">
      <div className="between">
        <span>{p.stage}</span>
        <b>
          {p.done} / {p.total}
        </b>
      </div>
      <progress max={p.total} value={p.done} />
    </div>
  )
}
export function Forward({
  finish,
  onNext,
  onOptions,
}: {
  finish: boolean
  onNext: () => void
  onOptions: () => void
}) {
  return (
    <div className="panel-footer">
      <Tool label="Review options" icon={ListFilter} onClick={onOptions} />
      <Button variant="primary" onClick={onNext}>
        {finish ? 'Finish review' : 'Next key move'} <ChevronRight />
      </Button>
    </div>
  )
}
