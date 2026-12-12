import { test, expect, button, move, paste } from './desktop'

const sample =
  '[Event "Study test"]\n[White "Ada"]\n[Black "Turing"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'

test('review filters and coach options adjust the active review', async ({ page, desktop }) => {
  await paste(page, sample)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Start review').click()
  await button(page, 'Choose coach').click()
  await page.getByRole('button', { name: /^Analyst/ }).click()
  await button(page, 'Done').click()
  await expect(page.locator('.coach-copy')).toContainText('Expected score lost')
  await button(page, 'Filter moves').click()
  await button(page, 'White').click()
  await page.getByLabel('Move classification').selectOption('Blunder')
  await button(page, 'Done').click()
  await expect(page.locator('.move-row button')).toHaveCount(1)
  await page.locator('.move-row button').last().click()
  await expect(page.locator('.coach-card')).toContainText('Blunder')
  await button(page, 'Why this grade?').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(desktop.requests).toHaveLength(0)
})
test('a saved variation, copied FEN and a new review all reflect the chosen path', async ({
  page,
  desktop,
}) => {
  await paste(page, '7k/8/8/8/8/8/P7/K7 w - - 0 1')
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible()
  await move(page, 'a4')
  await expect(button(page, 'Review line')).toBeVisible()
  const fen = await page.getByTestId('board').getAttribute('data-fen')
  await button(page, 'Export').click()
  await page.getByText('Copy current position').click()
  expect(desktop.clipboard).toBe(fen)
  await button(page, 'Close').click()
  await page.reload()
  await expect(page.getByTestId('board')).toHaveAttribute('data-fen', fen!)
  await button(page, 'Review line').click()
  await expect(button(page, 'Start review')).toBeVisible()
  expect(desktop.db.prepare('SELECT count(*) AS n FROM library').get()?.n).toBe(2)
})
test('counterfactual threats have a separate evaluation and never change the game', async ({
  page,
  desktop,
}) => {
  await paste(page, sample)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Moves').click()
  await page.getByRole('button', { name: /2\. g4/ }).click()
  await button(page, 'Analyze').click()
  const before = await page.getByTestId('board').getAttribute('data-fen')
  await button(page, 'Show opponent threats').click()
  await expect(page.getByText(/If Black passed a turn/)).toBeVisible()
  await expect(page.locator('.threat-now p')).not.toContainText('Looking')
  await button(page, 'Back to analysis').click()
  await expect(page.locator('.pv').first()).toBeVisible()
  await expect(page.getByTestId('board')).toHaveAttribute('data-fen', before!)
  expect(desktop.db.prepare("SELECT study->>'ply' AS ply FROM library").get()?.ply).toBe(3)
})
test('a skill lesson validates moves and remembers completion', async ({ page, desktop }) => {
  await button(page, 'Insights').click()
  await button(page, 'Skills').click()
  await button(page, 'Start lesson').first().click()
  await move(page, 'a3')
  await expect(page.getByRole('status')).toContainText('Try another move')
  await move(page, 'Nf3')
  await expect(page.getByText('Nf3 · Correct')).toBeVisible()
  await button(page, 'Next lesson').click()
  await move(page, 'O-O')
  await button(page, 'Done').click()
  await expect
    .poll(
      () =>
        desktop.db
          .prepare(
            "SELECT json_array_length(data,'$.completedLessons') AS n FROM preferences WHERE key='settings'",
          )
          .get()?.n,
    )
    .toBe(2)
})
test('resume an interrupted archive without fetching completed months', async ({ page, desktop }) => {
  let interrupted = false
  desktop.reply = (req) => {
    if (req.kind === 'archives')
      return { body: JSON.stringify({ archives: ['games/2026/01', 'games/2026/02'] }) }
    if (req.month === '2026/01' && !interrupted) {
      interrupted = true
      throw new Error('Connection interrupted')
    }
    const url =
      'https://www.chess.com/game/live/ae441c1e-8b7f-11ed-b5e4-78ac4409f' +
      (req.month === '2026/01' ? '123' : '456')
    const pgn = '[Link "' + url + '"]\n[White "Tourist"]\n\n1. d4 d5 1-0'
    return { body: JSON.stringify({ games: [{ url, pgn, rules: 'chess', end_time: 1 }] }) }
  }
  await button(page, 'Import game').first().click()
  await page.getByPlaceholder('Your Chess.com username').fill('Tourist')
  await page.getByRole('switch', { name: 'Review imported games' }).click()
  await button(page, 'Import games').click()
  await expect(page.getByRole('alert')).toContainText('interrupted')
  await button(page, 'Cancel').click()
  await page.reload()
  await button(page, 'Import game').first().click()
  await button(page, 'Resume').click()
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  expect(desktop.requests.filter((req) => req.kind === 'month').map((req) => req.month)).toEqual([
    '2026/02',
    '2026/01',
    '2026/01',
  ])
  expect(desktop.db.prepare('SELECT count(*) AS n FROM library').get()?.n).toBe(2)
})
test('bulk PGN import works in batches and skips duplicates', async ({ page, desktop }) => {
  const entries = Array.from(
    { length: 300 },
    (_, i) => '[White "Player ' + i + '"]\n[Black "Other"]\n\n1.d4 d5 2.c4 e6 1/2-1/2',
  )
  await page.keyboard.press('Control+o')
  await button(page, 'PGN / FEN').click()
  await page
    .getByRole('dialog')
    .getByRole('textbox')
    .fill([...entries, entries[0]].join('\n\n'))
  await page.getByRole('switch', { name: 'Review imported games' }).click()
  await button(page, 'Open game').click()
  await expect(page.getByText('300 saved games · 0 reviewed')).toBeVisible()
  expect(desktop.db.prepare('SELECT COUNT(*) AS n FROM library WHERE review IS NULL').get()?.n).toBe(300)
})
