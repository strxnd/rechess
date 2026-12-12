import './lib/studio'
import { Component, type ReactNode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { listen } from '@tauri-apps/api/event'
import * as Tooltip from '@radix-ui/react-tooltip'
import { MotionConfig, motion } from 'motion/react'
import {
  ArrowDownToLine,
  ChartNoAxesCombined,
  CheckCircle2,
  CircleAlert,
  Cpu,
  House,
  LibraryBig,
  ListChecks,
  LoaderCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Puzzle,
  ScanSearch,
  Settings2,
  Sparkles,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  useApp,
  boot,
  navigate,
  openModal,
  readIncoming,
  get,
  set,
  importFiles,
  fail,
  settingsPatch,
} from './lib/store'
import { flushWrites } from './lib/db'
import { type Page } from './lib/model'
import { Workspace } from './components/Workspace'
import { ImportDialog, QueueDialog, HelpDialog, ExportDialog, Editor } from './components/Dialogs'
import { Button, Tool } from './components/UI'
import { Library, Home } from './pages/Library'
import { Practice } from './pages/Practice'
import { Insights } from './pages/Insights'
import { Settings } from './pages/Settings'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/manrope'
import '@lichess-org/chessground/assets/chessground.base.css'
import './styles.css'

const macOS = navigator.userAgent.includes('Macintosh')

const sections: [Page, LucideIcon][] = [
  ['Home', House],
  ['Library', LibraryBig],
  ['Review', Sparkles],
  ['Analysis', ScanSearch],
  ['Practice', Puzzle],
  ['Insights', ChartNoAxesCombined],
  ['Settings', Settings2],
]
function Nav() {
  const { page, settings, queue, paused, progress, resources } = useApp()
  const entries = sections.map(([label, Icon]) => (
    <button
      type="button"
      key={label}
      aria-current={page === label ? 'page' : undefined}
      title={label}
      aria-label={label}
      onClick={() => navigate(label)}
    >
      {page === label && (
        <motion.i layoutId="active" transition={{ duration: settings.motion ? 0.18 : 0 }} />
      )}
      <Icon />
      <span>{label}</span>
    </button>
  ))
  return (
    <aside className="sidebar">
      <div className="brand" data-tauri-drag-region={macOS}>
        <button className="brand-logo" title="ReChess home" onClick={() => navigate('Home')}>
          <img alt="" src="/icon.svg" />
          <b>ReChess</b>
        </button>
        <Tool
          className="collapse-button"
          icon={settings.compact ? PanelLeftOpen : PanelLeftClose}
          label={settings.compact ? 'Expand navigation' : 'Collapse navigation'}
          onClick={() => settingsPatch({ compact: !settings.compact })}
        />
      </div>
      <Button
        variant="primary"
        className="new-game"
        aria-label="Import game"
        title="Import game (Ctrl+O)"
        icon={Plus}
        onClick={() => openModal('import')}
      >
        <span>Import game</span>
      </Button>
      <nav aria-label="Main navigation">{entries.slice(0, -1)}</nav>
      <div className="side-spacer" />
      {!!queue.length && (
        <button className="side-queue" onClick={() => openModal('queue')} title="Review queue">
          <ListChecks />
          <span>
            {paused ? 'Queue paused' : 'Reviewing'} · {queue.length}
          </span>
          <progress max={progress?.total ?? 1} value={progress?.done ?? 0} />
        </button>
      )}
      <nav>{entries.at(-1)}</nav>
      <button
        className="local-status"
        onClick={() => navigate('Settings')}
        title="Engine and storage settings"
      >
        {settings.offline ? <WifiOff /> : <Cpu />}
        <span>
          <b>{resources.engine ? 'Custom engine' : 'Stockfish 19'}</b>
          <small>
            <i />
            {settings.offline ? 'Strict offline' : 'On device'}
          </small>
        </span>
      </button>
    </aside>
  )
}
function Shell() {
  const { ready, settings, page, active, modal, toast, failure, expanded, session } = useApp()
  const [drag, setDrag] = useState(false)
  useEffect(() => {
    const pixelRatio = () =>
      document.documentElement.style.setProperty('--board-step', 8 / window.devicePixelRatio + 'px')
    pixelRatio()
    window.addEventListener('resize', pixelRatio)
    void boot()
    const drag = getCurrentWebview().onDragDropEvent((e) => {
      const kind = e.payload.type
      setDrag(kind === 'enter' || kind === 'over')
      if (kind === 'drop') void importFiles(e.payload.paths).catch(fail)
    })
    const files = listen('open-games', () => void readIncoming().catch(fail))
    const shortcuts = (e: KeyboardEvent) => {
      if (
        !get().settings.shortcuts ||
        !get().ready ||
        document.querySelector('[role="dialog"],[role="menu"]')
      )
        return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'q') {
        e.preventDefault()
        void flushWrites()
          .then(() => getCurrentWindow().close())
          .catch(fail)
      } else if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        openModal('import')
      } else if (mod && /^[1-7]$/.test(e.key)) {
        e.preventDefault()
        navigate(sections[Number(e.key) - 1][0])
      } else if (e.key === 'F11') {
        e.preventDefault()
        const w = getCurrentWindow()
        void w
          .isFullscreen()
          .then((v) => w.setFullscreen(!v))
          .catch(fail)
      } else if (e.key === '?' && !(e.target as HTMLElement).matches('input,select,textarea'))
        openModal('help')
    }
    document.addEventListener('keydown', shortcuts)
    return () => {
      window.removeEventListener('resize', pixelRatio)
      void drag.then((fn) => fn())
      void files.then((fn) => fn())
      document.removeEventListener('keydown', shortcuts)
    }
  }, [])
  useEffect(() => {
    const body = document.body
    const theme = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () =>
      (body.dataset.theme =
        settings.theme === 'System' ? (theme.matches ? 'Light' : 'Midnight') : settings.theme)
    apply()
    theme.addEventListener('change', apply)
    body.dataset.board = settings.board
    body.dataset.pieces = settings.pieces
    body.dataset.motion = String(settings.motion)
    document.documentElement.style.fontSize = settings.scale + '%'
    return () => theme.removeEventListener('change', apply)
  }, [settings.theme, settings.board, settings.motion, settings.pieces, settings.scale])
  if (!ready)
    return (
      <div className="loading">
        <img src="/icon.svg" width="62" alt="" />
        <h1>ReChess</h1>
        {failure ? (
          <>
            <p>Unable to open the local library.</p>
            <code>{failure}</code>
            <Button onClick={() => location.reload()}>Retry</Button>
          </>
        ) : (
          <LoaderCircle className="spin" />
        )}
      </div>
    )
  return (
    <MotionConfig reducedMotion={settings.motion ? 'user' : 'always'}>
      <Tooltip.Provider delayDuration={450}>
        <div
          data-macos={macOS || undefined}
          className={`app ${settings.compact ? 'compact' : ''} ${expanded ? 'expanded' : ''}`}
        >
          {macOS && <div className="window-drag" data-tauri-drag-region />}
          {!expanded && <Nav />}
          <main>
            {page === 'Home' ? (
              <Home />
            ) : page === 'Library' ? (
              <Library />
            ) : page === 'Practice' ? (
              <Practice />
            ) : page === 'Insights' ? (
              <Insights />
            ) : page === 'Settings' ? (
              <Settings />
            ) : active ? (
              <Workspace record={active} key={session} />
            ) : (
              <Home />
            )}
          </main>
        </div>
        {modal === 'import' ? (
          <ImportDialog />
        ) : modal === 'queue' ? (
          <QueueDialog />
        ) : modal === 'export' && active ? (
          <ExportDialog record={active} />
        ) : modal === 'help' ? (
          <HelpDialog />
        ) : modal === 'position' ? (
          <Editor />
        ) : null}
        {drag && (
          <div className="drag-target">
            <ArrowDownToLine />
            <b>Drop chess files to import</b>
          </div>
        )}
        {toast && (
          <div
            role={toast.error ? 'alert' : 'status'}
            className={'toast ' + (toast.error ? 'error' : '')}
          >
            {toast.error ? <CircleAlert /> : <CheckCircle2 />}
            <span>{toast.text}</span>
            <button aria-label="Dismiss" onClick={() => set({ toast: undefined })}>
              <X size={16} />
            </button>
          </div>
        )}
      </Tooltip.Provider>
    </MotionConfig>
  )
}
class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? (
      <div className="loading">
        <CircleAlert />
        <h2>ReChess couldn’t display this position.</h2>
        <code>{this.state.error.message}</code>
        <button
          className="btn"
          onClick={() => {
            settingsPatch({ start: 'Library' })
            setTimeout(() => location.reload(), 300)
          }}
        >
          Reopen library
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <Shell />
  </Boundary>,
)
