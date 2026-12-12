import { test, expect, button, paste } from './desktop'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'

const sample =
  '[Event "Layout test"]\n[White "Ada"]\n[Black "Turing"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'

async function capture(page: Page, name: string) {
  const dir = process.env.RECHESS_SCREENSHOTS
  if (dir) await page.screenshot({ path: resolve(dir, name + '.png'), animations: 'disabled' })
}
test('navigation and review controls work on small and large screens', async ({ page, desktop }) => {
  await paste(page, sample)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  await button(page, 'Start review').click()
  for (const [width, height] of [
    [1360, 880],
    [1024, 720],
    [800, 600],
    [1704, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByTestId('board')).toBeInViewport({ ratio: 1 })
    await expect(button(page, 'Next key move')).toBeInViewport({ ratio: 0.99 })
    const box = await page.getByTestId('board').boundingBox()
    expect(box!.width).toBeGreaterThan(276)
    expect(Math.abs(box!.height - box!.width)).toBeLessThan(2)
    await capture(page, 'review-' + width)
  }
  await page.setViewportSize({ width: 1360, height: 880 })
  for (const label of ['Home', 'Library', 'Analysis', 'Practice', 'Insights', 'Settings']) {
    await page.locator('.sidebar').getByRole('button', { name: label, exact: true }).click()
    await expect(page.getByRole('heading', { name: label, exact: true }).first()).toBeVisible()
    if (label === 'Analysis') await expect(page.locator('.pv').first()).toBeVisible()
    await capture(page, label.toLowerCase())
  }
  expect(desktop.requests.length).toBe(0)
})
test('alternate pieces, light theme and accessible settings persist', async ({ page, desktop }) => {
  await paste(page, sample)
  await expect(button(page, 'Start review')).toBeVisible({ timeout: 15000 })
  const piece = page.locator('cg-board piece.white.knight').first()
  const original = await piece.evaluate((el) => getComputedStyle(el).backgroundImage)
  await button(page, 'Settings').click()
  await page.getByLabel('Piece set').selectOption('Studio')
  await page.getByLabel('Theme', { exact: true }).selectOption('Light')
  await button(page, 'Walnut').click()
  await page.getByRole('switch', { name: 'Animations' }).click()
  await page.locator('.sidebar').getByRole('button', { name: 'Review' }).click()
  const changed = await piece.evaluate((el) => getComputedStyle(el).backgroundImage)
  expect(changed).not.toEqual(original)
  await expect
    .poll(
      () =>
        desktop.db.prepare("SELECT data->>'pieces' AS value FROM preferences WHERE key='settings'").get()
          ?.value,
    )
    .toBe('Studio')
  await page.reload()
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'Light')
  await expect(page.locator('body')).toHaveAttribute('data-board', 'Walnut')
  await expect(page.locator('body')).toHaveAttribute('data-motion', 'false')
  await capture(page, 'light')
  await page.setViewportSize({ width: 800, height: 600 })
  await button(page, 'Overview').click()
  await expect(button(page, 'Start review')).toBeInViewport()
  await capture(page, 'compact-overview')
})

test.describe('macOS window controls', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15' })

  test('traffic lights have room in each navigation mode', async ({ page, desktop }) => {
    const brand = page.locator('.brand button:visible').first()
    await expect(page.locator('.window-drag[data-tauri-drag-region]')).toBeVisible()
    expect((await brand.boundingBox())!.y).toBeGreaterThanOrEqual(52)
    await button(page, 'Collapse navigation').click()
    await expect(button(page, 'Expand navigation')).toBeVisible()
    expect((await page.locator('.sidebar').boundingBox())!.width).toBeGreaterThanOrEqual(90)
    expect((await brand.boundingBox())!.y).toBeGreaterThanOrEqual(52)
    await page.setViewportSize({ width: 800, height: 600 })
    expect((await brand.boundingBox())!.y).toBeGreaterThanOrEqual(52)
    await expect(button(page, 'Engine and storage settings')).toBeInViewport({ ratio: 1 })
    await button(page, 'Analysis').click()
    await button(page, 'Focus mode').click()
    await expect(page.locator('.sidebar')).toBeHidden()
    expect((await page.locator('.workspace-title h1').boundingBox())!.x).toBeGreaterThanOrEqual(90)
    await button(page, 'Exit focus mode').click()
    expect(desktop.requests).toEqual([])
  })
})
