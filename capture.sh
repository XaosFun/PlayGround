#!/usr/bin/env bash
set -euo pipefail

: "${CAPTURE_URL:?Set CAPTURE_URL to the exact preview URL}"
: "${CAPTURE_DIR:?Set CAPTURE_DIR outside the project for capture evidence}"
: "${PROJECT_DIR:=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
export PROJECT_DIR
command -v node >/dev/null
/usr/bin/time -p mkdir -p "$CAPTURE_DIR"
export CAPTURE_STRICT=1
/usr/bin/time -p node --input-type=module <<'NODE'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { performance } from 'node:perf_hooks'

const started = performance.now()
const timing = (label, from) => console.log(`[timing] ${label}: real ${((performance.now() - from) / 1000).toFixed(2)}s`)
const fail = (message, code = 1) => Object.assign(new Error(message), { exitCode: code })
const url = process.env.CAPTURE_URL
const output = resolve(process.env.CAPTURE_DIR)
const project = resolve(process.env.PROJECT_DIR)
let browser
try {
  const parsed = new URL(url)
  if (!['http:', 'https:'].includes(parsed.protocol)) throw fail('CAPTURE_URL must use HTTP or HTTPS.')
  if (output === project || output.startsWith(project + '/')) throw fail('CAPTURE_DIR must be outside PROJECT_DIR.')
  const runtime = join(process.env.HOME, '.local/share/omgithub-playwright')
  const require = createRequire(join(runtime, 'package.json'))
  const { chromium } = require('playwright')
  const config = JSON.parse(readFileSync(join(runtime, process.platform === 'darwin' ? 'metal.json' : 'linux.json'), 'utf8'))
  if (process.platform === 'linux') process.env.DISPLAY ||= ':' + readFileSync(join(runtime, 'display'), 'utf8').trim()
  mkdirSync(output, { recursive: true })

  let phase = performance.now()
  try { browser = await chromium.launch({ ...config.browser.launchOptions, timeout: 30000 }) }
  catch (error) { throw fail(`Browser launch failed: ${error.message}`, 75) }
  timing('browser launch', phase)

  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    phase = performance.now()
    let page
    try { page = await browser.newPage({ viewport: { width, height } }) }
    catch (error) { throw fail(`Could not create ${name} page: ${error.message}`, 75) }
    page.setDefaultTimeout(20000)
    const defects = []
    page.on('pageerror', error => defects.push(`JavaScript error: ${error.message}`))
    page.on('response', response => {
      try {
        if (response.status() >= 400 && new URL(response.url()).origin === parsed.origin) defects.push(`HTTP ${response.status()} for ${response.url()}`)
      } catch {}
    })
    let response
    try { response = await page.goto(url, { waitUntil: 'load', timeout: 45000 }) }
    catch (error) { throw fail(`Navigation to ${url} failed: ${error.message}`, 75) }
    timing(`${name} navigation`, phase)
    if (!response) throw fail(`${name} navigation returned no HTTP response.`, 75)
    if (!response.ok()) throw fail(`${name} preview returned HTTP ${response.status()}.`)

    phase = performance.now()
    try {
      await page.waitForFunction(() => document.readyState === 'complete' && document.body && document.body.getBoundingClientRect().height > 0 && document.body.innerText.trim().length > 0, { timeout: 15000 })
      await page.waitForFunction(() => document.fonts.status === 'loaded', { timeout: 15000 })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    } catch (error) { throw fail(`${name} page did not render visible content: ${error.message}`) }
    timing(`${name} rendered-content wait`, phase)
    if (defects.length) throw fail(`${name} rendering defects: ${defects.join('; ')}`)

    phase = performance.now()
    try { await page.screenshot({ path: join(output, `final-${name}.png`), timeout: 30000 }) }
    catch (error) { throw fail(`${name} screenshot failed: ${error.message}`, 75) }
    timing(`${name} screenshot`, phase)
    await page.close()
  }
  timing('complete capture', started)
} catch (error) {
  console.error(error)
  process.exitCode = error.exitCode || 1
} finally {
  if (browser) {
    const phase = performance.now()
    try { await browser.close(); timing('browser close', phase) }
    catch (error) { console.error(`Browser cleanup failed: ${error.message}`); process.exitCode ||= 75 }
  }
}
NODE
