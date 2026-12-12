import { grades, type RecordGame } from './model'
import { expected, reviewStats } from './scoring'
import { dateLabel } from './chess'

export async function reportImage({ game, study, review }: RecordGame) {
  if (!review) throw new Error('Run the review first.')
  const canvas = document.createElement('canvas')
  canvas.width = 1440
  canvas.height = 1100
  const ctx = canvas.getContext('2d')!
  const stats = reviewStats(game, review, study)
  ctx.scale(2, 2)
  ctx.fillStyle = '#16171c'
  ctx.fillRect(0, 0, 720, 550)
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    color = '#efedf6',
    align: CanvasTextAlign = 'left',
    width = 600,
  ) {
    ctx.fillStyle = color
    ctx.font = `600 ${size}px "DM Sans Variable", sans-serif`
    ctx.textAlign = align
    ctx.fillText(s, x, y, width)
  }
  text('ReChess', 36, 48, 22, '#bcaeff')
  text(game.result, 684, 48, 19, '#e0ddf0', 'right')
  text(game.white.name + '   vs   ' + game.black.name, 36, 104, 29, '#efedf6', 'left', 648)
  text(game.opening + '  ·  ' + dateLabel(game.date), 36, 133, 15, '#b3afbe', 'left', 646)
  ctx.fillStyle = '#24252f'
  ctx.fillRect(36, 163, 648, 112)
  ctx.beginPath()
  ctx.moveTo(36, 219)
  ctx.lineTo(684, 219)
  ctx.lineWidth = 1
  ctx.strokeStyle = '#4d4b62'
  ctx.stroke()
  ctx.beginPath()
  review.positions.forEach((p, i) =>
    ctx.lineTo(36 + (648 * i) / (review.positions.length - 1), 270 - 102 * expected(p.lines[0])),
  )
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#b4a1fa'
  ctx.stroke()
  text('White accuracy', 36, 313, 14, '#b3afbe')
  text('Black accuracy', 684, 313, 14, '#b3afbe', 'right')
  text(String(stats.accuracy.white ?? '—'), 36, 359, 36)
  text(String(stats.accuracy.black ?? '—'), 684, 359, 36, '#efedf6', 'right')
  grades.forEach((g, i) => {
    const x = 36 + Math.floor(i / 5) * 350,
      y = 393 + (i % 5) * 24
    text(g, x, y, 14, '#ccc9da')
    text(
      (stats.counts.white[g] ?? 0) + '   /   ' + (stats.counts.black[g] ?? 0),
      x + 285,
      y,
      14,
      '#e4defd',
      'right',
    )
  })
  text(
    review.engine + '    ·    ' + review.mode + ' review    ·    White / Black',
    36,
    526,
    12,
    '#aaa9b1',
  )
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not export the report.')
  return new Uint8Array(await blob.arrayBuffer())
}
