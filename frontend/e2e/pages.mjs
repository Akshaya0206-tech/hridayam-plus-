/**
 * Opens every navigation item for every role at desktop and phone width. Checks for errors and
 * sideways scrolling, then checks languages and a true offline reload. Read-only.
 *   node e2e/pages.mjs [baseUrl] [screenshotFolder]
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const shots = process.argv[3]
if (shots) mkdirSync(shots, { recursive: true })
const browser = await chromium.launch({ channel: process.env.HP_BROWSER ?? 'msedge' })
const problems = []
const settled = async (p) => { await p.locator('#main h1').waitFor(); await p.waitForFunction(() => !document.querySelector('main [data-loading]')) }

async function open(role, width) {
  const context = await browser.newContext({ viewport: { width, height: 800 } })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  const where = () => `${role} ${width}px ${new URL(page.url()).pathname}`
  page.on('pageerror', (e) => problems.push(`${where()}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && !page.expectOffline && problems.push(`${where()}: ${m.text()}`))
  await page.goto(base)
  await page.getByRole('button', { name: role }).click()
  await settled(page)
  return { context, page, where }
}

async function walk(role, width) {
  const { context, page, where } = await open(role, width)
  const hrefs = await page.locator('nav[aria-label=Main] a').evaluateAll((all) => all.map((a) => a.getAttribute('href')))
  let count = 0
  const check = async (href) => {
    count++
    await page.waitForURL(`**${href}`)
    await settled(page)
    if (await page.locator('main').getByRole('button', { name: 'Try again' }).count()) problems.push(`${where()}: shows an error`)
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (extra > 0) problems.push(`${where()}: scrolls sideways by ${extra}px`)
    if (shots) await page.screenshot({ path: `${shots}/${width}${href.replaceAll('/', '-')}.png` })
  }
  const quick = width < 768 && role === 'ASHA Worker' // phones use the bottom bar for this role
  for (const href of hrefs) {
    if (width < 1024 && !quick) await page.getByRole('button', { name: 'Open menu' }).click()
    await page.locator(`nav[aria-label=${quick ? 'Quick' : 'Main'}] a[href="${href}"]`).click()
    await check(href)
    const tabs = await page.locator('nav[aria-label=Section] a').evaluateAll((all) => all.map((a) => a.getAttribute('href')))
    for (const tab of tabs.slice(1)) {
      await page.locator(`nav[aria-label=Section] a[href="${tab}"]`).click()
      await check(tab)
    }
  }
  assert(count >= hrefs.length && hrefs.length >= 4, `${role} ${width}px: only ${count} pages opened`)
  console.log(`ok  ${role}, ${width}px, ${count} pages`)
  await context.close()
}

async function languages() {
  const { context, page } = await open('ASHA Worker', 390)
  await page.goto(`${base}/asha/settings`)
  for (const code of ['ta', 'hi', 'te']) {
    await page.locator('main select').first().selectOption(code)
    await page.waitForFunction((c) => document.documentElement.lang === c, code)
    const nav = await page.locator('nav[aria-label=Quick]').innerText()
    assert(!/[A-Za-z]{3}/.test(nav), `${code} menu still has English: ${nav}`)
    if (shots) await page.screenshot({ path: `${shots}/language-${code}.png` })
  }
  await page.locator('main select').first().selectOption('en')
  console.log('ok  Tamil, Hindi and Telugu')
  await context.close()
}

async function offline() {
  const { context, page } = await open('ASHA Worker', 390)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(500)
  page.expectOffline = true
  await context.setOffline(true)
  await page.reload()
  await page.getByText('Pending follow-ups').first().waitFor()
  await page.locator('main a[href*="/asha/"]').first().waitFor()
  await page.getByRole('button', { name: /Offline/ }).waitFor()
  if (shots) await page.screenshot({ path: `${shots}/offline-reload.png` })
  console.log('ok  reload without a network')
  await context.close()
}

const ROLES = ['PHC Nurse', 'PHC Medical Officer', 'Echo Doctor / Physician', 'ASHA Worker', 'Programme Officer / Admin']
try {
  await Promise.all([1366, 820, 390].map(async (w) => { for (const r of ROLES) await walk(r, w) }).concat(languages(), offline()))
} finally {
  await browser.close()
}
assert.deepEqual(problems, [])
console.log('All pages open without errors')
