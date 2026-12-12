import { z } from 'zod'
import type { Color, SquareName } from 'chessops/types'

export const grades = [
  'Brilliant',
  'Great',
  'Best',
  'Excellent',
  'Good',
  'Book',
  'Inaccuracy',
  'Mistake',
  'Miss',
  'Blunder',
] as const
export type Grade = (typeof grades)[number]
export const symbols: Record<Grade, string> = {
  Brilliant: '!!',
  Great: '!',
  Best: '★',
  Excellent: '✓',
  Good: '✓',
  Book: '',
  Inaccuracy: '?!',
  Mistake: '?',
  Miss: '×',
  Blunder: '??',
}
export const badGrades: Grade[] = ['Blunder', 'Mistake', 'Miss', 'Inaccuracy']
export const phaseNames = ['Opening', 'Middlegame', 'Endgame'] as const
export const skills = [
  'Development',
  'King safety',
  'Center control',
  'Tactics',
  'Defense',
  'Strategy',
  'Endgames',
  'Time management',
] as const
export type Skill = (typeof skills)[number]
export const modes = ['Quick', 'Standard', 'Deep', 'Maximum', 'Custom'] as const
export type Mode = (typeof modes)[number]
export type Service = 'Chess.com' | 'Lichess'
export type Source = Service | 'PGN' | 'Example' | 'Position'
export type Page = 'Home' | 'Library' | 'Review' | 'Analysis' | 'Practice' | 'Insights' | 'Settings'
export type Player = { name: string; rating?: number }
export type HalfMove = {
  uci: string
  san: string
  fen: string
  side: Color
  num: number
  clock?: number
  spent?: number
}
export type Game = {
  id: string
  source: Source
  link?: string
  archiveUrl?: string
  white: Player
  black: Player
  date: string
  event: string
  result: string
  control: string
  time?: number
  initial: string
  moves: HalfMove[]
  pgn: string
  opening: string
  eco: string
  lastBook: number
}

const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)
const color = z.enum(['white', 'black'])
const lineSchema = z.object({
  cp: z.number(),
  mate: z.number().optional(),
  wdl: z.tuple([z.number(), z.number(), z.number()]).optional(),
  depth: z.number(),
  nodes: z.number(),
  nps: z.number(),
  pv: z.array(uci),
})
export const evaluationSchema = z.object({
  lines: z.array(lineSchema).min(1),
  name: z.string(),
  best: uci.optional(),
})
export type Line = z.infer<typeof lineSchema>
export type Evaluation = z.infer<typeof evaluationSchema>

export const reviewSchema = z.object({
  engine: z.string(),
  mode: z.enum(modes),
  version: z.number(),
  created: z.number(),
  positions: z.array(evaluationSchema),
  moves: z.array(
    z.object({
      grade: z.enum(grades),
      phase: z.enum(phaseNames),
      loss: z.number(),
      accuracy: z.number(),
      key: z.boolean(),
      motif: z.string(),
      example: z.array(uci).optional(),
      text: z.string(),
      detail: z.string(),
      skill: z.enum(skills).optional(),
      targets: z.array(z.number().int().min(0).max(63)),
    }),
  ),
})
export type Review = z.infer<typeof reviewSchema>
export type Mark = Review['moves'][number]
export type Arrow = { orig: SquareName; dest?: SquareName; brush?: string }
const square = z.custom<SquareName>((x) => typeof x === 'string' && /^[a-h][1-8]$/.test(x))
export const studySchema = z.object({
  ply: z.number().int().nonnegative().default(0),
  variation: z.array(uci).optional(),
  favorite: z.boolean().default(false),
  color: color.optional(),
  collections: z.array(z.string()).default([]),
  notes: z.record(z.string(), z.string()).default({}),
  lines: z.array(z.array(uci)).default([]),
  annotations: z
    .record(
      z.string(),
      z.array(
        z.object({
          orig: square,
          dest: square.optional(),
          brush: z
            .string()
            .regex(/^(green|red|blue|yellow)$/)
            .optional(),
        }),
      ),
    )
    .default({}),
  finished: z.boolean().default(false),
  visited: z.array(z.number()).default([]),
  retries: z.record(z.string(), z.array(z.boolean())).default({}),
})
export type Study = z.infer<typeof studySchema>
export type Summary = Omit<Game, 'moves' | 'pgn' | 'initial' | 'lastBook'> & {
  length: number
  added: number
  favorite: boolean
  collections: string[]
  color: Color
  finished: boolean
  ply: number
  finalFen: string
  stats?: {
    accuracy: Record<Color, number | null>
    counts: Record<Color, Partial<Record<Grade, number>>>
    phases: Record<Color, Partial<Record<Mark['phase'], number>>>
    mode: Mode
    created: number
    skills: Skill[]
    hadLead?: boolean
    behind?: boolean
    converted: boolean
    recovered: boolean
    timeTrouble: number
    cpLoss: number
  }
}
export type RecordGame = { game: Game; study: Study; review?: Review }
export const puzzleSchema = z.object({
  id: z.string(),
  gameId: z.string(),
  ply: z.number().int().positive(),
  side: color,
  grade: z.enum(grades),
  theme: z.string(),
  due: z.number(),
  streak: z.number(),
  attempts: z.array(
    z.object({ at: z.number(), correct: z.boolean(), hint: z.boolean(), seconds: z.number() }),
  ),
})
export type Puzzle = z.infer<typeof puzzleSchema>
export const settingsSchema = z.object({
  theme: z.enum(['Midnight', 'Light', 'System', 'Contrast']).default('Midnight'),
  board: z.enum(['Slate', 'Walnut', 'Grove', 'Dusk', 'Ocean']).default('Slate'),
  pieces: z.enum(['Classic', 'Studio']).default('Classic'),
  coords: z.boolean().default(true),
  legal: z.boolean().default(true),
  lastMove: z.boolean().default(true),
  sound: z.boolean().default(true),
  volume: z.number().min(0).max(100).default(35),
  motion: z.boolean().default(true),
  scale: z.number().min(85).max(130).default(100),
  compact: z.boolean().default(false),
  mode: z.enum(modes).default('Standard'),
  threads: z.number().int().min(1).max(128).default(2),
  hash: z.number().int().min(1).max(4096).default(64),
  lines: z.number().int().min(1).max(8).default(3),
  limit: z.enum(['nodes', 'depth', 'movetime']).default('depth'),
  value: z.number().int().min(1).max(1000000000).default(16),
  depth: z.number().int().min(1).max(99).default(20),
  skill: z.number().int().min(0).max(20).default(12),
  analysisGrades: z.boolean().default(true),
  showLines: z.boolean().default(true),
  recommendations: z.boolean().default(true),
  arrows: z.boolean().default(true),
  threats: z.boolean().default(true),
  badges: z.boolean().default(true),
  bar: z.boolean().default(true),
  showTime: z.boolean().default(true),
  focus: z.enum(['Both', 'My moves', 'Opponent']).default('Both'),
  pause: z.array(z.enum(grades)).default(['Brilliant', 'Great', 'Miss', 'Mistake', 'Blunder']),
  autoplay: z.boolean().default(false),
  speed: z.number().min(200).max(5000).default(900),
  coach: z.enum(['Guide', 'Analyst', 'Encourager']).default('Guide'),
  level: z.enum(['Beginner', 'Intermediate', 'Advanced']).default('Intermediate'),
  avatar: z.boolean().default(true),
  voice: z.boolean().default(false),
  skills: z.boolean().default(true),
  completedLessons: z.array(z.enum(skills)).default([]),
  offline: z.boolean().default(false),
  autoBackup: z.boolean().default(true),
  backupDay: z.number().default(0),
  profiles: z
    .array(z.object({ source: z.enum(['Chess.com', 'Lichess']), name: z.string() }))
    .default([]),
  lastId: z.string().default(''),
  start: z.enum(['Resume', 'Home', 'Library']).default('Resume'),
  shortcuts: z.boolean().default(true),
  panel: z.number().default(0),
  cacheSize: z.number().min(0).max(500000).default(35000),
})
export type Settings = z.infer<typeof settingsSchema>
export type Resources = { engine: string | null; tablebases: string | null }
export const defaults = settingsSchema.parse({})
export const sides = ['white', 'black'] as const
export function sideName(c: Color) {
  return c === 'white' ? 'White' : 'Black'
}
export function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
