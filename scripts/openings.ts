import { parsePgn } from 'chessops/pgn'
import { Chess } from 'chessops/chess'
import { parseSan } from 'chessops/san'
import { makeFen } from 'chessops/fen'
import { makeUci } from 'chessops/util'
import { writeFileSync, readFileSync } from 'node:fs'

const commit = '48a8c0e733facfdc9a3723fe882e51ec28014074'
const positions: Record<string, [string, string]> = {}
const lines: Record<string, string[]> = {}
for (const letter of 'abcde') {
  const file = letter + '.tsv'
  const table = process.argv[2]
    ? readFileSync(process.argv[2] + '/' + file, 'utf8')
    : await (
        await fetch(
          'https://raw.githubusercontent.com/lichess-org/chess-openings/' + commit + '/' + file,
        )
      ).text()
  for (const row of table.trim().split('\n').slice(1)) {
    const [eco, name, pgn] = row.split('\t')
    const pos = Chess.default()
    for (const { san } of parsePgn(pgn)[0].moves.mainline()) {
      const key = makeFen(pos.toSetup(), { epd: true })
      const move = parseSan(pos, san)
      if (!move) throw new Error(pgn)
      const uci = makeUci(move)
      const dests = (lines[key] ??= [])
      if (!dests.includes(uci)) dests.push(uci)
      pos.play(move)
    }
    positions[makeFen(pos.toSetup(), { epd: true })] = [eco, name]
  }
}
if (Object.keys(positions).length < 3000) throw new Error('Incomplete opening tables')
writeFileSync('src/data/openings.json', JSON.stringify({ positions, lines }))
console.log(Object.keys(positions).length, 'named positions')
