import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { Key } from '@lichess-org/chessground/types'
import { chessgroundDests } from 'chessops/compat'
import type { Color, SquareName } from 'chessops/types'
import { makeSquare, parseSquare, opposite } from 'chessops/util'
import { position, normalize, material, clockText } from '../lib/chess'
import {
  type HalfMove,
  type Arrow,
  type Grade,
  type Game,
  type Evaluation,
  sideName,
} from '../lib/model'
import { fail, useApp } from '../lib/store'
import { Avatar, GradeIcon, EvalBar, Modal } from './UI'
import { Clock3 } from 'lucide-react'

const blank: Arrow[] = []
export function arrow(uci?: string, brush = 'green'): Arrow[] {
  if (!uci) return []
  const a = parseSquare(uci.slice(0, 2)),
    b = parseSquare(uci.slice(2, 4))
  return a !== undefined && b !== undefined ? [{ orig: makeSquare(a), dest: makeSquare(b), brush }] : []
}
export function squareStyle(square: string, flip: boolean) {
  const s = parseSquare(square) ?? 0
  return {
    left: (flip ? 7 - (s % 8) : s % 8) * 12.5 + '%',
    top: (flip ? Math.floor(s / 8) : 7 - Math.floor(s / 8)) * 12.5 + '%',
  }
}
type Props = {
  fen: string
  flip: boolean
  last?: string
  grade?: Grade
  onMove?: (uci: string) => void
  arrows?: Arrow[]
  drawn?: Arrow[]
  onDraw?: (arrows: Arrow[]) => void
  hidden?: boolean
}
export function Board({
  fen,
  flip,
  last,
  grade,
  onMove,
  arrows = blank,
  drawn = blank,
  onDraw,
  hidden,
}: Props) {
  const settings = useApp((s) => s.settings)
  const pos = useMemo(() => position(fen), [fen])
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const [promotion, setPromotion] = useState<string>()
  const [typed, setTyped] = useState('')
  const [reset, redraw] = useState(0)
  const handlers = useRef({ onMove, onDraw })
  useLayoutEffect(() => {
    handlers.current = { onMove, onDraw }
  })
  useLayoutEffect(() => {
    const chess = Chessground(el.current!, {
      fen,
      coordinates: false,
      disableContextMenu: true,
      animation: { enabled: false },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      movable: { free: false },
      drawable: { enabled: true },
    })
    api.current = chess
    return () => {
      chess.setAutoShapes([])
      chess.setShapes([])
      chess.destroy()
      api.current = null
    }
    // The board lives for the component lifetime. Position changes use Api.set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const canMove = !!onMove
  useLayoutEffect(() => {
    const chess = api.current!
    const lastSquares = arrow(last)[0]
    const destination = chessgroundDests(pos)
    function after(from: Key, to: Key) {
      if (from === 'a0' || to === 'a0') return
      const start = parseSquare(from)
      if (pos.board.getRole(start) === 'pawn' && /[18]$/.test(to)) {
        setPromotion(from + to)
        return
      }
      try {
        handlers.current.onMove?.(normalize(pos, from + to))
      } catch (e) {
        fail(e)
      }
      redraw((prev) => prev + 1)
    }
    chess.set({
      fen,
      orientation: flip ? 'black' : 'white',
      turnColor: pos.turn,
      lastMove:
        settings.lastMove && lastSquares?.dest ? [lastSquares.orig, lastSquares.dest] : undefined,
      check: pos.isCheck() ? pos.turn : false,
      movable: {
        free: false,
        color: canMove ? pos.turn : undefined,
        dests: canMove ? destination : new Map(),
        showDests: settings.legal,
        rookCastle: false,
        events: { after },
      },
      draggable: { enabled: canMove },
      selectable: { enabled: canMove },
      animation: { enabled: settings.motion, duration: 185 },
      drawable: {
        onChange(shapes) {
          handlers.current.onDraw?.(
            shapes.flatMap((s) =>
              s.orig === 'a0' || s.dest === 'a0' ? [] : [{ orig: s.orig, dest: s.dest, brush: s.brush }],
            ),
          )
        },
      },
    })
    chess.setShapes(drawn)
  }, [fen, pos, flip, last, canMove, settings.legal, settings.lastMove, settings.motion, reset, drawn])
  useLayoutEffect(() => {
    api.current?.setAutoShapes(arrows)
  }, [arrows, fen, reset, flip, drawn])
  useEffect(() => {
    setTyped('')
    setPromotion(undefined)
  }, [fen])
  const files = flip ? 'hgfedcba' : 'abcdefgh',
    ranks = flip ? '12345678' : '87654321'
  const label =
    sideName(pos.turn) +
    ' to move. ' +
    [...pos.board].map(([s, p]) => p.color + ' ' + p.role + ' ' + makeSquare(s)).join(', ')
  return (
    <div className="board-frame" data-testid="board" data-fen={fen}>
      <div ref={el} className="cg-wrap game-board" role="img" aria-label={label} />
      {settings.coords && (
        <div aria-hidden className="coords">
          {[...files].map((f, i) => (
            <span key={f} className="file" style={{ right: (7 - i) * 12.5 + '%' }}>
              {f}
            </span>
          ))}
          {[...ranks].map((r, i) => (
            <span key={r} className="rank" style={{ top: i * 12.5 + '%' }}>
              {r}
            </span>
          ))}
        </div>
      )}
      {grade && settings.badges && last && !hidden && (
        <span className="board-badge" style={squareStyle(last.slice(2, 4), flip)}>
          <GradeIcon grade={grade} />
        </span>
      )}
      {onMove && (
        <form
          className="accessible-move"
          onSubmit={(e) => {
            e.preventDefault()
            try {
              onMove(normalize(pos, typed.trim()))
              setTyped('')
            } catch (e) {
              fail(e)
            }
          }}
        >
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Enter SAN or UCI move"
            aria-label="Play a move by notation"
          />
          <button>Play</button>
        </form>
      )}
      {promotion && (
        <Modal
          title="Promote pawn"
          close={() => {
            setPromotion(undefined)
            redraw((n) => n + 1)
          }}
        >
          <div className="flex gap-2 justify-center py-3">
            {Object.entries({ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }).map(([code, name]) => (
              <button
                type="button"
                className="promotion"
                key={code}
                onClick={() => {
                  setPromotion(undefined)
                  redraw((n) => n + 1)
                  onMove?.(promotion + code)
                }}
              >
                <span className="cg-wrap">
                  <cg-piece className={pos.turn + ' ' + name.toLowerCase()} />
                </span>
                {name}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
function PlayerRow({
  game,
  side,
  fen,
  clock,
  active,
  bar,
}: {
  game: Game
  side: Color
  fen: string
  clock?: number
  active: boolean
  bar: boolean
}) {
  const pos = position(fen)
  const player = game[side]
  const advantage = material(pos, side)
  const captured = ['queen', 'rook', 'bishop', 'knight', 'pawn'] as const
  const original = position(game.initial).board
  return (
    <div className={'player-row ' + (bar ? 'with-bar' : '')}>
      <Avatar side={side} player={player} />
      <div className="player-name">
        <span>{player.name}</span>
        {player.rating && <small>{player.rating}</small>}
      </div>
      <div className="captures cg-wrap" aria-label={'Material balance ' + advantage}>
        {captured.map((role) =>
          Array.from(
            {
              length: Math.max(
                0,
                original.pieces(opposite(side), role).size() -
                  pos.board.pieces(opposite(side), role).size(),
              ),
            },
            (_, i) => <cg-piece key={role + i} className={opposite(side) + ' ' + role} />,
          ),
        )}
        {advantage > 0 && <span>+{advantage}</span>}
      </div>
      {clock !== undefined && (
        <span className={'clock ' + (active ? 'active' : '')}>
          <Clock3 size={15} />
          {clockText(clock)}
        </span>
      )}
    </div>
  )
}
export function BoardStage({
  game,
  ply,
  ev,
  hideEval,
  controls,
  ...props
}: Props & { game: Game; ply: number; ev?: Evaluation; hideEval?: boolean; controls: React.ReactNode }) {
  const { fen, flip } = props
  const settings = useApp((s) => s.settings)
  const bar = settings.bar && !hideEval
  const turn = position(fen).turn
  function player(side: Color) {
    const move: HalfMove | undefined = game.moves
      .slice(0, ply)
      .reverse()
      .find((m) => m.side === side)
    const start = Number(game.control.split('+')[0]) || undefined
    return (
      <PlayerRow
        game={game}
        side={side}
        fen={fen}
        clock={settings.showTime ? (move?.clock ?? (!move ? start : undefined)) : undefined}
        active={turn === side}
        bar={bar}
      />
    )
  }
  return (
    <section className="board-stage">
      <div className={'stage-inner ' + (bar ? 'with-eval' : '')}>
        {player(flip ? 'white' : 'black')}
        <div className="board-row">
          {bar && <EvalBar ev={ev} flip={flip} />}
          <Board {...props} />
        </div>
        {player(flip ? 'black' : 'white')}
        <div className={'board-controls ' + (bar ? 'with-bar' : '')}>{controls}</div>
      </div>
    </section>
  )
}
export function squareName(key: Key): SquareName | undefined {
  return key === 'a0' ? undefined : key
}
