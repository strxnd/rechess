import { test, expect, button, paste, move } from './desktop'

const gameA =
  '[Event "Practice"]\n[White "Ada"]\n[Black "Turing"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
const gameB = gameA.replace('Ada', 'Byron')

test('provider imports use public game IDs, archive aliases and local usernames', async ({
  page,
  desktop,
}) => {
  const uuid = 'ae441c1e-8b7f-11ed-b5e4-78ac4409ff3c'
  const url = 'https://www.chess.com/game/live/123456'
  const chess = gameA.replace('[Event', '[Link "https://www.chess.com/game/live/' + uuid + '"]\n[Event')
  desktop.reply = (req) => {
    switch (req.kind) {
      case 'archives':
        return {
          body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/turing/games/2026/02'] }),
        }
      case 'month':
        return {
          body: JSON.stringify({ games: [{ end_time: 1, rules: 'chess', pgn: chess, url }] }),
          etag: 'v1',
        }
      case 'game':
        return { body: '[Site "https://lichess.org/game/1234ABcd"]\n' + gameB }
      default:
        throw new Error('Unexpected provider request')
    }
  }
  await button(page, 'Import game').first().click()
  await page.getByPlaceholder('https://www.chess.com/game/live/…').fill(url)
  await page.getByPlaceholder('Your Chess.com username').fill('Turing')
  await button(page, 'Import games').click()
  await expect(button(page, 'Start review')).toBeVisible()
  expect(desktop.requests.map((g) => g.kind)).toEqual(['archives', 'month'])
  expect(
    desktop.db.prepare("SELECT summary->>'color' AS side FROM library WHERE id LIKE '%live/%'").get()
      ?.side,
  ).toBe('black')
  await button(page, 'Import game').first().click()
  await page.getByPlaceholder('https://www.chess.com/game/live/…').fill(url)
  await button(page, 'Import games').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(desktop.requests).toHaveLength(2)
  await button(page, 'Import game').first().click()
  await button(page, 'Lichess').click()
  await page.getByPlaceholder('https://lichess.org/…').fill('https://lichess.org/game/1234ABcd#8')
  await button(page, 'Import games').click()
  await expect(button(page, 'Start review')).toBeVisible()
  expect(desktop.requests.at(-1)).toMatchObject({ kind: 'game', name: '1234ABcd' })
  expect(desktop.db.prepare("SELECT id FROM library WHERE id LIKE '%lichess%'").get()?.id).toBe(
    'https://lichess.org/1234ABcd',
  )
})

test('backup restores notes, progress, puzzles and engine output into an empty library', async ({
  page,
  desktop,
}) => {
  await paste(page, gameA)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Moves').click()
  await page.getByRole('button', { name: /2\. g4/ }).click()
  await button(page, 'Analyze').click()
  await button(page, 'Add a comment').click()
  await page.getByPlaceholder('What did you notice?').fill('Saved, even offline.')
  await button(page, 'Save comment').click()
  await button(page, 'Settings').click()
  await button(page, 'Storage').click()
  await button(page, 'Save').click()
  await expect(page.getByText('Backup saved')).toBeVisible()
  const data = JSON.parse(new TextDecoder().decode(desktop.file))
  expect(data.games).toHaveLength(1)
  expect(data.games[0].study.ply).toBe(3)
  expect(data.puzzles.length).toBeGreaterThan(0)
  await button(page, 'Reset').click()
  await page.getByPlaceholder('RESET').fill('RESET')
  await button(page, 'Confirm').click()
  await expect(page.getByText('Your library is empty')).toBeVisible()
  expect(desktop.db.prepare('SELECT count(*) AS n FROM training').get()?.n).toBe(0)
  await button(page, 'Settings').click()
  await button(page, 'Storage').click()
  await button(page, 'Restore').click()
  await button(page, 'Choose backup').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(desktop.db.prepare("SELECT review->>'mode' AS mode FROM library").get()?.mode).toBe('Standard')
  expect(desktop.db.prepare('SELECT count(*) AS n FROM training').get()?.n).toBe(data.puzzles.length)
  expect(
    desktop.db.prepare("SELECT data->>'offline' AS offline FROM preferences WHERE key='settings'").get()
      ?.offline,
  ).toBe(1)
  await page.reload()
  await button(page, 'Analyze').click()
  await expect(page.getByText('Saved, even offline.')).toBeVisible()
})

test('an offline voice produces audio without a system speech service', async ({ page, desktop }) => {
  await paste(page, gameA)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Start review').click()
  await page.evaluate(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined })
    const play = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.body.dataset.spoken = String(this.buffer?.duration)
      return play.apply(this, args)
    }
  })
  await button(page, 'Read aloud').click()
  await expect
    .poll(() => page.locator('body').getAttribute('data-spoken').then(Number))
    .toBeGreaterThan(2)
  expect(desktop.requests).toEqual([])
})

test('library can search, collect, pause, resume and review selected games', async ({
  page,
  desktop,
}) => {
  await page.keyboard.press('Control+o')
  await button(page, 'PGN / FEN').click()
  await page
    .getByRole('dialog')
    .getByRole('textbox')
    .fill(gameA + '\n\n' + gameB)
  await page.getByRole('switch', { name: 'Review imported games' }).click()
  await button(page, 'Open game').click()
  await expect(page.getByText('2 saved games · 0 reviewed')).toBeVisible()
  await page.getByRole('searchbox').fill('Turing')
  await page.getByRole('checkbox').first().check()
  await button(page, 'Edit collections').click()
  await page.getByPlaceholder('New collection name').fill('Fast games')
  await button(page, 'Add').click()
  await page.keyboard.press('Escape')
  await expect
    .poll(
      () =>
        desktop.db
          .prepare("SELECT count(*) AS n FROM library WHERE study->>'$.collections[0]'='Fast games'")
          .get()?.n,
    )
    .toBe(2)
  await page.getByRole('searchbox').fill('Fast games')
  if (!(await button(page, 'Analyze').count())) await page.getByRole('checkbox').first().check()
  desktop.searchDelay = 500
  await button(page, 'Analyze').click()
  await button(page, 'Pause').click()
  desktop.searchDelay = 0
  await expect(button(page, 'Resume')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Saved review queue restored. Resume it when ready.')).toBeVisible()
  await page.getByTitle('Review queue').click()
  await button(page, 'Resume').click()
  await expect(page.getByText('Your queue is empty.')).toBeVisible({ timeout: 15000 })
  expect(desktop.db.prepare('SELECT COUNT(*) AS n FROM library WHERE review IS NOT NULL').get()?.n).toBe(
    2,
  )
})

test('analysis can play against the engine and export annotated PGN and PNG', async ({
  page,
  desktop,
}) => {
  await paste(page, gameA)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Analyze').click()
  await page.keyboard.press('Home')
  await button(page, 'Play engine').click()
  await move(page, 'd4')
  await expect(page.getByTestId('board')).toHaveAttribute('data-fen', / w .+ 2$/)
  await button(page, 'End').click()
  await button(page, 'Export').click()
  await page.getByText('Copy annotated PGN').click()
  await expect.poll(() => desktop.clipboard).toContain('Blunder')
  expect(desktop.clipboard).toContain('d4')
  await page.getByText('Game report', { exact: true }).click()
  await expect(page.getByText('Saved PNG')).toBeVisible()
  expect([...desktop.file.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
})

test('malformed imports stay out of the library', async ({ page, desktop }) => {
  await paste(page, '1.e4 junk *')
  await expect(page.getByRole('alert')).toContainText(/Unrecognized/)
  expect(desktop.db.prepare('SELECT count(*) AS n FROM library').get()?.n).toBe(0)
})
