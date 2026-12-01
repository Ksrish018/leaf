import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { revealSidebar } from './cornerNavigation'

/** Leaf end to end, in fake mode (no models, no network, no keys): every feature on a real note, then the Map */
const main = join(import.meta.dirname, '../out/main/index.js')
const shots = join(import.meta.dirname, '../../docs/screenshots')
mkdirSync(shots, { recursive: true })
const shot = (page: Page, name: string) => page.screenshot({ path: join(shots, `${name}.png`) })

async function recordNote(page: Page): Promise<string> {
  await page.getByTestId('new-note').click()
  await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
  const id = await page.evaluate(async () => (await window.yogurt.nav.current()).slice('/note/'.length))
  // let the fake transcriber say a few lines
  await page.waitForTimeout(6000)
  return id
}
async function stop(page: Page) {
  await page.getByTestId('note-stop').click()
  await expect(page.getByTestId('note-leaf-tab')).toBeVisible({ timeout: 30_000 })
}

test('Leaf: consent card, note features with sources, and the Map', async () => {
  test.setTimeout(240_000)
  const userData = mkdtempSync(join(tmpdir(), 'leaf-e2e-'))
  const app = await electron.launch({ args: [main], env: { ...process.env, YOGURT_FAKE: '1', YOGURT_USER_DATA: userData, YOGURT_FAKE_PLATFORM: 'win32' } })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message, e.stack?.split('\n').slice(0, 4).join(' | ')))
  page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 400)) })
  try {
    await page.setViewportSize({ width: 1280, height: 820 })
    await expect(page.getByTestId('home')).toBeVisible()

    // R12: the consent card shows while recording, copy only
    const first = await recordNote(page)
    await expect(page.getByTestId('leaf-consent')).toBeVisible()
    await shot(page, '01-recording-consent')
    await stop(page)

    // the Leaf tab: summary zoom with sources (R11)
    await page.getByTestId('note-leaf-tab').click()
    await expect(page.getByTestId('leaf-zoom')).toBeVisible()
    await expect(page.getByTestId('leaf-source').first()).toBeVisible()
    await shot(page, '02-summary-zoom')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(300)
    await shot(page, '09-note-dark')
    await page.emulateMedia({ colorScheme: 'light' })

    // a source opens the transcript
    await page.getByTestId('leaf-source').first().click()
    await expect(page.getByTestId('note-transcript-toggle')).toHaveAttribute('aria-selected', 'true')
    await page.getByTestId('note-leaf-tab').click()

    // diagrams: rendered from checked Mermaid, never a broken picture (R9, K7)
    await page.getByTestId('leaf-tab-diagrams').click()
    await expect(page.getByTestId('leaf-diagram').locator('svg')).toBeVisible({ timeout: 20_000 })
    await shot(page, '03-diagram')

    // study: flashcards flip
    await page.getByTestId('leaf-tab-study').click()
    await expect(page.getByTestId('leaf-flashcards')).toBeVisible()
    await shot(page, '04-flashcards')

    // actions + follow-up draft (copy only, R7)
    await page.getByTestId('leaf-tab-actions').click()
    await expect(page.getByTestId('leaf-actions')).toBeVisible()
    await shot(page, '05-actions')

    // focus lens
    await page.getByTestId('leaf-tab-focus').click()
    await expect(page.getByTestId('leaf-focus')).toBeVisible()

    // a second note (from home), then the Map
    await revealSidebar(page)
    await page.getByTestId('nav-home').click()
    await expect(page.getByTestId('home')).toBeVisible()
    const second = await recordNote(page)
    await stop(page)
    expect(second).not.toBe(first)
    await revealSidebar(page)
    await page.getByTestId('nav-map').click()
    await expect(page.getByTestId('leaf-map')).toBeVisible()
    for (let i = 0; i < 2; i++) await page.getByTestId('leaf-map-note').first().getByRole('button', { name: /^Add / }).click()
    await expect(page.getByTestId('leaf-map-card')).toHaveCount(2)
    await page.getByTestId('leaf-make-sense').click()
    await expect(page.getByTestId('leaf-flow')).toBeVisible()
    await expect(page.getByTestId('leaf-flow')).not.toContainText('Reading', { timeout: 30_000 })
    await shot(page, '06-map-flow')
    // monsoon night: the same Map in dark mode
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.waitForTimeout(300)
    await shot(page, '08-map-dark')
    await page.emulateMedia({ colorScheme: 'light' })

    // settings: the AI section
    await page.evaluate(() => window.yogurt.nav.go('/settings'))
    await expect(page.getByTestId('settings-leaf-ai')).toBeVisible()
    await shot(page, '07-settings-ai')
  } finally {
    await app.close()
  }
})
