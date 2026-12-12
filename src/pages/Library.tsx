import { useMemo, useState } from 'react'
import {
  Archive,
  ArrowRight,
  BookOpen,
  Boxes,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  CirclePlay,
  Download,
  Ellipsis,
  FilePlus,
  FolderPlus,
  Heart,
  History,
  LayoutGrid,
  List,
  ListChecks,
  Pause,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react'
import { opposite } from 'chessops/util'
import { grades, sideName, type Summary } from '../lib/model'
import { atPly, dateLabel, exportPgn, timeClass, timeLabel, winningSide } from '../lib/chess'
import { Button, Empty, MiniBoard, Modal, Options, Source, Tool } from '../components/UI'
import { saveAs } from '../lib/imports'
import * as db from '../lib/db'
import {
  addRecords,
  createPosition,
  deleteGames,
  editGame,
  enqueue,
  fail,
  get,
  navigate,
  notify,
  openGame,
  openModal,
  pauseQueue,
  refresh,
  useApp,
} from '../lib/store'
import { ProgressMeter } from '../components/Review'
import { importOnline } from '../lib/imports'

function gameOutcome(g: Summary) {
  if (g.result === '1/2-1/2') return 'Draw'
  const winner = winningSide(g.result)
  return !winner ? 'Study' : winner === g.color ? 'Win' : 'Loss'
}
export function MatchName({ item: g }: { item: Summary }) {
  return (
    <span className="match-name">
      <span>{g.white.name}</span> <em>vs</em> <span>{g.black.name}</span>
    </span>
  )
}
export function LibraryRow({
  g,
  grid = false,
  selected,
  onSelect,
  manage,
}: {
  g: Summary
  grid?: boolean
  selected?: boolean
  onSelect?: () => void
  manage?: (kind: 'delete' | 'collection') => void
}) {
  const view = (analysis = false) => void openGame(g.id, analysis ? 'Analysis' : 'Review').catch(fail)
  const acc = g.stats?.accuracy[g.color]
  const pending = useApp((s) => s.queue.some((j) => j.id === g.id))
  return (
    <div className={`game-row ${grid ? 'grid-item' : ''} ${selected ? 'picked' : ''}`}>
      {onSelect && (
        <input
          type="checkbox"
          checked={!!selected}
          aria-label={'Select ' + g.white.name + ' vs ' + g.black.name}
          onChange={onSelect}
        />
      )}
      <button type="button" className="game-summary" onClick={() => view()}>
        <MiniBoard fen={g.finalFen} flip={g.color === 'black'} />
        <span className="game-row-title">
          <MatchName item={g} />
          <span className="sub truncate">
            {g.eco && g.eco + ' · '}
            {g.opening}
          </span>
        </span>
        <span className="row-source">
          <Source source={g.source} />
          <small>{dateLabel(g.date)}</small>
        </span>
        <span className="row-time">
          {timeClass(g.control)}
          <small>{timeLabel(g.control)}</small>
        </span>
        <span className={'result ' + gameOutcome(g)}>
          {g.result === '*' ? 'Study' : g.result === '1/2-1/2' ? '½–½' : g.result}
        </span>
        <span className="row-score">
          {pending ? 'Queued' : acc != null ? acc.toFixed(1) + '%' : g.length ? 'Review' : 'Explore'}
        </span>
      </button>
      {manage ? (
        <>
          <Tool
            className={g.favorite ? 'saved' : ''}
            icon={Heart}
            label={g.favorite ? 'Unfavorite' : 'Favorite'}
            onClick={() => void editGame(g.id, { favorite: !g.favorite }).catch(fail)}
          />
          <Options
            icon={Ellipsis}
            label="Game actions"
            items={[
              { name: 'Open analysis', icon: BookOpen, fn: () => view(true) },
              {
                name: 'Run review',
                icon: Play,
                fn: () => enqueue([g.id]),
                disabled: pending || !g.length,
              },
              { name: 'Edit collections', icon: FolderPlus, fn: () => manage('collection') },
              {
                name: 'Review as ' + sideName(opposite(g.color)),
                icon: History,
                fn: () => void editGame(g.id, { color: opposite(g.color) }).catch(fail),
              },
              { name: 'Remove game', icon: Trash2, danger: true, fn: () => manage('delete') },
            ]}
          />
        </>
      ) : (
        <Tool icon={ChevronRight} label="Open game" onClick={() => view()} />
      )}
    </div>
  )
}
export function Home() {
  const { library, active, puzzles, queue, progress, paused, settings } = useApp()
  const last = active ?? undefined
  const due = puzzles.filter((p) => p.due <= Date.now()).length
  const [sync, setSync] = useState(false)
  const profile = settings.profiles[0]
  async function latest() {
    if (!profile || settings.offline) return openModal('import')
    setSync(true)
    try {
      let id = ''
      await importOnline(
        { ...profile, link: '', count: 1, signal: new AbortController().signal },
        async (rows) => {
          if (!rows[0]) return
          await addRecords(rows, false)
          id = rows[0].game.id
        },
      )
      if (!id) throw new Error('No recent completed games were available.')
      await openGame(id)
    } catch (e) {
      fail(e)
    } finally {
      setSync(false)
    }
  }
  return (
    <div className="page scroll">
      <div className="page-content">
        <div className="page-header">
          <div>
            <h1>Home</h1>
            <p>Pick up a game or start a new study.</p>
          </div>
          <Button variant="primary" icon={Plus} onClick={() => openModal('import')}>
            Import game
          </Button>
        </div>
        <div className="home-grid">
          <div className="continue card">
            <div className="continue-copy">
              <div className="eyeline">
                <History /> {last ? 'Continue studying' : 'Getting started'}
              </div>
              <h2>
                {last
                  ? last.game.source === 'Example'
                    ? 'The Opera Game'
                    : last.game.white.name + ' vs ' + last.game.black.name
                  : 'Bring a game to the board'}
              </h2>
              <p>{last ? last.game.opening : 'Choose a PGN or import a game by username.'}</p>
              <Button
                variant="soft"
                icon={CirclePlay}
                onClick={() => (last ? void openGame(last.game.id).catch(fail) : openModal('import'))}
              >
                {last ? (last.game.moves.length ? 'Continue review' : 'Open study') : 'Import game'}
              </Button>
            </div>
            {last && (
              <MiniBoard fen={atPly(last.game, last.study.ply)} flip={last.study.color === 'black'} />
            )}
          </div>
          <div className="card quick-links">
            <button disabled={sync} onClick={() => void latest()}>
              <History />
              <span>
                <b>{sync ? 'Fetching game…' : 'Review latest game'}</b>
                <small>
                  {profile && !settings.offline
                    ? profile.source + ' · ' + profile.name
                    : 'Chess.com or Lichess'}
                </small>
              </span>
              <ArrowRight />
            </button>
            <button onClick={() => void createPosition().catch(fail)}>
              <FilePlus />
              <span>
                <b>New analysis</b>
                <small>Start from the initial position</small>
              </span>
              <ArrowRight />
            </button>
            <button onClick={() => navigate('Practice')}>
              <Target />
              <span>
                <b>Practice mistakes</b>
                <small>
                  {due} {due === 1 ? 'exercise' : 'exercises'} due
                </small>
              </span>
              <ArrowRight />
            </button>
          </div>
        </div>
        {!!queue.length && (
          <div className="card home-queue">
            <button className="grow text-left" onClick={() => openModal('queue')}>
              <b>
                {queue.length} {queue.length === 1 ? 'review' : 'reviews'}{' '}
                {paused ? 'paused' : 'in progress'}
              </b>
              {progress && <ProgressMeter progress={progress} />}
            </button>
            <Tool
              icon={paused ? Play : Pause}
              label={paused ? 'Resume' : 'Pause'}
              onClick={() => pauseQueue(!paused)}
            />
          </div>
        )}
        <div className="between section-head">
          <h2>Recent games</h2>
          <button className="link" onClick={() => navigate('Library')}>
            All games <ArrowRight />
          </button>
        </div>
        {library.length ? (
          <div className="card game-list">
            {library.slice(0, 6).map((g) => (
              <LibraryRow key={g.id} g={g} />
            ))}
          </div>
        ) : (
          <ExampleEmpty />
        )}
      </div>
    </div>
  )
}
function ExampleEmpty() {
  return (
    <Empty
      title="Your library is empty"
      text="Import a game or explore Paul Morphy’s 1858 miniature to try ReChess offline."
      icon={Archive}
    >
      <Button
        variant="soft"
        onClick={() =>
          void db
            .example()
            .then(async (r) => {
              await refresh()
              await openGame(r.game.id)
            })
            .catch(fail)
        }
      >
        Try an example game
      </Button>
    </Empty>
  )
}
const initialFilters = {
  source: '',
  color: '',
  result: '',
  time: '',
  grade: '',
  review: '',
  collection: '',
  since: '',
  until: '',
  opening: '',
  min: '',
}
export function Library() {
  const { library, queue } = useApp()
  const [q, search] = useState('')
  const [filters, filter] = useState(initialFilters)
  const [showFilters, toggle] = useState(false)
  const [grid, setGrid] = useState(false)
  const [favorites, heart] = useState(false)
  const [selection, choose] = useState<string[]>([])
  const [limit, show] = useState(60)
  const [sort, order] = useState('Recently added')
  const [modal, open] = useState<{ ids: string[]; kind: 'collection' | 'delete' }>()
  const [collection, name] = useState('')
  const updating = queue.length > 0
  const collections = Array.from(new Set(library.flatMap((g) => g.collections)))
  const filtered = useMemo(() => {
    const f = filters
    const rows = library.filter(
      (g) =>
        (!q ||
          [g.white.name, g.black.name, g.eco, g.opening, g.event, ...g.collections]
            .join(' ')
            .toLowerCase()
            .includes(q.toLowerCase())) &&
        (!favorites || g.favorite) &&
        (!f.source || g.source === f.source) &&
        (!f.color || sideName(g.color) === f.color) &&
        (!f.result || gameOutcome(g) === f.result) &&
        (!f.time || timeClass(g.control) === f.time) &&
        (!f.grade || g.stats?.counts[g.color][f.grade as (typeof grades)[number]]) &&
        (!f.collection || g.collections.includes(f.collection)) &&
        (!f.review || (f.review === 'Reviewed' ? !!g.stats : !g.stats)) &&
        (!f.min || (g.stats?.accuracy[g.color] ?? -1) >= Number(f.min)) &&
        (!f.since || g.date.replaceAll('.', '-') >= f.since) &&
        (!f.until || g.date.replaceAll('.', '-') <= f.until),
    )
    if (sort === 'Date played') rows.sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
    if (sort === 'Accuracy')
      rows.sort((a, b) => (b.stats?.accuracy[b.color] ?? -1) - (a.stats?.accuracy[a.color] ?? -1))
    return rows
  }, [library, q, favorites, filters, sort])
  const activeFilters = Object.values(filters).filter(Boolean).length
  function selectFilter(key: keyof typeof initialFilters, label: string, options: readonly string[]) {
    return (
      <select
        aria-label={label}
        value={filters[key]}
        onChange={(e) => filter({ ...filters, [key]: e.target.value })}
      >
        <option value="">{label}</option>
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    )
  }
  async function exportSelection() {
    try {
      const data: string[] = []
      for (const id of selection) {
        const r = await db.readOne(id)
        if (r) data.push(exportPgn(r))
      }
      if (await saveAs('ReChess collection.pgn', data.join('\n\n'))) notify('Collection exported')
    } catch (e) {
      fail(e)
    }
  }
  async function updateCollection(label: string, remove = false) {
    if (!modal || !label.trim()) return
    for (const id of modal.ids) {
      const g = get().library.find((g) => g.id === id)
      if (g)
        await editGame(id, {
          collections: remove
            ? g.collections.filter((n) => n !== label)
            : Array.from(new Set([...g.collections, label.trim()])),
        })
    }
    open(undefined)
    name('')
    choose([])
  }
  return (
    <div className="page scroll">
      <div className="page-content">
        <div className="page-header">
          <div>
            <h1>Library</h1>
            <p>
              {library.length} saved {library.length === 1 ? 'game' : 'games'} ·{' '}
              {library.filter((g) => g.stats).length} reviewed
            </p>
          </div>
          <div className="flex gap-2">
            {updating && (
              <Button icon={ListChecks} onClick={() => openModal('queue')}>
                {queue.length} queued
              </Button>
            )}
            <Button variant="primary" icon={Plus} onClick={() => openModal('import')}>
              Import games
            </Button>
          </div>
        </div>
        <div className="library-tools">
          <div className="search">
            <Search />
            <input
              type="search"
              placeholder="Search players, openings, collections…"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <Button
            icon={SlidersHorizontal}
            variant={showFilters || activeFilters ? 'soft' : 'secondary'}
            onClick={() => toggle((v) => !v)}
          >
            Filters {activeFilters || ''}
          </Button>
          <Tool
            icon={Heart}
            label="Favorites"
            className={favorites ? 'saved' : ''}
            onClick={() => heart((v) => !v)}
          />
          <Tool
            icon={grid ? List : LayoutGrid}
            label={grid ? 'List view' : 'Grid view'}
            onClick={() => setGrid((v) => !v)}
          />
        </div>
        {showFilters && (
          <div className="filter-grid card">
            {selectFilter('source', 'All sources', [
              'Chess.com',
              'Lichess',
              'PGN',
              'Example',
              'Position',
            ])}
            {selectFilter('color', 'Either color', ['White', 'Black'])}
            {selectFilter('result', 'All results', ['Win', 'Loss', 'Draw', 'Study'])}
            {selectFilter('time', 'All speeds', [
              'Bullet',
              'Blitz',
              'Rapid',
              'Classical',
              'Daily',
              'Untimed',
            ])}
            {selectFilter('grade', 'Move grade', grades)}
            {selectFilter('review', 'Review status', ['Reviewed', 'Unreviewed'])}
            {selectFilter('collection', 'All collections', collections)}
            <input
              type="number"
              min="0"
              max="100"
              value={filters.min}
              placeholder="Min accuracy"
              onChange={(e) => filter({ ...filters, min: e.target.value })}
            />
            <label>
              From
              <input
                type="date"
                value={filters.since}
                onChange={(e) => filter({ ...filters, since: e.target.value })}
              />
            </label>
            <label>
              Until
              <input
                type="date"
                value={filters.until}
                onChange={(e) => filter({ ...filters, until: e.target.value })}
              />
            </label>
            <Button
              variant="quiet"
              onClick={() => {
                filter(initialFilters)
                heart(false)
                search('')
              }}
            >
              Reset filters
            </Button>
          </div>
        )}
        <div className="between library-sort">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={!!filtered.length && filtered.every((g) => selection.includes(g.id))}
              onChange={(e) => choose(e.target.checked ? filtered.map((g) => g.id) : [])}
            />
            {selection.length
              ? selection.length + ' selected'
              : filtered.length + (filtered.length === 1 ? ' game' : ' games')}
          </label>
          {selection.length ? (
            <div className="flex items-center gap-2">
              <Button
                variant="soft"
                icon={ChartNoAxesCombined}
                onClick={() => {
                  enqueue(selection)
                  choose([])
                  openModal('queue')
                }}
              >
                Analyze
              </Button>
              <Tool
                icon={FolderPlus}
                label="Edit collections"
                onClick={() => open({ ids: selection, kind: 'collection' })}
              />
              <Tool
                icon={Download}
                label="Export selected games"
                onClick={() => void exportSelection()}
              />
              <Tool
                icon={Trash2}
                label="Delete selected games"
                onClick={() => open({ ids: selection, kind: 'delete' })}
              />
              <Tool label="Clear selection" icon={X} onClick={() => choose([])} />
            </div>
          ) : (
            <select aria-label="Sort by" value={sort} onChange={(e) => order(e.target.value)}>
              {['Recently added', 'Date played', 'Accuracy'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
        </div>
        {!library.length ? (
          <ExampleEmpty />
        ) : !filtered.length ? (
          <Empty
            icon={Search}
            title="No matching games"
            text="Try searching for another player or clearing the filters."
          >
            <Button
              onClick={() => {
                filter(initialFilters)
                search('')
                heart(false)
              }}
            >
              Clear filters
            </Button>
          </Empty>
        ) : (
          <div className={grid ? 'game-grid' : 'card game-list'}>
            {filtered.slice(0, limit).map((g) => (
              <LibraryRow
                g={g}
                key={g.id}
                grid={grid}
                selected={selection.includes(g.id)}
                onSelect={() =>
                  choose(
                    selection.includes(g.id)
                      ? selection.filter((x) => x !== g.id)
                      : [...selection, g.id],
                  )
                }
                manage={(kind) => open({ kind, ids: [g.id] })}
              />
            ))}
          </div>
        )}
        {filtered.length > limit && (
          <Button className="mt-4" onClick={() => show(limit + 60)}>
            Show more
          </Button>
        )}
        {modal && (
          <Modal
            title={
              modal.kind === 'delete'
                ? modal.ids.length === 1
                  ? 'Remove game?'
                  : 'Remove games?'
                : 'Collections'
            }
            close={() => open(undefined)}
          >
            {modal.kind === 'delete' ? (
              <>
                <p>
                  Remove {modal.ids.length} {modal.ids.length > 1 ? 'games' : 'game'} and the associated
                  reviews, notes and practice history from this device?
                </p>
                <div className="actions mt-5">
                  <Button onClick={() => open(undefined)}>Cancel</Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      void deleteGames(modal.ids).catch(fail)
                      open(undefined)
                      choose([])
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </>
            ) : (
              <>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void updateCollection(collection).catch(fail)
                  }}
                >
                  <input
                    placeholder="New collection name"
                    value={collection}
                    onChange={(e) => name(e.target.value)}
                  />
                  <Button variant="primary" disabled={!collection.trim()} type="submit" icon={Plus}>
                    Add
                  </Button>
                </form>
                {collections.map((c) => {
                  const added = modal.ids.every((id) =>
                    library.find((g) => g.id === id)?.collections.includes(c),
                  )
                  return (
                    <div className="setting-line" key={c}>
                      <span className="flex items-center gap-2">
                        <Boxes size={16} />
                        {c}
                      </span>
                      <Button
                        icon={added ? Check : Plus}
                        onClick={() => void updateCollection(c, added).catch(fail)}
                      >
                        {added ? 'Remove' : 'Add'}
                      </Button>
                    </div>
                  )
                })}
              </>
            )}
          </Modal>
        )}
      </div>
    </div>
  )
}
