import classic from '@lichess-org/chessground/assets/chessground.cburnett.css?inline'
// Original second piece set shared by the board, miniatures, editor and promotion picker.
const drawings = {
  pawn: '<path d="M10 26Q10 21 14 17C8 11 12 6 16 6S24 11 18 17Q22 21 22 26Z"/>',
  rook: '<path d="M8 26L11 15 7 12V5H11V9H14V5H18V9H21V5H25V12L21 15 24 26Z"/><path d="M10 14H22" stroke="ACC"/>',
  knight:
    '<path d="M6 26Q8 21 16 15L17 12 10 18 5 16 10 8 14 6 14 2 19 6Q26 8 26 26Z"/><circle cx="12.6" cy="10" r="1.15" fill="ACC" stroke="none"/><path d="M19 9Q24 14 23 22" fill="none" stroke="ACC"/>',
  bishop:
    '<path d="M7 26Q8 22 13 20Q4 14 16 4Q28 14 19 20Q24 22 25 26Z"/><circle cx="16" cy="4" r="2"/><path d="M21 9L16 15M12 20H20" stroke="ACC"/>',
  queen:
    '<path d="M8 26L9 20 4 9 12 15 16 5 20 15 28 9 23 20 24 26Z"/><circle cx="4" cy="8" r="2"/><circle cx="16" cy="5" r="2"/><circle cx="28" cy="8" r="2"/><path d="M9 21H23" stroke="ACC"/>',
  king: '<path d="M16 2V11M12 5H20" stroke-width="2.8"/><path d="M8 26V21C-1 9 11 6 16 14C21 6 33 9 24 21V26Z"/><path d="M8 21Q16 18 24 21M16 14V19" fill="none" stroke="ACC"/>',
}
const sheet = document.createElement('style')
sheet.textContent = classic.replaceAll('.cg-wrap piece.', '.cg-wrap :is(piece,cg-piece).')
for (const [piece, shape] of Object.entries(drawings)) {
  for (const color of ['white', 'black']) {
    const white = color === 'white'
    const dark = '#162336',
      light = '#fffcf3'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" stroke="${dark}" stroke-width="1.55" fill="${white ? light : dark}" stroke-linejoin="round" stroke-linecap="round">${shape.replaceAll('ACC', white ? dark : light)}<path d="M7 25H25L27 29H5Z"/></svg>`
    sheet.textContent += `body[data-pieces=Studio] .cg-wrap :is(piece,cg-piece).${piece}.${color}{background-image:url("data:image/svg+xml,${encodeURIComponent(svg)}")}`
  }
}
document.head.append(sheet)
