import { useEffect, useState } from 'react'
import {
  Eye,
  BookOpen,
  Bot,
  ChevronRight,
  CircleStop,
  CornerDownRight,
  Cpu,
  Gauge,
  ListTree,
  NotebookPen,
  Play,
  Plus,
  Settings2,
  Sparkles,
  Star,
  X,
} from 'lucide-react'
import { opposite } from 'chessops/util'
import type { Color } from 'chessops/types'
import {
  bookMoves,
  lineMoves,
  type lineStatus,
  variationGame,
  moveLabel,
  openingFor,
  position,
  winningSide,
} from '../lib/chess'
import { type Evaluation, type RecordGame, sideName } from '../lib/model'
import { signed } from '../lib/scoring'
import { addRecords, fail, openModal, settingsPatch, updateStudy, useApp } from '../lib/store'
import { search } from '../lib/engine'
import { openingHistory } from '../lib/db'
import { Button, Segment, Tool, Toggle } from './UI'
import { MoveList } from './Review'

export function useEngine(
  enabled: boolean,
  start: string,
  moves: string[],
  fen: string,
  infinite: boolean,
) {
  const settings = useApp((s) => s.settings)
  const resource = useApp((s) => s.resources)
  const [live, setLive] = useState<{ ev?: Evaluation; error?: string; running: boolean; key: string }>({
    running: false,
    key: '',
  })
  const history = moves.join(' ')
  const key = fen + '|' + history
  useEffect(() => {
    if (!enabled) return
    const abort = new AbortController()
    setLive({ key, running: true })
    const run = setTimeout(() => {
      const limit = infinite
        ? { limit: 'infinite' as const, value: 1 }
        : { limit: 'depth' as const, value: settings.depth }
      void search(start, history ? history.split(' ') : [], fen, settings, limit, {
        signal: abort.signal,
        update: (ev) => {
          if (!abort.signal.aborted) setLive({ key, ev, running: true })
        },
      })
        .then((ev) => {
          if (!abort.signal.aborted) setLive({ key, ev, running: false })
        })
        .catch((e) => {
          if (!abort.signal.aborted) setLive({ key, running: false, error: String(e) })
        })
    }, 130)
    return () => {
      clearTimeout(run)
      abort.abort()
    }
  }, [enabled, key, history, fen, infinite, settings, start, resource])
  return live.key === key ? live : { running: enabled, key }
}
export function useBot(
  bot: Color | undefined,
  start: string,
  moves: string[],
  fen: string,
  move: (uci: string) => void,
  stop: () => void,
) {
  const key = moves.join(' ')
  const settings = useApp((s) => s.settings)
  useEffect(() => {
    if (!bot || bot !== position(fen).turn || position(fen).isEnd()) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      void search(
        start,
        key ? key.split(' ') : [],
        fen,
        settings,
        { limit: 'movetime', value: 420 },
        { skill: settings.skill, lines: 1, signal: abort.signal },
      )
        .then((ev) => {
          if (!abort.signal.aborted && ev.best) move(ev.best)
        })
        .catch((e) => {
          if (!abort.signal.aborted) {
            fail(e)
            stop()
          }
        })
    }, 310)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
    // The search belongs to the current position and uses the callbacks from that render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot, fen, start, key, settings])
}
function Explorer({ fen, move }: { fen: string; move: (uci: string) => void }) {
  const [history, setHistory] = useState<{ result: string; uci: string }[]>([])
  const entry = openingFor(fen)
  const pos = position(fen)
  useEffect(() => {
    let current = true
    setHistory([])
    void openingHistory(fen)
      .then((rows) => {
        if (current) setHistory(rows)
      })
      .catch(fail)
    return () => {
      current = false
    }
  }, [fen])
  const options = Array.from(new Set([...bookMoves(fen), ...history.map((x) => x.uci)]))
    .map((uci) => {
      const step = lineMoves(fen, [uci])[0]
      if (!step) return
      const played = history.filter((x) => x.uci === uci)
      const wins = played.filter((x) => winningSide(x.result) === pos.turn).length
      const draws = played.filter((x) => x.result === '1/2-1/2').length
      const losses = played.filter((x) => winningSide(x.result) === opposite(pos.turn)).length
      return { step, count: played.length, wins, draws, losses, name: openingFor(step.fen)?.[1] }
    })
    .filter((x) => x !== undefined)
    .sort((a, b) => b.count - a.count)
  return (
    <div className="explorer scroll">
      <h3>{entry ? entry[0] + ' · ' + entry[1] : 'Opening explorer'}</h3>
      <p className="sub mt-1 mb-3">
        {history.length} local {history.length === 1 ? 'game' : 'games'} with this position ·{' '}
        {sideName(pos.turn)} to move
      </p>
      {options.length ? (
        <div>
          <div className="between sub py-2">
            <span>Continuation</span>
            <span>Wins / Draws / Losses</span>
          </div>
          {options.map(({ step, name, count, wins, draws, losses }) => (
            <button className="explore-row" key={step.uci} onClick={() => move(step.uci)}>
              <b>{step.san}</b>
              <span className="grow min-w-0 truncate">{name || 'Continuation'}</span>
              <small>{count ? `${wins} / ${draws} / ${losses}` : 'Book'}</small>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      ) : (
        <p>No continuation in the local opening book or your library.</p>
      )}
    </div>
  )
}
export function VariationList({
  record,
  path,
  choose,
}: {
  record: RecordGame
  path: string[]
  choose: (path: string[]) => void
}) {
  const lines = record.study.lines
  return (
    <div className="variations scroll">
      {lines.length === 0 && (
        <p className="muted">
          Play another move on the board to create a variation. Lines and comments save automatically.
        </p>
      )}
      {lines.map((line, i) => {
        const first = line.findIndex((u, j) => record.game.moves[j]?.uci !== u)
        const split = first < 0 ? 0 : first
        const steps = lineMoves(record.game.initial, line).slice(split)
        return (
          <div className="branch" key={line.join(' ')}>
            <div className="between">
              <span>
                <CornerDownRight size={14} /> {i === 0 ? 'Main variation' : 'Variation ' + (i + 1)}
              </span>
              <div className="flex gap-1">
                {i > 0 && (
                  <Tool
                    label="Promote variation"
                    icon={Star}
                    onClick={() => updateStudy({ lines: [line, ...lines.filter((_, j) => j !== i)] })}
                  />
                )}
                <Tool
                  label="Delete variation"
                  icon={X}
                  onClick={() => updateStudy({ lines: lines.filter((_, j) => j !== i) })}
                />
              </div>
            </div>
            <div className="line-steps">
              {steps.map((m, k) => (
                <button
                  type="button"
                  key={k}
                  onClick={() => choose(line.slice(0, split + k + 1))}
                  aria-current={
                    path.join(' ') === line.slice(0, split + k + 1).join(' ') ? 'step' : undefined
                  }
                >
                  {!k || m.side === 'white' ? moveLabel(m) : m.san}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
type AnalysisProps = {
  record: RecordGame
  outcome: ReturnType<typeof lineStatus>
  canPass: boolean
  threatFen?: string
  setLookAhead: (v: boolean) => void
  fen: string
  path: string[]
  branch: boolean
  go: (n: number) => void
  select: (path: string[]) => void
  play: (uci: string) => void
  engine: boolean
  setEngine: (v: boolean) => void
  infinite: boolean
  setInfinite: (v: boolean) => void
  live: ReturnType<typeof useEngine>
  bot?: Color
  setBot: (v?: Color) => void
  back: () => void
}
export function Analysis({
  record,
  outcome,
  canPass,
  threatFen,
  setLookAhead,
  fen,
  path,
  branch,
  go,
  select,
  play,
  engine,
  setEngine,
  infinite,
  setInfinite,
  live,
  bot,
  setBot,
  back,
}: AnalysisProps) {
  const settings = useApp((s) => s.settings)
  const [tab, switchTab] = useState<'Moves' | 'Lines' | 'Book'>('Moves')
  const [options, setOptions] = useState(false)
  const note = record.study.notes[path.join(' ')]
  const pos = position(fen)
  const first = outcome ? undefined : live.ev?.lines[0]
  const status = outcome
    ? outcome.winner
      ? sideName(outcome.winner) + ' wins by checkmate'
      : 'Draw by ' + outcome.reason
    : sideName(pos.turn) + ' to move' + (pos.isCheck() ? ' · Check' : '')
  return (
    <>
      <div className="engine-box">
        <div className="between">
          <b className="flex gap-2 items-center">
            <Cpu size={18} />
            {live.ev?.name || 'Local engine'}
          </b>
          <div className="flex items-center gap-2">
            <Tool
              label="Show opponent threats"
              icon={Eye}
              disabled={!canPass || !engine}
              aria-pressed={!!threatFen}
              className={threatFen ? 'saved' : ''}
              onClick={() => setLookAhead(!threatFen)}
            />
            <Tool label="Engine options" icon={Settings2} onClick={() => setOptions((v) => !v)} />
            <Toggle
              label="Enable engine"
              disabled={!!bot}
              checked={engine && !bot}
              onChange={setEngine}
            />
          </div>
        </div>
        {options && (
          <div className="engine-options">
            <label>
              Lines
              <select value={settings.lines} onChange={(e) => settingsPatch({ lines: +e.target.value })}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Depth
              <input
                type="number"
                value={settings.depth}
                min="1"
                max="99"
                onChange={(e) => settingsPatch({ depth: Math.max(1, Math.min(99, +e.target.value)) })}
              />
            </label>
            <label>
              Infinite
              <Toggle label="Infinite search" checked={infinite} onChange={setInfinite} />
            </label>
            <label>
              Evaluation
              <Toggle
                label="Show evaluation bar"
                checked={settings.bar}
                onChange={(bar) => settingsPatch({ bar })}
              />
            </label>
            <label>
              Variations
              <Toggle
                label="Show engine lines"
                checked={settings.showLines}
                onChange={(showLines) => settingsPatch({ showLines })}
              />
            </label>
            <label>
              Grades
              <Toggle
                label="Analysis grades"
                checked={settings.analysisGrades}
                onChange={(analysisGrades) => settingsPatch({ analysisGrades })}
              />
            </label>
          </div>
        )}
        {bot ? (
          <div className="bot-mode">
            <Bot /> You play {sideName(opposite(bot))}
            <button className="link" onClick={() => setBot(opposite(bot))}>
              Switch
            </button>
            <Button variant="quiet" onClick={() => setBot()} icon={CircleStop}>
              End
            </Button>
          </div>
        ) : (
          engine && (
            <>
              <div className="engine-detail">
                {live.running && <span className="pulse" />}
                {live.error ? (
                  <span className="danger-text">{live.error}</span>
                ) : first && !outcome ? (
                  <>
                    <Gauge size={14} /> Depth {first.depth}
                    {!infinite && '/' + settings.depth} · {Math.round(first.nps / 1000).toLocaleString()}{' '}
                    kN/s · {first.nodes.toLocaleString()} nodes
                  </>
                ) : outcome ? (
                  status
                ) : (
                  'Calculating…'
                )}
              </div>
              {threatFen && (
                <div className="threat-now">
                  <b>If {sideName(pos.turn)} passed a turn</b>
                  <p>
                    {first
                      ? lineMoves(threatFen, first.pv.slice(0, 6))
                          .map((m, i) => (!i || m.side === 'white' ? moveLabel(m) : m.san))
                          .join('  ')
                      : 'Looking for the opponent’s strongest reply…'}
                  </p>
                  <button className="link" onClick={() => setLookAhead(false)}>
                    Back to analysis
                  </button>
                </div>
              )}
              {!outcome && !threatFen && settings.showLines && (
                <div className="pv-list scroll">
                  {live.ev?.lines.map((l) => (
                    <div className="pv" key={l.pv[0]}>
                      <button
                        className={'pv-eval ' + (l.cp < 0 ? 'black' : '')}
                        onClick={() => play(l.pv[0])}
                      >
                        {signed(l)}
                      </button>
                      <div className="pv-line">
                        {lineMoves(fen, l.pv.slice(0, 14)).map((m, j) => (
                          <button key={j} onClick={() => select([...path, ...l.pv.slice(0, j + 1)])}>
                            {!j || m.side === 'white' ? moveLabel(m) : m.san}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!threatFen && first?.wdl && (
                <div className="wdl" title="Stockfish win / draw / loss estimate">
                  {first.wdl.map((v, i) => (
                    <div key={i} style={{ flex: v }}>
                      {v > 120 ? (v / 10).toFixed(0) + '%' : ''}
                    </div>
                  ))}
                </div>
              )}
            </>
          )
        )}
      </div>
      <div className="analysis-tabs">
        <Segment
          items={['Moves', 'Lines', 'Book'] as const}
          value={tab}
          onChange={switchTab}
          label="Analysis tools"
        />
        <Tool label="Edit position" icon={Plus} onClick={() => openModal('position', fen)} />
        <Tool label="Add a comment" icon={NotebookPen} onClick={() => openModal('notes')} />
      </div>
      {branch && (
        <div className="branch-current">
          <div className="between">
            <span className="flex gap-2 items-center">
              <ListTree size={15} /> Variation
            </span>
            {!bot && !!path.length && (
              <button onClick={() => void addRecords([variationGame(record, path)]).catch(fail)}>
                Review line
              </button>
            )}
            <button onClick={back}>Return to game</button>
          </div>
          <div className="line-steps">
            {lineMoves(record.game.initial, path).map((m, i) =>
              i < path.length - 8 ? null : (
                <button key={i} onClick={() => select(path.slice(0, i + 1))}>
                  {m.side === 'white' || i === path.length - 8 ? moveLabel(m) : m.san}
                </button>
              ),
            )}
          </div>
        </div>
      )}
      {note && (
        <button className="position-note" onClick={() => openModal('notes')}>
          {note}
        </button>
      )}
      {tab === 'Moves' ? (
        <MoveList
          record={record}
          ply={branch ? -1 : path.length}
          go={go}
          hide={!!bot || !settings.analysisGrades}
        />
      ) : tab === 'Lines' ? (
        <VariationList record={record} path={path} choose={select} />
      ) : (
        <Explorer fen={fen} move={play} />
      )}
      <div className="analysis-footer">
        <span>{status}</span>
        {!bot && !outcome ? (
          <Button icon={Bot} onClick={() => setBot(opposite(pos.turn))}>
            Play engine
          </Button>
        ) : (
          <Button icon={Play} onClick={() => go(0)}>
            Restart
          </Button>
        )}
      </div>
    </>
  )
}
export function BookCallout({ game }: { game: RecordGame['game'] }) {
  return (
    <button
      className="book-callout"
      onClick={() => {
        updateStudy({ ply: game.lastBook })
        openModal('game')
      }}
    >
      <BookOpen />
      {game.opening}
      <Sparkles />
    </button>
  )
}
