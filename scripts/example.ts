import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readdirSync, writeFileSync } from 'node:fs'
import { opera } from '../src/lib/example'
import { readGames, terminal, atPly, pathAt } from '../src/lib/chess'
import { decode, endEval } from '../src/lib/engine'
import { buildReview, reviewStats } from '../src/lib/scoring'
import type { Evaluation } from '../src/lib/model'

const exe = readdirSync('src-tauri/binaries').find((name) => name.startsWith('rechess-stockfish-'))
const fish = spawn('src-tauri/binaries/' + exe)
const output = createInterface({ input: fish.stdout })[Symbol.asyncIterator]()
const send = (s: string) => fish.stdin.write(s + '\n')
const { game, study } = readGames(opera, 'Example').games[0]
const results: Evaluation[] = []
try {
  send('uci')
  send('setoption name MultiPV value 3')
  send('setoption name UCI_ShowWDL value true')
  send('setoption name Hash value 64')
  for (let ply = 0; ply <= game.moves.length; ply++) {
    const end = terminal(game, ply)
    if (end) {
      results.push(endEval(end))
      continue
    }
    send('position startpos moves ' + pathAt(game, ply).join(' '))
    send('go nodes 500000')
    const lines: string[] = []
    while (true) {
      const next = await output.next()
      if (next.done) throw new Error('Engine stopped')
      const line = next.value
      if (line.startsWith('bestmove ')) {
        results.push(
          decode({ lines, engine: 'Stockfish 19', bestMove: line.split(' ')[1] }, atPly(game, ply)),
        )
        break
      }
      if (line.includes(' score ') && line.includes(' pv ') && !line.includes('bound '))
        lines[Number(line.match(/ multipv (\d+)/)?.[1] ?? 1) - 1] = line
    }
  }
  const review = buildReview(game, results, 'Deep')
  console.log(reviewStats(game, review, study))
  console.table(
    review.moves.map((m, i) => ({
      move: game.moves[i].san,
      grade: m.grade,
      motif: m.motif,
      loss: Math.round(m.loss * 100),
    })),
  )
  writeFileSync('src/data/example.json', JSON.stringify(results))
} finally {
  fish.kill()
}
