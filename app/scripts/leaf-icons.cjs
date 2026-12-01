// Renders Leaf's peepal-leaf icons (app tile, tray, recording) from the brand SVG paths, at the exact sizes the
// packaged app uses. Run from app/: npx electron scripts/leaf-icons.cjs
// Uses Electron's own renderer, so no image tools are needed. Writes into build/ and resources/.
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

const LEAF = 'M50 22 C44 13 30 11 19 17 C7 24 5 40 10 53 C15 67 28 78 38 88 C44 94 48 101 50 113 C52 101 56 94 62 88 C72 78 85 67 90 53 C95 40 93 24 81 17 C70 11 56 13 50 22 Z'
const STEM = 'M50 22 C50 14 52 8 57 3'
const MIDRIB = 'M50 22 C50 48 50 80 50 108'
const VEINS = MIDRIB + ' M50 32 C42 28 30 27 20 31 M50 32 C58 28 70 27 80 31 M50 44 C41 41 28 42 17 47 M50 44 C59 41 72 42 83 47 M50 57 C42 55 31 58 22 64 M50 57 C58 55 69 58 78 64 M50 70 C44 69 37 73 31 79 M50 70 C56 69 63 73 69 79'
const DROP = 'M50 114.5 C47.8 118 47 119.6 47 120.6 A3 3 0 0 0 53 120.6 C53 119.6 52.2 118 50 114.5 Z'

/** the leaf in a 100 × 124 box, placed in a square of side s */
function leaf(s, { fill, vein, drop, detail }) {
  const h = s * 0.86, w = h * 100 / 124, x = (s - w) / 2, y = (s - h) / 2, k = h / 124
  const veinWidth = detail ? 1.4 : 3.2
  return `<g transform="translate(${x} ${y}) scale(${k})">
    <path d="${STEM}" stroke="${fill}" stroke-width="${detail ? 2.6 : 5}" fill="none" stroke-linecap="round"/>
    <path d="${LEAF}" fill="${fill}"/>
    ${vein ? `<path d="${detail ? VEINS : MIDRIB}" stroke="${vein}" stroke-width="${veinWidth}" fill="none" stroke-linecap="round"/>` : ''}
    ${drop ? `<path d="${DROP}" fill="${drop}"/>` : ''}
  </g>`
}
const svg = (s, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${body}</svg>`
/** the app tile: parchment leaf on leaf green */
const tile = (s) => svg(s, `<rect x="${s * 0.04}" y="${s * 0.04}" width="${s * 0.92}" height="${s * 0.92}" rx="${s * 0.22}" fill="#2F6B4F"/>` +
  `<g transform="translate(${s * 0.12} ${s * 0.12}) scale(0.76)">${leaf(s, { fill: '#F3EBD8', vein: '#2F6B4F', drop: s >= 48 ? '#E9D3A1' : null, detail: s >= 64 })}</g>`)
/** a tray icon: the leaf alone, with a seal dot while recording */
const tray = (s, color, recording, dot) => svg(s, leaf(s, { fill: color, vein: null, drop: null, detail: false }) +
  (recording ? `<circle cx="${s * 0.76}" cy="${s * 0.76}" r="${s * 0.2}" fill="${dot}" stroke="${color === '#000000' ? '#fff' : 'none'}"/>` : ''))
/** the Mac menu bar's template image: black on transparent; the system colours it */
const template = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g transform="translate(${(w - h) / 2} 0)">${leaf(h, { fill: '#000000', vein: null, drop: null, detail: false })}</g></svg>`

const jobs = []
for (const s of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) jobs.push([`build/icons/${s}x${s}.png`, s, s, tile(s)])
jobs.push(['build/icon.png', 1024, 1024, tile(1024)])
for (const [suffix, k] of [['', 1], ['@2x', 2]]) {
  const s = 16 * k
  jobs.push([`resources/tray-color${suffix}.png`, s, s, tray(s, '#2F6B4F', false)])
  jobs.push([`resources/tray-color-dark${suffix}.png`, s, s, tray(s, '#9CC7A6', false)])
  jobs.push([`resources/tray-recording${suffix}.png`, s, s, tray(s, '#2F6B4F', true, '#B5462F')])
  jobs.push([`resources/tray-recording-dark${suffix}.png`, s, s, tray(s, '#9CC7A6', true, '#E07A62')])
  jobs.push([`resources/tray${suffix}.png`, 22 * k, 22 * k, template(22 * k, 22 * k)])
  jobs.push([`resources/tray-titled${suffix}.png`, 23 * k, 22 * k, template(23 * k, 22 * k)])
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1100, height: 1100, transparent: true, frame: false, webPreferences: { offscreen: true } })
  win.webContents.setFrameRate(1)
  for (const [out, w, h, markup] of jobs) {
    const html = `<!doctype html><html><body style="margin:0;background:transparent">${markup}</body></html>`
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    await new Promise((r) => setTimeout(r, 60))
    let img = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h })
    const size = img.getSize()
    if (size.width !== w || size.height !== h) img = img.resize({ width: w, height: h, quality: 'best' })
    writeFileSync(join(__dirname, '..', out), img.toPNG())
    console.log('wrote', out, `${w}x${h}`)
  }
  // the vector sources, for anything that takes SVG
  writeFileSync(join(__dirname, '..', 'build/icon.svg'), tile(1024))
  writeFileSync(join(__dirname, '..', 'build/logo.svg'), svg(124, leaf(124, { fill: '#2F6B4F', vein: '#F3EBD8', drop: '#5E7480', detail: true })))
  app.quit()
})
