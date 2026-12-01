import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { MARK, MARK_FIT } from '../src/shared/logo'
import { Logo, Wordmark } from '../src/renderer/src/components/Logo'

/** Leaf's peepal-leaf mark (docs/brand/leaf-logo.svg): the app, the packaging and the brand file draw the same leaf. */
const LEAF = 'M50 22 C44 13 30 11 19 17 C7 24 5 40 10 53 C15 67 28 78 38 88 C44 94 48 101 50 113 C52 101 56 94 62 88 C72 78 85 67 90 53 C95 40 93 24 81 17 C70 11 56 13 50 22 Z'
const DROP = 'M50 114.5 C47.8 118 47 119.6 47 120.6 A3 3 0 0 0 53 120.6 C53 119.6 52.2 118 50 114.5 Z'
const file = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', ...p), 'utf8')
const paths = (text: string) => [...text.matchAll(/ d="([^"]+)"/g)].map(m => m[1])

it('draws the same peepal leaf in the app, the packaging and the brand file', () => {
  expect(MARK.startsWith(LEAF)).toBe(true)
  expect(MARK).toContain(DROP)
  for (const svg of [file('build/logo.svg'), file('build/icon.svg'), file('../docs/brand/leaf-logo.svg')]) {
    expect(paths(svg)).toContain(LEAF)
  }
  const lockup = renderToStaticMarkup(createElement(Wordmark, { height: 22 }))
  expect(paths(lockup)).toEqual([MARK])
  expect(lockup).toContain('>Leaf</text>')
})

it('keeps the small mark inside its square', () => {
  const corner = renderToStaticMarkup(createElement(Logo, { size: 18, className: 'corner-brand' }))
  expect(paths(corner)).toEqual([MARK])
  expect(corner).toContain('width="18" height="18"')
  expect(corner).toContain('fill="currentColor"')
  expect(corner).toContain(MARK_FIT)
  // the 100 × 124 leaf, scaled and moved by MARK_FIT, stays within 0–100 both ways, centred across
  const [, dx, dy, k] = MARK_FIT.match(/translate\(([^ ]+) ([^)]+)\) scale\(([^)]+)\)/)!.map(Number)
  expect(dx).toBeGreaterThanOrEqual(0)
  expect(dy).toBeGreaterThanOrEqual(0)
  expect(dy + 124 * k).toBeLessThanOrEqual(100)
  expect(dx + 50 * k).toBeCloseTo(50, 0)
})
