const names: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' }

// Expand algebraic notation before sending the coach text to a local voice.
export function forSpeech(text: string) {
  return text
    .replace(/\bO-O-O\b/g, 'castles queenside')
    .replace(/\bO-O\b/g, 'castles kingside')
    .replace(
      /\b([KQRBN]?)([a-h1-8]?)(x?)([a-h])([1-8])(?:=([QRBN]))?([+#]?)(?!\w)/g,
      (
        _match,
        role: string,
        from: string,
        takes: string,
        file: string,
        rank: string,
        promote: string,
        check: string,
      ) => {
        const prefix = [
          names[role],
          from ? from.toUpperCase() : '',
          takes ? 'takes' : role ? 'to' : '',
        ].filter(Boolean)
        const suffix = [
          promote ? 'promotes to ' + names[promote] : '',
          check === '+' ? 'check' : check === '#' ? 'checkmate' : '',
        ]
        return [...prefix, file.toUpperCase(), rank, ...suffix].filter(Boolean).join(' ')
      },
    )
}
