/** Every login can open a patient's journey. Read-only.  node e2e/timeline.mjs [baseUrl] [screenshotFolder] */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const shots = process.argv[3]
const browser = await chromium.launch({ channel: process.env.HP_BROWSER ?? 'msedge' })
const problems = []

async function check(role, path, width) {
  const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => problems.push(`${role}: ${e.message}`))
  await page.goto(base)
  await page.getByRole('button', { name: role }).click()
  await page.locator('#main h1').waitFor()
  await page.goto(base + path)
  await page.locator(path.startsWith('/asha') ? 'main a[href*="/asha/tasks/"]' : 'main table a').first().click()
  await page.getByText(/Patient journey: HP-/).first().waitFor()
  const strip = page.getByRole('list', { name: 'Patient journey' }).first()
  assert.equal(await strip.getByRole('listitem').count(), 9, `${role} sees nine stages`)
  await strip.getByText('Registration').waitFor()
  await page.getByText(/All recorded steps/).first().click()
  await page.getByText('Patient visit at PHC').first().waitFor()
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (extra > 0) problems.push(`${role} ${width}px scrolls sideways by ${extra}px`)
  if (shots) await page.screenshot({ path: `${shots}/timeline-${path.split('/')[1]}-${width}.png`, fullPage: true })
  console.log(`ok  ${role}, ${width}px`)
}
try {
  for (const width of [1366, 390]) {
    await Promise.all([['PHC Nurse', '/nurse/patients'], ['PHC Medical Officer', '/doctor/patients'], ['Echo Doctor / Physician', '/echo/patients'],
      ['ASHA Worker', '/asha/patients'], ['Programme Officer / Admin', '/admin/journeys']].map(([role, path]) => check(role, path, width)))
  }
} finally { await browser.close() }
assert.deepEqual(problems, [])
