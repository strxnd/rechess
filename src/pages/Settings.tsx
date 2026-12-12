import { useEffect, useState, type ReactNode } from 'react'
import { open } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { appConfigDir, appDataDir, resourceDir, join } from '@tauri-apps/api/path'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { INITIAL_FEN } from 'chessops/fen'
import {
  Check,
  ChevronRight,
  Cpu,
  DatabaseBackup,
  Download,
  FolderOpen,
  Glasses,
  HardDrive,
  Info,
  Keyboard,
  Palette,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserRound,
  Volume2,
  X,
} from 'lucide-react'
import { Button, CoachAvatar, MiniBoard, Modal, Tool, Toggle } from '../components/UI'
import { defaults, modes, type Resources, type Settings as Prefs, type Service } from '../lib/model'
import * as db from '../lib/db'
import { readLocal, saveAs } from '../lib/imports'
import {
  pauseQueue,
  fail,
  get,
  notify,
  openModal,
  refresh,
  set,
  settingsPatch,
  useApp,
} from '../lib/store'
import { narrate, sound } from '../lib/media'
import { ReviewSettings } from '../components/Review'

const tabs = [
  ['Appearance', Palette],
  ['Review', SlidersHorizontal],
  ['Engine', Cpu],
  ['Coach', Glasses],
  ['Players', UserRound],
  ['Storage', HardDrive],
  ['About', Info],
] as const
function Row({ name, info, children }: { name: string; info?: string; children: ReactNode }) {
  return (
    <div className="setting-line">
      <div>
        <b>{name}</b>
        {info && <p className="sub">{info}</p>}
      </div>
      {children}
    </div>
  )
}
type KeysOfType<T> = { [K in keyof Prefs]: Prefs[K] extends T ? K : never }[keyof Prefs]
function Switch({ field, name, info }: { field: KeysOfType<boolean>; name: string; info?: string }) {
  const val = useApp((s) => s.settings[field])
  return (
    <Row name={name} info={info}>
      <Toggle label={name} checked={val} onChange={(v) => settingsPatch({ [field]: v })} />
    </Row>
  )
}
function Select<K extends KeysOfType<string>>({
  field,
  name,
  values,
  info,
}: {
  field: K
  name: string
  values: readonly Prefs[K][]
  info?: string
}) {
  const val = useApp((s) => s.settings[field])
  return (
    <Row name={name} info={info}>
      <select aria-label={name} value={val} onChange={(e) => settingsPatch({ [field]: e.target.value })}>
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </Row>
  )
}
function Range({
  field,
  name,
  min,
  max,
  step = 1,
  unit = '',
  info,
}: {
  field: KeysOfType<number>
  name: string
  min: number
  max: number
  step?: number
  unit?: string
  info?: string
}) {
  const val = useApp((s) => s.settings[field])
  return (
    <Row name={name} info={info}>
      <div className="range">
        <input
          type="range"
          aria-label={name}
          min={min}
          max={max}
          step={step}
          value={val}
          onChange={(e) => settingsPatch({ [field]: +e.target.value })}
        />
        <span>
          {val}
          {unit}
        </span>
      </div>
    </Row>
  )
}
function Appearance() {
  const s = useApp((x) => x.settings)
  return (
    <>
      <Select field="theme" name="Theme" values={['Midnight', 'Light', 'System', 'Contrast']} />
      <Range field="scale" name="Text size" min={85} max={130} step={5} unit="%" />
      <Switch field="compact" name="Compact navigation" />
      <Switch field="motion" name="Animations" info="Turn off to reduce motion throughout the app." />
      <h3>Board style</h3>
      <div className="theme-choices">
        {(['Slate', 'Walnut', 'Grove', 'Dusk', 'Ocean'] as const).map((board) => (
          <button
            data-board={board}
            aria-pressed={board === s.board}
            key={board}
            onClick={() => settingsPatch({ board })}
          >
            <MiniBoard fen={INITIAL_FEN} />
            {board}
          </button>
        ))}
      </div>
      <Select field="pieces" name="Piece set" values={['Classic', 'Studio']} />
      <Switch field="coords" name="Board coordinates" />
      <Switch field="lastMove" name="Last move highlight" />
      <Switch field="legal" name="Legal move dots" />
      <Switch field="sound" name="Move sounds" />
      <Range field="volume" name="Volume" min={0} max={100} unit="%" />
      <Button icon={Volume2} onClick={() => sound('success')}>
        Test sound
      </Button>
    </>
  )
}
function Engine() {
  const { settings: s, resources } = useApp()
  async function choose(engine: boolean, reset = false) {
    const resume = get().queue.length && !get().paused
    if (resume) pauseQueue(true)
    try {
      const value = await invoke<Resources>('choose_resource', { engine, reset })
      set({ resources: value })
    } finally {
      if (resume) pauseQueue(false)
    }
  }
  const max = s.limit === 'depth' ? 99 : s.limit === 'nodes' ? 1000000000 : 3600000
  return (
    <>
      <Select
        field="mode"
        name="Default review"
        values={modes}
        info="Each preset verifies critical moves with a deeper search."
      />
      {s.mode === 'Custom' && (
        <>
          <Row name="Search limit">
            <select
              value={s.limit}
              onChange={(e) => {
                const limit = e.target.value as Prefs['limit']
                settingsPatch({ limit, value: { depth: 16, movetime: 1000, nodes: 100000 }[limit] })
              }}
            >
              <option value="depth">Depth</option>
              <option value="nodes">Nodes</option>
              <option value="movetime">Milliseconds</option>
            </select>
          </Row>
          <Row name="Budget per position">
            <input
              key={s.limit}
              aria-label="Custom budget"
              type="number"
              min={1}
              max={max}
              defaultValue={s.value}
              onBlur={(e) => {
                const value = Math.max(1, Math.min(max, Math.round(+e.target.value)))
                e.target.value = String(value)
                settingsPatch({ value })
              }}
            />
          </Row>
        </>
      )}
      <Range
        field="threads"
        name="CPU threads"
        min={1}
        max={Math.min(128, navigator.hardwareConcurrency || 8)}
        info="Per engine. Analysis and the review queue run independently."
      />
      <Range field="hash" name="Hash memory" min={16} max={2048} step={16} unit=" MB" />
      <Range field="lines" name="Analysis lines" min={1} max={8} />
      <Range field="depth" name="Live analysis depth" min={1} max={50} />
      <Range
        field="skill"
        name="Playing strength"
        min={0}
        max={20}
        info="Stockfish skill when playing from a position."
      />
      <h3>Local resources</h3>
      {[true, false].map((engine) => {
        const file = engine ? resources.engine : resources.tablebases
        return (
          <Row
            name={engine ? 'UCI engine' : 'Syzygy tablebases'}
            key={String(engine)}
            info={
              file ||
              (engine ? 'Stockfish 19 · bundled' : 'Choose a folder with local .rtbw and .rtbz files.')
            }
          >
            <div className="flex gap-2">
              {file && (
                <Tool
                  icon={RotateCcw}
                  label="Reset"
                  onClick={() => void choose(engine, true).catch(fail)}
                />
              )}
              <Button icon={FolderOpen} onClick={() => void choose(engine).catch(fail)}>
                Choose
              </Button>
            </div>
          </Row>
        )
      })}
      <p className="sub mt-3">
        Only select a trusted executable. A custom engine runs as a separate program with your user
        permissions. Its network behavior is outside ReChess’s control.
      </p>
    </>
  )
}
function Players() {
  const { profiles } = useApp((s) => s.settings)
  const [source, site] = useState<Service>('Chess.com')
  const [player, name] = useState('')
  return (
    <>
      <p className="muted">
        Save public usernames for imports. The first profile is the default on Home. Your saved names
        help match your color in future reviews.
      </p>
      <form
        className="player-form"
        onSubmit={(e) => {
          e.preventDefault()
          const n = player.trim()
          if (!/^[\w-]{1,60}$/.test(n)) return notify('Enter a valid public username.', true)
          settingsPatch({
            profiles: [
              { source, name: n },
              ...profiles.filter((p) => p.source !== source || p.name.toLowerCase() !== n.toLowerCase()),
            ],
          })
          name('')
        }}
      >
        <select aria-label="Site" value={source} onChange={(e) => site(e.target.value as Service)}>
          <option>Chess.com</option>
          <option>Lichess</option>
        </select>
        <input value={player} placeholder="Username" onChange={(e) => name(e.target.value)} />
        <Button variant="primary" icon={Plus} type="submit">
          Add
        </Button>
      </form>
      {profiles.map((p, i) => (
        <Row name={p.name} info={p.source + (i === 0 ? ' · Default' : '')} key={p.name + p.source}>
          <div className="flex items-center gap-2">
            {i > 0 && (
              <Button
                onClick={() => settingsPatch({ profiles: [p, ...profiles.filter((x) => x !== p)] })}
              >
                Make default
              </Button>
            )}
            <Tool
              icon={X}
              label="Remove player"
              onClick={() => settingsPatch({ profiles: profiles.filter((x) => x !== p) })}
            />
          </div>
        </Row>
      ))}
    </>
  )
}
function Storage() {
  const { settings: s, queue } = useApp()
  const [info, load] = useState<Awaited<ReturnType<typeof db.diskInfo>>>()
  const [dialog, ask] = useState<'clear' | 'wipe' | 'restore'>()
  const [text, input] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void db.diskInfo().then(load).catch(fail)
  }, [])
  async function exportBackup() {
    const data = await db.backup(s)
    if (await saveAs('ReChess-' + new Date().toISOString().slice(0, 10) + '.json', data))
      notify('Backup saved')
  }
  async function action() {
    if (queue.length) return notify('Finish or clear the review queue first.', true)
    setBusy(true)
    try {
      if (dialog === 'clear') await db.clearCache()
      if (dialog === 'wipe') {
        await db.wipe()
        for (const engine of [false, true]) await invoke('choose_resource', { engine, reset: true })
        set({ active: undefined, page: 'Home', resources: { engine: null, tablebases: null } })
        settingsPatch({ ...defaults, offline: true })
      }
      if (dialog === 'restore') {
        const file = await open({
          multiple: false,
          filters: [{ name: 'ReChess backup', extensions: ['json'] }],
        })
        if (!file) return
        const data = await readLocal(file, true)
        await db.autoBackup(s)
        const restored = await db.restore(data)
        settingsPatch({ ...restored, offline: s.offline, backupDay: Math.floor(Date.now() / 86400000) })
        const id = get().active?.game.id
        if (id) set({ active: await db.readOne(id), session: get().session + 1 })
      }
      await refresh()
      load(await db.diskInfo())
      ask(undefined)
      notify('Storage updated')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Switch
        field="offline"
        name="Strict offline mode"
        info="Block all ReChess network requests, including public game imports."
      />
      <Row
        name="Local database"
        info={
          info
            ? `${(info.size / 1048576).toFixed(1)} MB · ${info.positions.toLocaleString()} ${info.positions === 1 ? 'position' : 'positions'} · ${info.archives} ${info.archives === 1 ? 'archive' : 'archives'}`
            : 'Checking storage…'
        }
      >
        <Button icon={FolderOpen} onClick={() => void appConfigDir().then(revealItemInDir).catch(fail)}>
          Show folder
        </Button>
      </Row>
      <Range
        field="cacheSize"
        name="Evaluation cache"
        min={0}
        max={100000}
        step={5000}
        info="Maximum saved positions. Zero disables reuse."
      />
      <Row
        name="Cached evaluations and downloads"
        info="Clearing the cache preserves completed reviews."
      >
        <Button onClick={() => ask('clear')}>Clear</Button>
      </Row>
      <h3>Backup and restore</h3>
      <Switch
        field="autoBackup"
        name="Daily local backup"
        info="On startup, keep the seven most recent daily snapshots in the backups folder."
      />
      <Row name="Local backups" info="Open the data folder to find automatic snapshots.">
        <Button icon={FolderOpen} onClick={() => void appDataDir().then(revealItemInDir).catch(fail)}>
          Show folder
        </Button>
      </Row>
      <Row name="Export backup" info="Games, variations, notes, settings, reviews and training history.">
        <Button icon={Download} onClick={() => void exportBackup().catch(fail)}>
          Save
        </Button>
      </Row>
      <Row name="Restore backup" info="Merge a ReChess JSON backup into the current library.">
        <Button icon={Upload} onClick={() => ask('restore')}>
          Restore
        </Button>
      </Row>
      <Row
        name="Reset library"
        info="Remove all games, practice history and preferences. Local backup files are preserved."
      >
        <Button
          variant="danger"
          icon={Trash2}
          onClick={() => {
            input('')
            ask('wipe')
          }}
        >
          Reset
        </Button>
      </Row>
      {dialog && (
        <Modal
          title={
            dialog === 'wipe'
              ? 'Reset ReChess?'
              : dialog === 'clear'
                ? 'Clear cache?'
                : 'Restore your library?'
          }
          close={() => {
            if (!busy) ask(undefined)
          }}
        >
          <p className="muted">
            {dialog === 'wipe'
              ? 'Type RESET to delete all active library data. Backup files will remain on disk.'
              : dialog === 'clear'
                ? 'ReChess will need to analyze positions again when you request a new review.'
                : 'Matching games and preferences will be replaced. Other games and your current network settings will stay. A local snapshot will be saved before restoring.'}
          </p>
          {dialog === 'wipe' && (
            <input
              className="mt-4"
              value={text}
              placeholder="RESET"
              onChange={(e) => input(e.target.value)}
            />
          )}
          <div className="actions mt-5">
            <Button onClick={() => ask(undefined)} disabled={busy}>
              Cancel
            </Button>
            <Button
              busy={busy}
              variant={dialog === 'wipe' ? 'danger' : 'primary'}
              disabled={dialog === 'wipe' && text !== 'RESET'}
              onClick={() => void action()}
            >
              {dialog === 'restore' ? 'Choose backup' : 'Confirm'}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
export function Settings() {
  const [tab, go] = useState<(typeof tabs)[number][0]>('Appearance')
  const [options, show] = useState(false)
  return (
    <div className="page scroll">
      <div className="page-content">
        <div className="page-header">
          <div>
            <h1>Settings</h1>
            <p>Preferences are saved on this device.</p>
          </div>
          <Button icon={Keyboard} onClick={() => openModal('help')}>
            Shortcuts
          </Button>
        </div>
        <div className="settings-grid">
          <nav>
            {tabs.map(([name, Icon]) => (
              <button
                key={name}
                aria-current={tab === name ? 'page' : undefined}
                onClick={() => go(name)}
              >
                <Icon />
                {name}
                {tab === name && <ChevronRight />}
              </button>
            ))}
          </nav>
          <section className="card settings-card">
            <h2>{tab}</h2>
            {tab === 'Appearance' ? (
              <Appearance />
            ) : tab === 'Engine' ? (
              <Engine />
            ) : tab === 'Players' ? (
              <Players />
            ) : tab === 'Storage' ? (
              <Storage />
            ) : tab === 'Review' ? (
              <>
                <Select field="start" name="On startup" values={['Resume', 'Home', 'Library']} />
                <Switch field="shortcuts" name="Keyboard shortcuts" />
                <Range field="speed" name="Autoplay delay" min={200} max={3000} step={100} unit=" ms" />
                <Row
                  name="Review preferences"
                  info="Set which moves to pause on, arrows, badges and timing."
                >
                  <Button icon={SlidersHorizontal} onClick={() => show(true)}>
                    Configure
                  </Button>
                </Row>
                <Row name="Review panel" info="Drag the divider in a game to resize the panel.">
                  <Button onClick={() => settingsPatch({ panel: 0 })}>Reset width</Button>
                </Row>
                {options && <ReviewSettings close={() => show(false)} />}
              </>
            ) : tab === 'Coach' ? (
              <>
                <div className="flex gap-4 items-center my-5">
                  <CoachAvatar />
                  <p className="muted">
                    The coach uses local engine lines and chess rules. All explanations work offline.
                  </p>
                </div>
                <Select field="coach" name="Personality" values={['Guide', 'Analyst', 'Encourager']} />
                <Select
                  field="level"
                  name="Explanation level"
                  values={['Beginner', 'Intermediate', 'Advanced']}
                />
                <Switch field="avatar" name="Show coach avatar" />
                <Switch
                  field="recommendations"
                  name="Suggest local lessons"
                  info="Show related exercises in your opening and game report."
                />
                <Switch
                  field="skills"
                  name="Track skills"
                  info="Earn points when visiting a strong move. Existing progress is preserved."
                />
                <Switch
                  field="voice"
                  name="Read moves aloud"
                  info="Prefers your local English voice. Includes a built-in offline voice."
                />
                <Button
                  icon={Volume2}
                  onClick={() => narrate('Welcome to ReChess. Let’s look at your next move.')}
                >
                  Test voice
                </Button>
              </>
            ) : (
              <div className="about">
                <img src="/icon.svg" width={68} alt="" />
                <h2>ReChess 0.1.0</h2>
                <p>Unlimited offline chess review. No account, ads or telemetry.</p>
                <p>
                  <Check /> GPL-3.0-or-later · Stockfish 19 · Chessground · chessops · Lichess opening
                  data (CC0).
                </p>
                <Button
                  icon={FolderOpen}
                  onClick={() =>
                    void resourceDir()
                      .then((path) => join(path, 'resources', 'THIRD_PARTY.txt'))
                      .then(revealItemInDir)
                      .catch(fail)
                  }
                >
                  Show license notices
                </Button>
                <h3>How grading works</h3>
                <p>
                  ReChess blends Stockfish’s expected result with a smoother human win curve. A loss of
                  2, 5, 10 or 20 percentage points marks each successive grade boundary. Critical moves,
                  opening theory, missed chances and sacrifices get extra checks.
                </p>
                <p>
                  Accuracy blends a mean and a softened harmonic mean of move scores. The single-game
                  performance estimate is experimental. It does not change a player’s rating.
                </p>
                <p>
                  <DatabaseBackup /> Reviews and games are stored locally in SQLite. Updates are
                  installed manually.
                </p>
                <p className="sub">
                  An independent project. ReChess is not affiliated with Chess.com or Lichess. Their
                  marks belong to their respective owners.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
