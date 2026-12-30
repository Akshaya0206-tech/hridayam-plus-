/** Submits the Programme Officer forms and starts a new screening. Changes demo data.  node e2e/forms.mjs [baseUrl] [screenshotFolder] */
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const shots = process.argv[3]
const browser = await chromium.launch({ channel: process.env.HP_BROWSER ?? 'msedge' })
const problems = []
const id = Date.now().toString().slice(-6)

async function signIn(role) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 800 } })).newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  await page.goto(base)
  await page.getByRole('button', { name: role }).click()
  await page.locator('#main h1').waitFor()
  return page
}
async function step(page, name, run) {
  if (process.env.HP_ONLY && !name.includes(process.env.HP_ONLY)) return
  try { await run(); console.log(`ok  ${name}`) } catch (e) {
    if (shots) await page.screenshot({ path: `${shots}/form-failure.png`, fullPage: true })
    throw new Error(`${name}: ${e.message}`)
  }
}

try {
  const p = await signIn('Programme Officer / Admin')
  const dialog = p.getByRole('dialog')
  const go = (path) => p.goto(`${base}/admin/${path}`)
  await step(p, 'register and link a PHC', async () => {
    await go('phcs')
    await p.getByRole('button', { name: 'Register PHC' }).click()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await dialog.getByText('Enter a name').waitFor()
    await dialog.getByLabel(/^Name/).fill(`PHC Test ${id}`)
    await dialog.getByLabel(/Facility code/).fill(`T-${id}`)
    await dialog.getByLabel(/District/).selectOption({ index: 1 })
    await dialog.getByRole('button', { name: 'Save' }).click()
    const row = p.getByRole('row', { name: new RegExp(`PHC Test ${id}`) })
    await row.getByText('None linked').waitFor()
    await row.getByRole('button', { name: /More actions/ }).click()
    await p.getByRole('menuitem', { name: 'Echo links' }).click()
    await dialog.getByLabel(/First choice/).selectOption({ index: 1 })
    await dialog.getByRole('button', { name: 'Save' }).click()
    await row.getByText('None linked').waitFor({ state: 'detached' })
  })
  await step(p, 'pause AI with a reason', async () => {
    const row = p.getByRole('row', { name: new RegExp(`PHC Test ${id}`) })
    await row.getByRole('button', { name: /More actions/ }).click()
    await p.getByRole('menuitem', { name: 'Pause AI' }).click()
    assert(await dialog.getByRole('button', { name: 'Pause AI screening' }).isDisabled())
    await dialog.getByLabel(/Reason/).fill('Quality check')
    await dialog.getByRole('button', { name: 'Pause AI screening' }).click()
    await row.getByText('Paused').waitFor()
  })
  await step(p, 'edit an Echo service', async () => {
    await go('echo-facilities')
    await p.getByRole('row', { name: /CHC Alampatti/ }).getByRole('button', { name: /Echo service/ }).click()
    await dialog.getByLabel(/Slots per day/).fill('5')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await p.getByText('5 a day, 30 min').waitFor()
  })
  await step(p, 'save capacity rules', async () => {
    await go('capacity')
    await p.getByRole('button', { name: 'Capacity rules' }).click()
    await p.getByLabel(/Maximum extra/).fill('99')
    assert(await p.getByRole('button', { name: 'Save rules' }).isDisabled())
    await p.getByLabel(/Maximum extra/).fill('4')
    await p.getByRole('button', { name: 'Save rules' }).click()
    await p.getByText('Capacity rules saved').waitFor()
  })
  await step(p, 'add a staff account', async () => {
    await go('users')
    await p.getByRole('button', { name: 'Add staff account' }).click()
    await dialog.getByLabel(/^Name/).fill('Test Nurse')
    await dialog.getByLabel(/Email/).fill(`nurse${id}@staff.hridayam.demo`)
    await dialog.getByLabel(/Staff ID/).fill(`N-${id}`)
    await dialog.getByLabel(/Role/).selectOption('nurse')
    await dialog.getByLabel(/^Facility/).selectOption({ index: 1 })
    await dialog.getByLabel(/First password/).fill(crypto.randomUUID())
    await dialog.getByRole('button', { name: 'Save' }).click()
    await p.getByPlaceholder(/Search by name/).fill(`N-${id}`)
    await p.getByRole('row', { name: /Test Nurse/ }).waitFor()
  })
  await step(p, 'download a report', async () => {
    await go('reports')
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Download CSV' }).first().click()])
    assert.equal(file.suggestedFilename(), 'screening-by-phc.csv')
  })
  await step(p, 'filter the overview', async () => {
    await go('')
    await p.getByRole('button', { name: /More filters/ }).click()
    await p.getByLabel('Gender').selectOption('other')
    await p.getByLabel('Age group').selectOption('18-39')
    await p.waitForLoadState('networkidle')
    assert.equal(await p.locator('main [role=alert]').count(), 0)
  })
  const n = await signIn('PHC Nurse')
  await step(n, 'red flag stops a new screening', async () => {
    await n.goto(`${base}/nurse/new`)
    await n.getByLabel(/Full name/).fill('Test Patient')
    await n.getByLabel(/^Age/).fill('61')
    await n.getByLabel(/Gender/).selectOption('female')
    await n.locator('main input[type=checkbox]').first().check()
    await n.getByLabel(/Name of area/).fill('Lake View Colony')
    await n.getByLabel(/^PHC/).selectOption({ label: 'PHC Arasur' })
    if (shots) await n.screenshot({ path: `${shots}/form-new.png`, fullPage: true })
    await n.locator('main form button[type=submit]').click()
    await n.waitForURL(/\/nurse\/(?!new)/)
    await n.getByText('What has been recorded so far').click()
    await n.getByText('Lake View Colony').waitFor()
    await n.getByText('PHC Arasur').first().waitFor()
    await n.getByLabel('Diabetes').check()
    await n.getByRole('button', { name: 'Continue' }).click()
    await n.getByLabel(/Breathlessness during activity/).check()
    assert(await n.getByRole('button', { name: 'Continue' }).isDisabled(), 'the emergency check must be answered')
    await n.getByLabel(/loss of consciousness/).check()
    if (shots) await n.screenshot({ path: `${shots}/form-redflag.png`, fullPage: true })
    await n.getByRole('button', { name: 'Alert Medical Officer' }).click()
    await n.getByText('Urgent clinical assessment').first().waitFor()
  })
} finally {
  await browser.close()
}
assert.deepEqual(problems, [])
console.log('All forms work')
