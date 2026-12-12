import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  ArrowUpFromLine,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Ellipsis,
  Expand,
  ListFilter,
  FilePlus2,
  Flag,
  Heart,
  Keyboard,
  Maximize,
  Minimize,
  NotebookPen,
  Pause,
  Play,
  RotateCcw,
  ScanSearch,
  Settings2,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { makeSquare } from 'chessops/util'
import type { Color } from 'chessops/types'
import {
  atPly,
  extendLines,
  lineMoves,
  lineStatus,
  moveLabel,
  pathAt,
  position,
  saveNote,
  threatPosition,
} from '../lib/chess'
import { type RecordGame, type Mode, modes, grades, sideName } from '../lib/model'
import { keyMoves } from '../lib/scoring'
import { silence, sound } from '../lib/media'
import {
  cancelJobs,
  enqueue,
  fail,
  navigate,
  notify,
  openModal,
  set,
  settingsPatch,
  updateStudy,
  useApp,
} from '../lib/store'
import { BoardStage, arrow } from './Board'
import { Button, Modal, Options, Segment, Tool } from './UI'
import { Analysis, useEngine, useBot } from './Analysis'
import {
  ChallengeCard,
  CoachCard,
  Forward,
  GraphStrip,
  LineCard,
  MoveList,
  Overview,
  Report,
  ReviewSettings,
  Waiting,
  type LineKind,
  type MoveFilter,
  useChallenge,
} from './Review'

export function Workspace({ record }: { record: RecordGame }) {
  const { game, review, study } = record
  const { settings, page, modal, library, expanded, panel, queue } = useApp()
  const isAnalysis = page === 'Analysis'
  const [flip, setFlip] = useState(study.color === 'black')
  const [playing, setPlaying] = useState(false)
  const [retry, setRetry] = useState(false)
  const [options, setOptions] = useState(false)
  const [moveFilter, setMoveFilter] = useState<MoveFilter>({ color: '', grade: '' })
  const [filterOpen, filters] = useState(false)
  const [branch, setBranch] = useState<string[] | undefined>(isAnalysis ? study.variation : undefined)
  const [length, setLength] = useState(isAnalysis ? (study.variation?.length ?? 0) : 0)
  const [line, setLine] = useState<{ kind: LineKind; from: number; steps: GameSteps; step: number }>()
  const [run, setRun] = useState(true)
  const [infinite, setInfinite] = useState(false)
  const [lookAhead, setLookAhead] = useState(false)
  const [bot, setBot] = useState<Color>()
  const [note, setNote] = useState('')
  const [recheck, setRecheck] = useState(false)
  const [mode, setMode] = useState<Mode>(settings.mode)
  const [pausedAt, setPausedAt] = useState<number>()
  const split = useRef<HTMLDivElement>(null)
  const { ply } = study
  const summary = library.find((s) => s.id === game.id)
  const trial = useChallenge(record, ply, retry)
  const keys = keyMoves(record, settings)
  const moment = keys.find((k) => k > ply)
  const step = game.moves[ply - 1]
  const variation = useMemo(
    () => (isAnalysis ? branch?.slice(0, length) : undefined),
    [isAnalysis, branch, length],
  )
  const path = variation ?? pathAt(game, ply)
  const steps = useMemo(
    () => (variation ? lineMoves(game.initial, variation) : game.moves.slice(0, ply)),
    [variation, game, ply],
  )
  const current = steps.at(-1)?.fen ?? game.initial
  const outcome = useMemo(
    () => (isAnalysis ? lineStatus(game.initial, steps) : undefined),
    [game.initial, isAnalysis, steps],
  )
  const pass = useMemo(
    () => (isAnalysis && !bot && !outcome ? threatPosition(current) : undefined),
    [current, isAnalysis, bot, outcome],
  )
  const threatFen = lookAhead && run ? pass : undefined
  const live = useEngine(
    isAnalysis && run && !bot && !outcome,
    threatFen ?? game.initial,
    threatFen ? [] : path,
    threatFen ?? current,
    infinite,
  )
  const preview = line ? (line.step ? line.steps[line.step - 1].fen : atPly(game, line.from)) : undefined
  const fen = retry ? trial.fen : (preview ?? current)
  const last = retry
    ? trial.last
    : line
      ? (line.steps[line.step - 1]?.uci ?? game.moves[line.from - 1]?.uci)
      : path.at(-1)
  const mark = review?.moves[ply - 1]
  const ev = isAnalysis ? (run && !bot && !threatFen ? live.ev : undefined) : review?.positions[ply]
  const canPlay = !retry && !line && (!bot || (!outcome && position(fen).turn !== bot))
  const applied = record.review ? { ...record, review: record.review } : undefined
  const activeJob = queue.find((j) => j.id === game.id)
  const yourTurn = study.color ?? 'white'
  const reviewOnly = !isAnalysis && !!applied
  const pathKey = path.join(' ')
  const arrows = retry
    ? trial.arrows
    : line || bot
      ? []
      : isAnalysis
        ? threatFen
          ? arrow(live.ev?.lines[0]?.pv[0], 'red')
          : settings.arrows && run
            ? arrow(live.ev?.lines[0]?.pv[0])
            : []
        : [
            ...(settings.arrows && mark && step?.uci !== review?.positions[ply - 1]?.lines[0].pv[0]
              ? arrow(review?.positions[ply - 1].lines[0].pv[0], 'blue')
              : []),
            ...(settings.threats && mark
              ? mark.targets.map((s) => ({ orig: makeSquare(s), brush: 'yellow' }))
              : []),
          ]
  function reset() {
    setPlaying(false)
    setRetry(false)
    setLine(undefined)
    setBranch(undefined)
    setBot(undefined)
    setLookAhead(false)
    silence()
    if (study.variation) updateStudy({ variation: undefined })
  }
  function go(p: number, keepPlaying = false) {
    const n = Math.max(0, Math.min(p, game.moves.length))
    if (!keepPlaying) setPlaying(false)
    setLookAhead(false)
    setRetry(false)
    setBranch(undefined)
    setBot(undefined)
    setLine(undefined)
    if (n !== ply) sound(game.moves[n - 1]?.san.includes('x') ? 'capture' : 'move')
    if (panel === 'overview' && !isAnalysis) set({ panel: 'moves' })
    const award =
      settings.skills &&
      review?.moves[n - 1]?.skill &&
      game.moves[n - 1].side === yourTurn &&
      !study.visited.includes(n)
    updateStudy({ ply: n, variation: undefined, ...(award ? { visited: [...study.visited, n] } : {}) })
    if (award && !isAnalysis) notify('+1 ' + review?.moves[n - 1].skill)
  }
  function next() {
    if (moment) go(moment)
    else {
      reset()
      updateStudy({ finished: true })
      sound('finish')
      openModal('report')
    }
  }
  function select(moves: string[]) {
    setLookAhead(false)
    if (!moves.length) {
      go(0)
      return
    }
    if (!isAnalysis) set({ page: 'Analysis' })
    setPlaying(false)
    setRetry(false)
    setLine(undefined)
    const main = pathAt(game, moves.length)
    if (main.length === moves.length && main.every((u, i) => u === moves[i]) && !bot) {
      go(moves.length)
      return
    }
    setBranch(moves)
    setLength(moves.length)
    updateStudy({ lines: extendLines(study.lines, moves), variation: moves })
  }
  function makeMove(uci: string) {
    if (retry) {
      void trial.play(uci)
      return
    }
    sound('move')
    select([...path, uci])
  }
  useBot(outcome ? undefined : bot, game.initial, path, current, makeMove, () => setBot(undefined))
  function show(kind: LineKind) {
    if (!review) return
    const from = kind === 'best' ? ply - 1 : ply
    const pv =
      kind === 'example' ? (mark?.example ?? []) : review.positions[from].lines[0].pv.slice(0, 10)
    const steps = lineMoves(atPly(game, from), pv)
    if (!steps.length) return
    setLine({ kind, from, steps, step: 1 })
    setPlaying(settings.autoplay && steps.length > 1)
    sound(steps[0].san.includes('x') ? 'capture' : 'move')
  }
  function forward(delta: number, auto = false) {
    if (retry) return
    if (!auto) setPlaying(false)
    if (line) {
      const n = Math.max(0, Math.min(line.steps.length, line.step + delta))
      setLine({ ...line, step: n })
      if (n !== line.step) sound(line.steps[n - 1]?.san.includes('x') ? 'capture' : 'move')
      if (n === line.steps.length) setPlaying(false)
    } else if (branch) {
      const to = Math.max(0, Math.min(branch.length, length + delta))
      setBot(undefined)
      setLength(to)
      updateStudy({ variation: branch.slice(0, to) })
      if (length + delta >= branch.length) setPlaying(false)
    } else {
      go(ply + delta, auto)
      if (
        auto &&
        (ply + delta >= game.moves.length ||
          (!isAnalysis && settings.pause.includes(review?.moves[ply]?.grade ?? 'Book')))
      ) {
        setPlaying(false)
        setPausedAt(ply + delta)
      }
    }
  }
  function togglePlay() {
    if (playing) {
      setPlaying(false)
      return
    }
    if (line && line.step === line.steps.length) setLine({ ...line, step: 0 })
    else if (branch && length === branch.length) setLength(0)
    else if (!line && !branch && ply === game.moves.length) go(0)
    setPlaying(true)
  }
  function switchPage() {
    reset()
    if (isAnalysis) navigate('Review')
    else navigate('Analysis')
  }
  useEffect(() => {
    if (!playing || modal || options) return
    const t = setTimeout(() => forward(1, true), settings.speed)
    return () => clearTimeout(t)
  })
  useEffect(() => {
    if (modal === 'notes') setNote(study.notes[pathKey] ?? '')
  }, [modal, pathKey, study.notes])
  useEffect(() => {
    if (!isAnalysis) {
      setBranch(undefined)
      setBot(undefined)
    }
    setLine(undefined)
    setPlaying(false)
    setRetry(false)
  }, [isAnalysis])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        modal ||
        options ||
        recheck ||
        !settings.shortcuts ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector('[role="dialog"],[role="menu"]') ||
        (e.target as HTMLElement)?.matches('input,textarea,select,[contenteditable]')
      )
        return
      if (e.key === 'Escape') {
        reset()
        set({ expanded: false })
        return
      }
      if (e.key.toLowerCase() === 'f') {
        setFlip((v) => !v)
        return
      }
      if (retry) return
      switch (e.key) {
        case 'ArrowLeft':
          forward(-1)
          break
        case 'ArrowRight':
          forward(1)
          break
        case 'Home':
          if (line) {
            setPlaying(false)
            setLine({ ...line, step: 0 })
          } else go(0)
          break
        case 'End':
          if (line) {
            setPlaying(false)
            setLine({ ...line, step: line.steps.length })
          } else go(game.moves.length)
          break
        case ' ':
          if ((e.target as HTMLElement)?.tagName === 'BUTTON') return
          togglePlay()
          break
        case 'n':
          if (reviewOnly) next()
          break
        case 'r':
          if (reviewOnly && ply) {
            reset()
            setRetry(true)
            set({ panel: 'moves' })
          }
          break
        case 'a':
          switchPage()
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  if (!summary) return null
  const actions = (
    <>
      <Tool label="Flip board (F)" icon={ArrowLeftRight} onClick={() => setFlip((f) => !f)} />
      <div className="move-tools">
        <Tool
          label="First move (Home)"
          icon={SkipBack}
          disabled={retry}
          onClick={() => {
            if (line) {
              setPlaying(false)
              setLine({ ...line, step: 0 })
            } else go(0)
          }}
        />
        <Tool
          label="Previous move (←)"
          icon={ChevronLeft}
          disabled={retry || !(line?.step ?? (branch ? length : ply))}
          onClick={() => forward(-1)}
        />
        <Tool
          label={playing ? 'Pause' : 'Autoplay (Space)'}
          icon={playing ? Pause : Play}
          className="play-button"
          disabled={retry || !!bot}
          onClick={togglePlay}
        />
        <Tool
          label="Next move (→)"
          icon={ChevronRight}
          disabled={
            retry ||
            (line
              ? line.step === line.steps.length
              : branch
                ? length === branch.length
                : ply === game.moves.length)
          }
          onClick={() => forward(1)}
        />
        <Tool
          label="Last move (End)"
          icon={SkipForward}
          disabled={retry}
          onClick={() => {
            if (line) {
              setPlaying(false)
              setLine({ ...line, step: line.steps.length })
            } else go(game.moves.length)
          }}
        />
      </div>
      <Tool
        label={expanded ? 'Exit focus mode' : 'Focus mode'}
        icon={expanded ? Minimize : Maximize}
        onClick={() => set({ expanded: !expanded })}
      />
    </>
  )
  return (
    <div className="workspace">
      <header className="workspace-title between">
        <div className="flex gap-3 items-center min-w-0">
          <h1>{isAnalysis ? 'Analysis' : 'Game review'}</h1>
          <button className="game-info" onClick={() => openModal('game')}>
            {game.source === 'Example'
              ? 'The Opera Game, 1858'
              : game.eco
                ? game.eco + ' · ' + game.opening
                : game.event || game.opening}
          </button>
        </div>
        <div className="flex items-center gap-2">
          {activeJob && (
            <button className="engine-chip" onClick={() => openModal('queue')}>
              <span className="pulse" />
              Review queue
            </button>
          )}
          <Tool
            label={settings.sound ? 'Mute sound' : 'Enable sound'}
            icon={settings.sound ? Volume2 : VolumeX}
            onClick={() => settingsPatch({ sound: !settings.sound })}
          />
          <Tool
            label={study.favorite ? 'Remove favorite' : 'Favorite game'}
            className={study.favorite ? 'saved' : ''}
            icon={Heart}
            onClick={() => updateStudy({ favorite: !study.favorite })}
          />
          <Button icon={ArrowUpFromLine} onClick={() => openModal('export', fen)}>
            Export
          </Button>
          <Options
            label="More options"
            icon={Ellipsis}
            items={[
              { name: 'Game details', icon: Flag, fn: () => openModal('game') },
              { name: 'Full report', icon: Check, disabled: !review, fn: () => openModal('report') },
              {
                name: 'Run review again',
                icon: RotateCcw,
                fn: () => setRecheck(true),
                disabled: !game.moves.length || !!activeJob,
              },
              { name: 'Review options', icon: Settings2, fn: () => setOptions(true) },
              { name: 'New position', icon: FilePlus2, fn: () => openModal('position', fen) },
              {
                name: 'Copy FEN',
                icon: Copy,
                fn: () =>
                  void writeText(fen)
                    .then(() => notify('FEN copied'))
                    .catch(fail),
              },
              { name: 'Add comment', icon: NotebookPen, fn: () => openModal('notes') },
              { name: 'Keyboard shortcuts', icon: Keyboard, fn: () => openModal('help') },
              { name: 'Focus mode', icon: Expand, fn: () => set({ expanded: !expanded }) },
            ]}
          />
        </div>
      </header>
      <div
        className="split"
        ref={split}
        style={
          settings.panel
            ? {
                gridTemplateColumns: `minmax(0,1fr) var(--split-gap) clamp(318px, ${settings.panel}%, 51%)`,
              }
            : undefined
        }
      >
        <BoardStage
          game={game}
          ply={retry ? ply - 1 : ply}
          flip={flip}
          fen={fen}
          last={last}
          ev={ev}
          hideEval={retry || !!line || !!bot || !!threatFen || (isAnalysis && !run)}
          grade={reviewOnly && !line && !retry ? mark?.grade : undefined}
          onMove={
            retry
              ? trial.complete || trial.busy || trial.result
                ? undefined
                : makeMove
              : canPlay
                ? makeMove
                : undefined
          }
          arrows={arrows}
          drawn={!retry && !line ? study.annotations[pathKey] : undefined}
          onDraw={(shapes) => {
            if (!retry && !line)
              updateStudy({ annotations: { ...study.annotations, [pathKey]: shapes } })
          }}
          controls={actions}
        />
        <div
          className="divider"
          title="Drag to resize · Double-click to reset"
          onDoubleClick={() => settingsPatch({ panel: 0 })}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const rect = split.current!.getBoundingClientRect()
            const percent = Math.min(
              51,
              Math.max(28, ((rect.right - e.clientX - 10) * 100) / rect.width),
            )
            split.current!.style.gridTemplateColumns = `minmax(0,1fr) var(--split-gap) clamp(318px,${percent}%,51%)`
          }}
          onPointerUp={(e) => {
            const rect = split.current!.getBoundingClientRect()
            settingsPatch({
              panel: Math.min(
                51,
                Math.max(28, Math.round(((rect.right - e.clientX - 10) * 100) / rect.width)),
              ),
            })
          }}
        />
        <aside
          className="review-panel"
          aria-label={isAnalysis ? 'Engine analysis' : 'Game review panel'}
        >
          {isAnalysis ? (
            <Analysis
              record={record}
              outcome={outcome}
              canPass={!!pass}
              threatFen={threatFen}
              setLookAhead={setLookAhead}
              fen={current}
              path={path}
              branch={!!branch}
              go={go}
              select={select}
              play={makeMove}
              engine={run}
              setEngine={setRun}
              infinite={infinite}
              setInfinite={setInfinite}
              live={live}
              bot={bot}
              setBot={setBot}
              back={reset}
            />
          ) : (
            <>
              <div className="panel-top">
                <Segment
                  label="Review detail"
                  items={['Overview', 'Moves'] as const}
                  value={panel === 'moves' ? 'Moves' : 'Overview'}
                  onChange={(p) => {
                    reset()
                    set({ panel: p === 'Moves' ? 'moves' : 'overview' })
                  }}
                />
                <button className="link" onClick={switchPage}>
                  <ScanSearch />
                  Analyze
                </button>
              </div>
              {!applied ? (
                <Waiting game={summary} id={game.id} />
              ) : panel === 'overview' ? (
                <Overview record={applied} go={go} start={() => go(keys[0] ?? 1)} />
              ) : retry ? (
                <ChallengeCard trial={trial} exit={() => setRetry(false)} next={next} />
              ) : (
                <>
                  {line ? (
                    <LineCard
                      steps={line.steps}
                      step={line.step}
                      label={
                        line.kind === 'best'
                          ? 'Best alternative'
                          : line.kind === 'example'
                            ? 'Accepting the sacrifice'
                            : 'Engine continuation'
                      }
                      select={(n) => {
                        if (n !== line.step)
                          sound(line.steps[n - 1]?.san.includes('x') ? 'capture' : 'move')
                        setLine({ ...line, step: n })
                        setPlaying(false)
                      }}
                      playing={playing}
                      toggle={togglePlay}
                      exit={reset}
                    />
                  ) : (
                    <CoachCard
                      record={applied}
                      ply={ply}
                      show={show}
                      retry={() => {
                        reset()
                        setRetry(true)
                      }}
                      go={go}
                    />
                  )}
                  <GraphStrip record={applied} ply={ply} go={go} />
                  <div className="move-table-head">
                    <button
                      className="move-filter"
                      aria-label="Filter moves"
                      onClick={() => filters(true)}
                    >
                      <span>
                        {[moveFilter.color, moveFilter.grade].filter(Boolean).join(' · ') || 'Moves'}
                      </span>
                      <ListFilter />
                    </button>
                    <div>
                      {pausedAt === ply ? 'Autoplay paused · ' : ''}
                      {ply} / {game.moves.length}
                    </div>
                  </div>
                  <MoveList record={record} ply={ply} go={go} filter={moveFilter} />
                  {filterOpen && (
                    <Modal title="Filter moves" close={() => filters(false)}>
                      <p className="muted mb-4">
                        Filter the notation list. The arrows still step through the full game.
                      </p>
                      <Segment
                        label="Show moves by"
                        items={['Both', 'White', 'Black'] as const}
                        value={moveFilter.color || 'Both'}
                        onChange={(color) =>
                          setMoveFilter({ ...moveFilter, color: color === 'Both' ? '' : color })
                        }
                      />
                      <label className="field mt-4">
                        Move classification
                        <select
                          value={moveFilter.grade}
                          onChange={(e) => setMoveFilter({ ...moveFilter, grade: e.target.value })}
                        >
                          <option value="">All moves</option>
                          {grades.map((g) => (
                            <option key={g}>{g}</option>
                          ))}
                        </select>
                      </label>
                      <div className="actions mt-4">
                        <Button onClick={() => setMoveFilter({ color: '', grade: '' })}>
                          Clear filters
                        </Button>
                        <Button variant="primary" onClick={() => filters(false)}>
                          Done
                        </Button>
                      </div>
                    </Modal>
                  )}
                  <Forward finish={!moment} onNext={next} onOptions={() => setOptions(true)} />
                </>
              )}
            </>
          )}
        </aside>
      </div>
      {applied && modal === 'report' && <Report record={applied} close={() => openModal(null)} />}
      {options && <ReviewSettings close={() => setOptions(false)} />}
      {modal === 'game' && (
        <Modal title={game.event || 'Game details'} close={() => openModal(null)}>
          <div className="facts">
            <div>
              White <b>{game.white.name}</b>
            </div>
            <div>
              Black <b>{game.black.name}</b>
            </div>
            <div>
              Result <b>{game.result}</b>
            </div>
            <div>
              Date <b>{game.date || 'Unknown'}</b>
            </div>
            <div>
              Source <b>{game.source}</b>
            </div>
            <div>
              Opening{' '}
              <b>
                {game.eco} {game.opening}
              </b>
            </div>
            <div>
              Review as{' '}
              <Segment
                label="Your side"
                value={sideName(yourTurn)}
                items={['White', 'Black'] as const}
                onChange={(label) => {
                  const side = label === 'White' ? 'white' : 'black'
                  updateStudy({ color: side })
                  setFlip(side === 'black')
                }}
              />
            </div>
          </div>
          <div className="actions mt-4">
            <Button
              onClick={() => {
                openModal(null)
                go(game.lastBook)
              }}
            >
              Last book move
            </Button>
            <Button onClick={() => openModal(null)} variant="primary">
              Done
            </Button>
          </div>
        </Modal>
      )}
      {modal === 'notes' && (
        <Modal
          title={
            path.length
              ? 'Comment on ' +
                (branch ? lineMoves(game.initial, path).at(-1)?.san : moveLabel(game.moves[ply - 1]))
              : 'Starting position'
          }
          close={() => openModal(null)}
        >
          <textarea
            autoFocus
            rows={5}
            placeholder="What did you notice?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="actions mt-4">
            <Button
              variant="primary"
              onClick={() => {
                updateStudy({ notes: saveNote(study, path, note.trim()) })
                openModal(null)
                notify('Comment saved')
              }}
            >
              Save comment
            </Button>
          </div>
        </Modal>
      )}
      {recheck && (
        <Modal
          title="Run a new review"
          description="The current review stays available until the new analysis finishes. Your notes and variations are preserved."
          close={() => setRecheck(false)}
        >
          <select
            aria-label="Analysis mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            {modes.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <div className="actions mt-4">
            <Button onClick={() => setRecheck(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (activeJob) cancelJobs([game.id])
                enqueue([game.id], mode)
                setRecheck(false)
              }}
            >
              Run review
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
type GameSteps = ReturnType<typeof lineMoves>
