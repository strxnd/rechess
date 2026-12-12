import { button, expect, move, paste, square, test } from './desktop'

const short =
  '[Event "A fast checkmate"]\n[White "Ada"]\n[Black "Turing"]\n[Result "0-1"]\n\n1.f3 e5 2.g4 Qh4# 0-1'

const blunder =
  '[Event "A blunder"]\n[White "Ada"]\n[Black "Turing"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 g6 3. Qxe5+ Qe7 4. Qxh8 1-0'

test('guided review keeps board, key moments and saved progress in sync', async ({ page, desktop }) => {
  await paste(page, blunder)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Moves').click()
  await page.getByRole('button', { name: /2… g6/ }).click()
  const board = page.getByTestId('board')
  const first = await board.getAttribute('data-fen')
  await expect(page.getByText('Blunder', { exact: true })).toBeVisible()
  await button(page, 'Show line').click()
  await expect(board).not.toHaveAttribute('data-fen', first!)
  const stepOne = await board.getAttribute('data-fen')
  await expect(page.locator('.coach-card')).toContainText('1 /')
  await button(page, 'Next').click()
  await expect(board).not.toHaveAttribute('data-fen', stepOne!)
  await expect(page.locator('.coach-card')).toContainText('2 /')
  await page.keyboard.press('Escape')
  await expect(board).toHaveAttribute('data-fen', first!)
  await button(page, 'Next key move').click()
  const next = await board.getAttribute('data-fen')
  expect(next).not.toBe(first)
  await button(page, 'Favorite game').click()
  await expect
    .poll(() => desktop.db.prepare("SELECT study->>'favorite' as fav FROM library").get()?.fav)
    .toBe(1)
  await page.reload()
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(board).toHaveAttribute('data-fen', next!)
  await expect(button(page, 'Remove favorite')).toBeVisible()
  await button(page, 'Overview').click()
  await button(page, 'Full report').click()
  await expect(page.getByRole('dialog')).toContainText('Ada')
})

test('a new PGN uses native Stockfish scores and persists a retry', async ({ page, desktop }) => {
  await paste(page, short)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Moves').click()
  await page.getByRole('button', { name: /2\. g4/ }).click()
  await button(page, 'Retry').click()
  await expect(page.locator('.moves-scroll')).toHaveCount(0)
  await expect(page.locator('.board-badge')).toHaveCount(0)
  await move(page, 'g4')
  await expect(page.getByText('One more try')).toBeVisible()
  await button(page, 'Try again').click()
  await button(page, 'Hint').click()
  const result = desktop.db
    .prepare("SELECT review->>'$.positions[2].lines[0].pv[0]' AS best FROM library")
    .get()
  await move(page, String(result?.best))
  await expect(page.getByText('Well played!')).toBeVisible()
  await expect
    .poll(
      () =>
        desktop.db
          .prepare("SELECT COUNT(*) AS n FROM training WHERE json_array_length(data,'$.attempts')=1")
          .get()?.n,
    )
    .toBe(1)
  await paste(page, short)
  await expect(page.getByText('Already in your library')).toBeVisible()
  expect(desktop.db.prepare('SELECT COUNT(*) AS n FROM library').get()?.n).toBe(1)
})

test('board input, opening explorer, comments and variations are connected', async ({
  page,
  desktop,
}) => {
  await button(page, 'Analysis').click()
  await expect(page.locator('.pv').first()).toBeVisible()
  await button(page, 'Book').click()
  await expect(page.locator('.explore-row', { hasText: 'e4' }).first()).toBeVisible()
  await square(page, 'd2')
  await square(page, 'd4')
  await expect(button(page, 'Return to game')).toBeVisible()
  await move(page, 'd5')
  await button(page, 'Add a comment').click()
  await page.getByPlaceholder('What did you notice?').fill('A different fight for the center.')
  await button(page, 'Save comment').click()
  await expect(page.getByText('A different fight for the center.')).toBeVisible()
  await button(page, 'Return to game').click()
  await button(page, 'Lines').click()
  await expect(page.locator('.branch').first()).toContainText('d5')
  await expect
    .poll(() => desktop.db.prepare("SELECT study->>'$.lines[0][1]' AS move FROM library").get()?.move)
    .toBe('d7d5')
})

test('FEN study allows underpromotion using a mouse', async ({ page, desktop }) => {
  await paste(page, '7k/P7/8/8/8/8/8/4K3 w - - 0 1')
  await expect(page.getByRole('heading', { name: 'Analysis' })).toBeVisible()
  await square(page, 'a7')
  await square(page, 'a8')
  await button(page, 'Knight').click()
  await expect(page.getByTestId('board')).toHaveAttribute('data-fen', /^N6k/)
  expect(desktop.requests).toHaveLength(0)
})

test('practice records a revealed answer and traces it to the review', async ({ page, desktop }) => {
  await paste(page, short)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Practice').first().click()
  await button(page, 'Start practice').click()
  await button(page, 'Hint').click()
  await expect(page.locator('.hint')).toBeVisible()
  await button(page, 'Show answer').click()
  await expect(page.getByText(/Best move:/)).toBeVisible()
  await button(page, 'Original game').click()
  await expect(page.locator('.coach-card')).toBeVisible()
  await expect
    .poll(
      () =>
        desktop.db
          .prepare("SELECT count(*) AS n FROM training WHERE json_array_length(data,'$.attempts')=1")
          .get()?.n,
    )
    .toBe(1)
})

test('strict offline mode survives reload and leaves local PGN import available', async ({
  page,
  desktop,
}) => {
  await button(page, 'Settings').click()
  await page
    .getByText(/Storage|Privacy/)
    .first()
    .click()
  await page.getByRole('switch', { name: /offline/i }).click()
  await expect
    .poll(
      () =>
        desktop.db
          .prepare("SELECT data->>'offline' AS offline FROM preferences WHERE key='settings'")
          .get()?.offline,
    )
    .toBe(1)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible()
  await page.keyboard.press('Control+o')
  await expect(page.getByText('Paste a game or position')).toBeVisible()
  await button(page, 'Chess.com').click()
  await expect(page.getByRole('dialog')).toContainText('Strict offline mode')
  expect(desktop.requests).toHaveLength(0)
})
