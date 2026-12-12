import { type ButtonHTMLAttributes, type ReactNode, type CSSProperties, useId, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as Tooltip from '@radix-ui/react-tooltip'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { BookOpen, Check, ChevronDown, LoaderCircle, Star, X, type LucideIcon } from 'lucide-react'
import type { Color } from 'chessops/types'
import { symbols, type Settings, type Grade, type Player, type Summary } from '../lib/model'
import { useApp } from '../lib/store'
import { expected, signed } from '../lib/scoring'
import type { Evaluation, Game, Review } from '../lib/model'
import { moveLabel } from '../lib/chess'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon
  variant?: 'primary' | 'soft' | 'secondary' | 'quiet' | 'danger'
  busy?: boolean
}
export function Button({
  variant = 'secondary',
  busy,
  icon: Icon,
  children,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`btn ${variant} ${className}`}
      disabled={busy || disabled}
      {...props}
    >
      {busy ? <LoaderCircle className="spin" /> : Icon ? <Icon /> : null}
      {children}
    </button>
  )
}
export function Tool({
  label,
  icon: Icon,
  children,
  className = '',
  ...props
}: ButtonProps & { label: string }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button aria-label={label} type="button" className={'tool ' + className} {...props}>
          {Icon ? <Icon /> : children}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="tooltip" sideOffset={6} collisionPadding={8}>
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
export function Options({
  label,
  icon: Icon,
  items,
  button,
}: {
  label: string
  icon?: LucideIcon
  button?: string
  items: { name: string; icon?: LucideIcon; fn: () => void; danger?: boolean; disabled?: boolean }[]
}) {
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button
          type="button"
          className={button ? 'btn secondary' : 'tool'}
          aria-label={label}
          title={label}
        >
          {Icon && <Icon />}
          {button && (
            <>
              {button}
              <ChevronDown size={14} />
            </>
          )}
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="popup" sideOffset={5} collisionPadding={10} align="end">
          {items.map(({ name, icon: Item, fn, danger, disabled }) => (
            <Menu.Item
              className={danger ? 'danger-text' : ''}
              key={name}
              disabled={disabled}
              onSelect={fn}
            >
              {Item && <Item />}
              {name}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
export function Modal({
  title,
  description,
  close,
  children,
  wide = false,
}: {
  title: string
  description?: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content className={'dialog ' + (wide ? 'wide' : '')} aria-describedby={undefined}>
          <div className="between mb-3">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="tool" aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          {description && <p className="muted mb-5">{description}</p>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (on: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      disabled={disabled}
      aria-checked={checked}
      className="toggle"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}
export function Segment<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly T[]
  value: T
  onChange: (t: T) => void
  label: string
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {items.map((t) => (
        <button type="button" key={t} aria-pressed={t === value} onClick={() => onChange(t)}>
          {t}
        </button>
      ))}
    </div>
  )
}
export function GradeIcon({ grade }: { grade: Grade }) {
  return (
    <span aria-label={grade} title={grade} className={'grade ' + grade}>
      {grade === 'Best' ? (
        <Star fill="currentColor" />
      ) : grade === 'Book' ? (
        <BookOpen />
      ) : grade === 'Good' || grade === 'Excellent' ? (
        <Check />
      ) : (
        symbols[grade]
      )}
    </span>
  )
}
export function Avatar({ side, player }: { side: Color; player: Player }) {
  const initials = player.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
  return (
    <span className={'avatar ' + side} aria-hidden>
      {initials}
    </span>
  )
}
export function CoachAvatar({ variant }: { variant?: Settings['coach'] } = {}) {
  const selected = useApp((s) => s.settings.coach)
  const coach = variant ?? selected
  return (
    <svg viewBox="0 0 72 72" className={'owl ' + coach} aria-hidden="true">
      <path
        d="M1 12Q17 9 25 15Q36 10 47 15Q58 9 71 12L65 31Q69 40 64 52C56 71 16 71 8 52Q3 40 7 31Z"
        fill="var(--feather)"
      />
      <path d="M10 47Q36 33 62 47Q59 67 36 67Q14 67 10 47" fill="#f6efe1" />
      <path d="M7 16Q30 25 36 35Q49 21 65 16L60 39Q52 54 36 57Q19 54 12 39Z" fill="var(--wing)" />
      {[22, 50].map((x) => (
        <g key={x}>
          <circle cx={x} cy="37" r="14.5" fill="#2a2118" />
          <circle cx={x} cy="37" r="12" fill="#fffaf2" />
          <ellipse cx={x + 1} cy="37" rx="6" ry="7.7" fill="#241c15" />
          <circle cx={x + 3} cy="34" r="2.1" fill="white" />
        </g>
      ))}
      <path d="M30.5 47Q36 42 41.5 47L36 55Z" fill="#f5ae4b" stroke="#a5683c" strokeWidth="1.2" />
      <path d="M5 42Q1 51 13 59L16 48M67 42Q72 51 60 59L56 48" fill="var(--wing)" />
      <path
        d="m27 58 3 2 3-2m6 0 3 2 3-2"
        fill="none"
        stroke="#ccb9ac"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  )
}
export function MiniBoard({ fen, flip = false }: { fen: string; flip?: boolean }) {
  const role: Record<string, string> = {
    r: 'rook',
    n: 'knight',
    b: 'bishop',
    q: 'queen',
    k: 'king',
    p: 'pawn',
  }
  let i = 0
  return (
    <div aria-hidden="true" className="mini-board cg-wrap">
      <div className="mini-surface">
        {[...fen.split(' ')[0].replaceAll('/', '')].map((c) => {
          if (/\d/.test(c)) {
            i += +c
            return null
          }
          const p = flip ? 63 - i : i
          i++
          return (
            <cg-piece
              key={p}
              className={(c.toLowerCase() === c ? 'black ' : 'white ') + role[c.toLowerCase()]}
              style={{ left: (p % 8) * 12.5 + '%', top: Math.floor(p / 8) * 12.5 + '%' }}
            />
          )
        })}
      </div>
    </div>
  )
}
export function Source({ source }: { source: Summary['source'] }) {
  return (
    <span className="source">
      <i className={source.replace('.', '')} />
      {source}
    </span>
  )
}
export function Empty({
  title,
  text,
  children,
  icon: Icon,
}: {
  title: string
  text: string
  children?: ReactNode
  icon: LucideIcon
}) {
  return (
    <div className="empty">
      <Icon />
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  )
}
export function Metrics({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="metrics">
      {items.map(([label, value]) => (
        <div key={label}>
          <div className="sub">{label}</div>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  )
}
export function Graph({
  review,
  game,
  ply,
  onPly,
  preview,
}: {
  review?: Review
  game?: Game
  ply?: number
  onPly?: (p: number) => void
  preview?: number[]
}) {
  const [hover, setHover] = useState<number>()
  const id = useId().replaceAll(':', '')
  const data = preview ?? review?.positions.map((v) => expected(v.lines[0])) ?? []
  if (data.length < 2) return <div className="graph pending" />
  const x = (i: number) => (1000 * i) / (data.length - 1)
  const y = (i: number) => 5 + 90 * (1 - data[i])
  const path = data.map((_, i) => (i ? 'L' : 'M') + x(i) + ',' + y(i)).join(' ')
  const i = hover ?? ply
  const cursor = i !== undefined ? Math.min(i, data.length - 1) : undefined
  return (
    <div
      className={'graph ' + (onPly ? 'interactive' : '')}
      role={onPly ? 'slider' : 'img'}
      aria-label="Evaluation over the game"
      aria-valuenow={ply}
      aria-valuemin={0}
      aria-valuemax={data.length - 1}
      tabIndex={onPly ? 0 : undefined}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.stopPropagation()
          e.preventDefault()
          onPly?.(Math.max(0, Math.min(data.length - 1, (ply ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))))
        }
      }}
      onPointerMove={(e) => {
        if (onPly) {
          const b = e.currentTarget.getBoundingClientRect()
          const n = Math.max(
            0,
            Math.min(data.length - 1, Math.round(((e.clientX - b.left) / b.width) * (data.length - 1))),
          )
          setHover(n)
          if (e.buttons === 1) onPly(n)
        }
      }}
      onPointerLeave={() => setHover(undefined)}
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        onPly?.(Math.round(((e.clientX - rect.x) / rect.width) * (data.length - 1)))
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 1000 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity=".52" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity=".06" />
          </linearGradient>
        </defs>
        <path d={path + ' L1000,100 H0 Z'} fill={`url(#${id})`} />
        <path
          d="M0 50H1000"
          stroke="var(--graph-guide)"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={path}
          stroke="var(--accent)"
          fill="none"
          strokeLinejoin="round"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {cursor !== undefined && (
        <>
          <div className="graph-cursor" style={{ left: x(cursor) / 10 + '%' }} />
          <i style={{ left: x(cursor) / 10 + '%', top: y(cursor) + '%' }} />
        </>
      )}
      {hover !== undefined && review && game && review.positions[hover] && (
        <span
          className="graph-tooltip"
          style={{ left: `clamp(60px, ${x(hover) / 10}%, calc(100% - 60px))` }}
        >
          {hover ? moveLabel(game.moves[hover - 1]) : 'Start'} ·{' '}
          {signed(review.positions[hover].lines[0])}
        </span>
      )}
    </div>
  )
}
export function EvalBar({ ev, flip }: { ev?: Evaluation; flip: boolean }) {
  const line = ev?.lines[0]
  const white = line ? expected(line) : 0.5
  const fraction = flip ? 1 - white : white
  return (
    <div
      className={'evaluation ' + (flip ? 'reversed' : '')}
      aria-label={line ? 'Evaluation ' + signed(line) : 'Evaluation unavailable'}
    >
      <div style={{ height: 100 * fraction + '%' }} />
      {line && (
        <span className={fraction >= 0.5 ? 'bottom' : 'top'}>
          {line.mate === 0
            ? '#'
            : line.mate !== undefined
              ? 'M' + Math.abs(line.mate)
              : (Math.abs(line.cp) / 100).toFixed(1)}
        </span>
      )}
    </div>
  )
}
export function Accent({ n }: { n: number }) {
  return (
    <span className="accuracy" style={{ '--score': Math.min(100, n) + '%' } as CSSProperties}>
      {n.toFixed(1)}
    </span>
  )
}
