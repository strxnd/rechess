import { useState } from 'react'
import { ChartNoAxesCombined, ChevronRight, GraduationCap, Target, Trophy } from 'lucide-react'
import { Lesson } from '../components/Lesson'
import {
  grades,
  skills,
  type Skill,
  phaseNames,
  sideName,
  type Summary,
  type Service,
} from '../lib/model'
import { winningSide, timeClass, dateLabel } from '../lib/chess'
import { mean, round } from '../lib/scoring'
import { fail, navigate, openGame, useApp, set } from '../lib/store'
import { lessons } from '../lib/training'
import { Button, Empty, GradeIcon, Metrics, Segment, Modal } from '../components/UI'
import { MatchName } from './Library'

function accuracy(g: Summary) {
  return g.stats?.accuracy[g.color]
}
function average(games: Summary[]) {
  const scores = games.flatMap((g) => accuracy(g) ?? [])
  return scores.length ? round(mean(scores)) + '%' : '—'
}
function Overview({ games }: { games: Summary[] }) {
  const graded = games.filter((g) => g.stats && accuracy(g) != null)
  const [hover, select] = useState<number>()
  const [detail, show] = useState<{ heading: string; games: Summary[] }>()
  const last = graded.slice(-60)
  const i = hover ?? last.length - 1
  const focused = last[i] ?? last.at(-1)
  const n = last.length
  const points = last.map((g, i) => ({ x: n === 1 ? 50 : (i / (n - 1)) * 100, y: 100 - accuracy(g)! }))
  const win = games.filter((g) => winningSide(g.result) === g.color).length
  const draw = games.filter((g) => g.result === '1/2-1/2').length
  const loss = games.filter((g) => winningSide(g.result) && winningSide(g.result) !== g.color).length
  const counters = grades.map((g) => ({
    g,
    n: graded.reduce((n, x) => n + (x.stats?.counts[x.color][g] ?? 0), 0),
  }))
  const played = win + draw + loss
  const leads = graded.filter((g) => (g.stats?.hadLead || g.stats?.converted) && g.result !== '*')
  const recoveries = graded.filter((g) => (g.stats?.behind || g.stats?.recovered) && g.result !== '*')
  const rate = (n: number, total: number) =>
    total ? Math.round((100 * n) / total) + '% · ' + n + '/' + total : '—'
  return (
    <>
      <Metrics
        items={[
          ['Reviewed', graded.length],
          ['Average accuracy', average(graded)],
          ['Win rate', played ? Math.round((100 * win) / played) + '%' : '—'],
          ['Blunders / game', graded.length ? round(counters.at(-1)!.n / graded.length) : '—'],
        ]}
      />
      <div className="insights-grid">
        <section className="card trend">
          <h3>Accuracy over time</h3>
          <p className="sub">
            {n === 1 ? '1 reviewed game' : `Last ${n} reviewed games · oldest first`}
          </p>
          {focused ? (
            <>
              <div className="trend-chart">
                {[100, 75, 50, 25, 0].map((value) => (
                  <div className="trend-grid" key={value} style={{ top: 100 - value + '%' }}>
                    <span>{value}</span>
                  </div>
                ))}
                <svg width="100%" height="100%" viewBox="0 0 500 120" preserveAspectRatio="none">
                  <polyline
                    points={points.map((p) => p.x * 5 + ',' + p.y * 1.2).join(' ')}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                {last.map((g, j) => (
                  <button
                    aria-label={g.white.name + ' vs ' + g.black.name + ', accuracy ' + accuracy(g)}
                    key={g.id}
                    style={{ left: points[j].x + '%', top: points[j].y + '%' }}
                    className={i === j ? 'current' : ''}
                    onMouseEnter={() => select(j)}
                    onFocus={() => select(j)}
                    onClick={() => void openGame(g.id).catch(fail)}
                  />
                ))}
              </div>
              <button
                className="between focus-game"
                onClick={() => void openGame(focused.id).catch(fail)}
              >
                <span className="min-w-0">
                  <MatchName item={focused} />
                  <small>{dateLabel(focused.date)}</small>
                </span>
                <b>{accuracy(focused)}%</b>
                <ChevronRight size={17} />
              </button>
            </>
          ) : (
            <p className="muted py-8">Review a game to start tracking accuracy.</p>
          )}
        </section>
        <section className="card">
          <h3>Results</h3>
          <div className="results-bar">
            {[win, draw, loss].map((v, i) => (
              <span key={i} style={{ flex: v }} />
            ))}
          </div>
          <div className="facts">
            {['Wins', 'Draws', 'Losses'].map((k, j) => (
              <div key={k}>
                <span>{k}</span>
                <b>{[win, draw, loss][j]}</b>
              </div>
            ))}
          </div>
          <p className="sub mt-3">
            {games.length - played === 1
              ? '1 unfinished game or position excluded.'
              : `${games.length - played} unfinished games or positions excluded.`}
          </p>
        </section>
        <section className="card">
          <h3>Move quality</h3>
          <div className="grade-counts">
            {counters.map(({ g, n }) => (
              <button
                type="button"
                key={g}
                disabled={!n}
                onClick={() =>
                  show({
                    heading: g + ' moves',
                    games: graded.filter((x) => x.stats?.counts[x.color][g]),
                  })
                }
              >
                <GradeIcon grade={g} />
                <span>{g}</span>
                <b>{n}</b>
              </button>
            ))}
          </div>
        </section>
        <section className="card">
          <h3>Game phases</h3>
          <div className="facts">
            {phaseNames.map((p) => {
              const data = graded.flatMap((x) => x.stats?.phases[x.color][p] ?? [])
              return (
                <div key={p}>
                  {p}
                  <b>{data.length ? round(mean(data)) + '%' : '—'}</b>
                </div>
              )
            })}
            <div>
              <button
                className="link"
                onClick={() => show({ heading: 'Games with a clear lead', games: leads })}
              >
                Leads converted
              </button>
              <b>{rate(leads.filter((x) => x.stats?.converted).length, leads.length)}</b>
            </div>
            <div>
              <button
                className="link"
                onClick={() => show({ heading: 'Games played from behind', games: recoveries })}
              >
                Recoveries
              </button>
              <b>{rate(recoveries.filter((x) => x.stats?.recovered).length, recoveries.length)}</b>
            </div>
            <div>
              <button
                className="link"
                onClick={() =>
                  show({
                    heading: 'Errors with 15 seconds or less',
                    games: graded.filter((x) => x.stats!.timeTrouble > 0),
                  })
                }
              >
                Errors in time pressure
              </button>
              <b>{graded.reduce((n, x) => n + x.stats!.timeTrouble, 0)}</b>
            </div>
            <div>
              Mean centipawn loss
              <b>{graded.length ? round(mean(graded.map((x) => x.stats!.cpLoss))) : '—'}</b>
            </div>
          </div>
        </section>
      </div>
      {detail && (
        <Modal title={detail.heading} close={() => show(undefined)}>
          <p className="muted mb-3">
            {detail.games.length} matching {detail.games.length === 1 ? 'game' : 'games'}. Select one to
            review it.
          </p>
          {detail.games
            .slice()
            .reverse()
            .map((g) => (
              <button
                className="between open-match"
                key={g.id}
                onClick={() => void openGame(g.id).catch(fail)}
              >
                <MatchName item={g} />
                <small>
                  {dateLabel(g.date)} · {g.result}
                </small>
              </button>
            ))}
        </Modal>
      )}
      <div className="card rating-table">
        <h3>Ratings by platform</h3>
        {(['Chess.com', 'Lichess'] as Service[]).map((site) => {
          const gamesAt = games.filter((g) => g.source === site && g[g.color].rating)
          const speeds = new Set(gamesAt.map((g) => timeClass(g.control)))
          return speeds.size ? (
            Array.from(speeds).map((s) => {
              const sample = gamesAt.filter((g) => timeClass(g.control) === s)
              const last = sample.at(-1)!
              return (
                <button
                  type="button"
                  className="between w-full"
                  key={site + s}
                  onClick={() => show({ heading: site + ' · ' + s, games: sample })}
                >
                  <b>
                    {site} · {s}
                  </b>
                  <span>
                    {sample.length} {sample.length === 1 ? 'game' : 'games'} · {average(sample)} accuracy
                  </span>
                  <RatingLine games={sample} />
                  <span>
                    {sample[0][sample[0].color].rating} → {last[last.color].rating}
                  </span>
                </button>
              )
            })
          ) : (
            <p className="sub mt-3" key={site}>
              No rated {site} games in this selection.
            </p>
          )
        })}
      </div>
    </>
  )
}
function Openings({ games }: { games: Summary[] }) {
  const [selected, open] = useState('')
  const groups = new Map<string, Summary[]>()
  for (const game of games) {
    const key = game.opening
    const group = groups.get(key) ?? []
    group.push(game)
    groups.set(key, group)
  }
  return (
    <div className="card opening-table">
      <div>
        <b>Opening</b>
        <span>Games</span>
        <span>W / D / L</span>
        <span>Accuracy</span>
        <span />
      </div>
      {[...groups]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([name, items]) => {
          const wins = items.filter((g) => g.color === winningSide(g.result)).length
          const losses = items.filter(
            (g) => winningSide(g.result) && g.color !== winningSide(g.result),
          ).length
          const draws = items.filter((g) => g.result === '1/2-1/2').length
          return (
            <section key={name}>
              <button
                className="opening-row"
                onClick={() => open(name === selected ? '' : name)}
                aria-expanded={name === selected}
              >
                <b>
                  {items[0].eco} {name}
                </b>
                <span>{items.length}</span>
                <span>
                  {wins} / {draws} / {losses}
                </span>
                <span>{average(items)}</span>
                <ChevronRight size={17} />
              </button>
              {selected === name &&
                items.map((g) => (
                  <button
                    className="between open-match"
                    key={g.id}
                    onClick={() => void openGame(g.id).catch(fail)}
                  >
                    <MatchName item={g} />
                    <small>
                      {sideName(g.color)} · {dateLabel(g.date)}
                    </small>
                  </button>
                ))}
            </section>
          )
        })}
    </div>
  )
}
function RatingLine({ games }: { games: Summary[] }) {
  const scores = games.slice(-100).map((g) => g[g.color].rating!)
  const lo = Math.min(...scores),
    hi = Math.max(...scores)
  return (
    <svg viewBox="0 0 125 30" width="125" height="30" aria-label="Rating over time" className="accent">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        points={scores
          .map((v, i) =>
            [
              (i * 125) / (scores.length - 1 || 1),
              hi === lo ? 15 : 28 - ((v - lo) / (hi - lo)) * 26,
            ].join(','),
          )
          .join(' ')}
      />
    </svg>
  )
}
function Skills({ games }: { games: Summary[] }) {
  const puzzles = useApp((s) => s.puzzles)
  const completed = useApp((s) => s.settings.completedLessons)
  const [lesson, chooseLesson] = useState<Skill>()
  const selected = new Map(games.map((g) => [g.id, g.color]))
  const collected = games.flatMap((g) => g.stats?.skills ?? [])
  const counts = new Map<string, number>()
  for (const p of puzzles) {
    if (selected.get(p.gameId) !== p.side) continue
    counts.set(p.theme, (counts.get(p.theme) ?? 0) + 1)
  }
  const weakness = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4)
  return (
    <>
      <div className="card skill-top">
        <GraduationCap />
        <div className="grow">
          <h3>Learning goals</h3>
          <p className="muted">
            Visit a strong move in review to earn a skill point. Each move counts once. Earn a milestone
            every 10 points. You’ve completed {completed.length} of {skills.length} lessons.
          </p>
        </div>
        <Button variant="soft" icon={Target} onClick={() => navigate('Practice')}>
          Practice
        </Button>
      </div>
      {weakness.length > 0 && (
        <div className="card weak">
          <h3>Common mistakes</h3>
          <div className="flex gap-2 mt-3 flex-wrap">
            {weakness.map(([name, n]) => (
              <button
                className="tag"
                key={name}
                onClick={() => {
                  navigate('Practice')
                  set({ practiceTheme: name })
                }}
              >
                {name} · {n}
              </button>
            ))}
          </div>
        </div>
      )}
      {lesson && (
        <Lesson
          key={lesson}
          skill={lesson}
          close={() => chooseLesson(undefined)}
          change={chooseLesson}
        />
      )}
      <div className="skill-grid">
        {skills.map((s) => {
          const count = collected.filter((x) => x === s).length
          return (
            <div className="card" key={s}>
              <div className="between">
                <h3>{s}</h3>
                <span className="flex items-center gap-1 sub">
                  {count >= 10 && <Trophy className="accent" size={19} />}
                  {count} / {(Math.floor(count / 10) + 1) * 10}
                </span>
              </div>
              <progress max={10} value={count % 10} />
              <b>{lessons[s].name}</b>
              <p className="muted">{lessons[s].goal}</p>
              <Button
                variant="soft"
                className="mt-4"
                icon={GraduationCap}
                onClick={() => chooseLesson(s)}
              >
                {completed.includes(s) ? 'Repeat lesson' : 'Start lesson'}
              </Button>
            </div>
          )
        })}
      </div>
    </>
  )
}
export function Insights() {
  const { library, settings } = useApp()
  const [tab, switchTab] = useState<'Overview' | 'Openings' | 'Skills'>('Overview')
  const [source, setSource] = useState('All sources')
  const [side, color] = useState('Both colors')
  const [speed, filter] = useState('All speeds')
  const games = library
    .filter(
      (g) =>
        g.length &&
        (g.source !== 'Example' || source === 'Example') &&
        (source === 'All sources' || g.source === source) &&
        (side === 'Both colors' || g.color === side.toLowerCase()) &&
        (speed === 'All speeds' || timeClass(g.control) === speed),
    )
    .sort((a, b) => (a.time ?? a.added) - (b.time ?? b.added))
  return (
    <div className="page scroll">
      <div className="page-content">
        <div className="page-header">
          <div>
            <h1>Insights</h1>
            <p>Based on your selected side in each saved game.</p>
          </div>
          <Segment
            label="Insights view"
            items={
              settings.skills
                ? (['Overview', 'Openings', 'Skills'] as const)
                : (['Overview', 'Openings'] as const)
            }
            value={tab}
            onChange={switchTab}
          />
        </div>
        <div className="practice-tools">
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
            {['All sources', 'Chess.com', 'Lichess', 'PGN', 'Example'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select value={side} onChange={(e) => color(e.target.value)} aria-label="Color">
            {['Both colors', 'White', 'Black'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select value={speed} onChange={(e) => filter(e.target.value)} aria-label="Time control">
            {['All speeds', 'Bullet', 'Blitz', 'Rapid', 'Classical', 'Daily', 'Untimed'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        {!games.length && tab !== 'Skills' ? (
          <Empty
            icon={ChartNoAxesCombined}
            title="No games in this selection"
            text="Import your games to see personal statistics. The built-in example is excluded from your totals."
          >
            <div className="actions">
              <Button
                onClick={() => {
                  setSource('Example')
                  filter('All speeds')
                  color('Both colors')
                }}
              >
                View example
              </Button>
              <Button variant="primary" onClick={() => navigate('Library')}>
                Library
              </Button>
            </div>
          </Empty>
        ) : tab === 'Overview' ? (
          <Overview games={games} />
        ) : tab === 'Openings' ? (
          <Openings games={games} />
        ) : (
          <Skills games={games} />
        )}
      </div>
    </div>
  )
}
