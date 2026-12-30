/** Checks text contrast (WCAG AA), control names, phone touch targets and keyboard use for every login. Read-only.  node e2e/accessibility.mjs [baseUrl] [screenshotFolder] */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const shots = process.argv[3]
const browser = await chromium.launch({ channel: process.env.HP_BROWSER ?? 'msedge' })
const problems = new Set()

/** Runs in the page. Colours are read back through a canvas so any CSS colour format works. */
const audit = (phone) => {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]))
  const back = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break } return layers.reduceRight((u, c) => over(c, u), [255, 255, 255]) }
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
  const out = []
  let texts = 0
  for (const el of document.querySelectorAll('body *')) {
    if (!el.checkVisibility() || el.closest('svg, [disabled], .sr-only') || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
    texts++
    const s = getComputedStyle(el), bg = back(el), fg = over(rgba(s.color), bg)
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05)
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && +s.fontWeight >= 700)
    if (ratio < (large ? 3 : 4.5)) out.push(`contrast ${ratio.toFixed(2)}: "${el.textContent.trim().slice(0, 40)}"`)
  }
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea')) {
    if (!el.checkVisibility()) continue
    const name = el.getAttribute('aria-label') || el.innerText?.trim() || el.title || [...(el.labels ?? [])].map((l) => l.innerText).join('') || el.querySelector('img')?.alt
    if (!name) out.push(`no name: ${el.outerHTML.slice(0, 90)}`)
    const r = el.getBoundingClientRect()
    if (phone && (el.tagName === 'BUTTON' || el.closest('nav[aria-label=Quick]') || el.tagName === 'SELECT') && r.width > 1 && r.height < 40 && !el.closest('th')) out.push(`small target ${Math.round(r.height)}px: ${name}`)
  }
  return { out, texts }
}

async function role(name, paths, width) {
  const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage()
  page.setDefaultTimeout(15_000)
  let texts = 0
  const check = async (where) => {
    await page.waitForFunction(() => !document.querySelector('[data-loading]'))
    await page.waitForTimeout(250) // colour transitions
    const r = await page.evaluate(audit, width < 768)
    texts += r.texts
    r.out.forEach((p) => problems.add(`${width}px ${where}: ${p}`))
  }
  await page.goto(base)
  await page.getByRole('button', { name }).waitFor()
  await check('login')
  if (shots && name === 'PHC Nurse') await page.screenshot({ path: `${shots}/login-${width}.png` })
  await page.getByRole('button', { name }).click()
  await page.locator('#main h1').waitFor()
  for (const path of paths) {
    await page.goto(base + path)
    await page.locator('#main h1').waitFor()
    await check(path)
    const row = page.locator('main table a, main article a').first()
    if (/patients$|tasks$|journeys$|queue$/.test(path) && await row.count()) { await row.click(); await page.waitForURL((u) => !u.pathname.endsWith(path)); await page.locator('#main h1').waitFor(); await check(`${path} record`) }
  }
  if (width >= 1024) { // keyboard: every stop is visible and shows focus; the skip link comes first
    await page.goto(base + paths[0])
    await page.locator('#main h1').waitFor()
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Skip to content')
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      const f = await page.evaluate(() => { const e = document.activeElement, s = getComputedStyle(e); return { ok: e === document.body || (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2), what: e.outerHTML.slice(0, 80) } })
      if (!f.ok) problems.add(`no focus ring: ${f.what}`)
    }
    await page.getByRole('button', { name: /^Account/ }).press('Enter')
    await page.getByRole('menuitem', { name: 'Settings' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /Collapse sidebar|Expand sidebar/ }).press('Enter')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link').first().waitFor()
    await check('collapsed sidebar')
  }
  assert(texts > 200, `${name}: only ${texts} pieces of text were checked`)
  console.log(`ok  ${name}, ${width}px, ${texts} pieces of text`)
}
const ROLES = [
  ['PHC Nurse', ['/nurse', '/nurse/new', '/nurse/patients', '/nurse/history']], ['PHC Medical Officer', ['/doctor', '/doctor/emergencies', '/doctor/patients', '/doctor/referrals', '/doctor/guidelines']],
  ['Echo Doctor / Physician', ['/echo', '/echo/calendar', '/echo/queue', '/echo/patients', '/echo/capacity']], ['ASHA Worker', ['/asha', '/asha/tasks', '/asha/notifications', '/asha/settings']],
  ['Programme Officer / Admin', ['/admin', '/admin/phcs', '/admin/capacity', '/admin/ai-monitoring', '/admin/costs', '/admin/journeys', '/admin/users', '/admin/settings']],
]
try {
  for (const width of [1366, 390]) await Promise.all(ROLES.map(([n, p]) => role(n, p, width)))
} finally { await browser.close() }
assert.deepEqual([...problems], [])
console.log('Contrast, names, touch targets and keyboard focus are fine')
