/**
 * Drives the real UI: Lakshmi's journey through all five logins.
 * Needs freshly reset demo data, the API, and a running frontend. Uses the installed Edge or Chrome.
 *   node e2e/journey.mjs [baseUrl] [screenshotFolder]
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:4173'
const shots = process.argv[3]
if (shots) mkdirSync(shots, { recursive: true })

const browser = await chromium.launch({ channel: process.env.HP_BROWSER ?? 'msedge' })
const problems = []

async function as(role, run, viewport = { width: 1366, height: 768 }) {
  if (process.env.HP_ONLY && !role.includes(process.env.HP_ONLY)) return
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => problems.push(`${role}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && problems.push(`${role}: ${m.text()}`))
  page.shot = async (name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) } }
  try {
    await page.goto(base)
    await page.getByRole('button', { name: role }).waitFor()
    if (role === 'PHC Nurse') await page.shot('login')
    await page.getByRole('button', { name: role }).click()
    await page.locator('#main h1').waitFor()
    await run(page)
    console.log(`ok  ${role}`)
  } catch (e) {
    await page.shot('failure')
    throw e
  } finally {
    await context.close()
  }
}

try {
  await as('PHC Nurse', async (p) => {
    await p.getByRole('button', { name: /^To do \(\d+\)/ }).waitFor()
    await p.shot('nurse-overview')
    await p.getByRole('row', { name: /Lakshmi/ }).getByRole('link', { name: 'Add ECG' }).click()
    await p.getByText('Eligible for screening').waitFor()
    await p.shot('nurse-ecg-step')
    await p.getByLabel('Demonstration ECG').selectOption('flagged_a')
    await p.getByRole('button', { name: 'Use this ECG' }).click()
    await p.getByRole('img', { name: /ECG waveform/ }).waitFor()
    assert.equal(await p.getByText('Flagged: possible low-EF pattern').count(), 0, 'the nurse must not see the flag')
    const send = p.getByRole('button', { name: 'Send to doctor' })
    await p.getByRole('radio', { name: /Priya Raghavan/ }).waitFor()
    assert(await send.isDisabled(), 'a doctor must be chosen')
    await p.getByRole('radio', { name: /Arvind Raman/ }).check()
    await p.shot('nurse-submit')
    await send.click()
    await p.getByText('With Dr. Arvind Raman').waitFor()
  })

  await as('PHC Medical Officer', async (p) => {
    await p.getByRole('button', { name: /^To do \(\d+\)/ }).waitFor()
    await p.getByRole('row', { name: /Lakshmi/ }).waitFor()
    await p.shot('doctor-overview')
    await p.getByRole('row', { name: /Lakshmi/ }).getByRole('link', { name: 'Review ECG' }).click()
    await p.getByText('Your next step: decide').waitFor()
    await p.getByText('Flagged: possible low-EF pattern').waitFor()
    await p.getByRole('img', { name: /ECG waveform/ }).waitFor()
    await p.getByRole('radio', { name: /Continue normal clinical pathway/ }).check()
    assert(await p.getByRole('button', { name: 'Record decision' }).isDisabled(), 'override needs a reason')
    await p.getByRole('radio', { name: /Approve Echo referral/ }).check()
    assert.equal(await p.getByLabel(/Referral priority/).inputValue(), 'P2')
    await p.shot('doctor-review')
    await p.getByRole('button', { name: 'Approve referral' }).click()
    await p.getByRole('button', { name: 'Book Echo' }).click()
    await p.getByRole('button', { name: /^\d+:\d\d/ }).first().click()
    await p.shot('doctor-booking')
    await p.getByRole('button', { name: 'Confirm booking' }).click()
    await p.getByRole('button', { name: 'Reschedule' }).waitFor()
    await p.getByText('ASHA follow-up', { exact: true }).waitFor()
  })

  await as('ASHA Worker', async (p) => {
    await p.getByText('Lakshmi').first().waitFor()
    await p.shot('asha-home')
    await p.getByRole('link', { name: /Lakshmi/ }).first().click()
    await p.getByText('Message preview').waitFor()
    await p.shot('asha-task')
    await p.getByRole('button', { name: 'Reminder delivered' }).click()
    await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await p.getByText('Your updates').waitFor()

    // Offline: the update is queued, shown as waiting, then sent once on reconnection.
    await p.getByRole('button', { name: /Online/ }).click()
    await p.getByLabel(/Work offline/).check()
    await p.getByRole('button', { name: 'Close', exact: true }).click()
    await p.getByRole('button', { name: 'Patient contacted' }).click()
    await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await p.getByRole('note').filter({ hasText: 'Waiting to sync' }).waitFor()
    await p.shot('asha-offline')
    await p.getByRole('button', { name: /Offline/ }).click()
    await p.getByLabel(/Work offline/).uncheck()
    await p.getByText('Everything is saved on the server.').waitFor()
    await p.getByRole('button', { name: 'Close', exact: true }).click()
    await p.getByText('Recorded offline').waitFor()
  }, { width: 390, height: 844 })

  await as('Echo Doctor / Physician', async (p) => {
    await p.getByText('Patients to examine').waitFor()
    await p.shot('echo-overview')
    await p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Appointment Calendar' }).click()
    await p.getByText(/booked, \d+ free/).waitFor()
    await p.shot('echo-calendar')
    await p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
    await p.getByRole('row', { name: /Lakshmi/ }).getByRole('link', { name: 'Enter result' }).click()
    await p.getByLabel(/Measured EF/).fill('35')
    await p.getByLabel(/Clinical findings/).fill('Reduced left ventricular pumping function')
    await p.getByLabel(/Your interpretation/).selectOption('low_ef')
    await p.getByLabel(/I examined this patient/).check()
    await p.shot('echo-result')
    await p.getByRole('button', { name: 'Finalise and send' }).click()
    await p.getByRole('heading', { name: 'Echo result' }).waitFor()
  })

  await as('PHC Medical Officer', async (p) => {
    await p.getByRole('row', { name: /Lakshmi/ }).getByRole('link', { name: 'See Echo result' }).click()
    await p.getByText('35%').waitFor()
    await p.getByLabel('Yes, started').check()
    await p.getByLabel(/Plan or next action/).fill('Treatment started. Review in one week.')
    await p.shot('doctor-result')
    await p.getByRole('button', { name: 'Save plan' }).click()
    await p.getByText('Treatment started', { exact: true }).first().waitFor()
    await p.getByText('The ASHA follow-up is still open').waitFor()
  })

  await as('ASHA Worker', async (p) => {
    await p.getByRole('link', { name: /Lakshmi/ }).first().click()
    await p.getByRole('button', { name: 'Follow-up complete' }).click()
    await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await p.getByText('Completed').first().waitFor()
  }, { width: 390, height: 844 })

  await as('PHC Medical Officer', async (p) => {
    await p.getByLabel(/Notifications, /).click()
    await p.getByText('Follow-up completed: HP-0412').click()
    await p.getByRole('button', { name: 'Close journey' }).click()
    await p.getByRole('button', { name: 'Close for good' }).click()
    await p.getByText('Patient journey closed').first().waitFor()
    await p.shot('doctor-closed')
  })

  await as('Programme Officer / Admin', async (p) => {
    for (const page of ['', 'phcs', 'echo-facilities', 'districts', 'capacity', 'screening', 'referrals', 'ai-monitoring', 'costs', 'journeys', 'users', 'reports', 'audit', 'settings']) {
      const [name, href] = [page || 'overview', `/admin/${page}`]
      await p.goto(base + href)
      await p.locator('#main h1').waitFor()
      await p.waitForFunction(() => !document.querySelector('main [data-loading]'))
      assert.equal(await p.locator('main [role=alert]').count(), 0, `${name} shows an error`)
      await p.shot(`admin-${name}`)
    }
    await p.goto(`${base}/admin/capacity`)
    await p.getByRole('button', { name: 'Planning simulator' }).click()
    await p.getByText('1,672').waitFor()
    await p.getByLabel('Echo appointments per day').fill('1000')
    await p.getByText('672', { exact: true }).waitFor()
    await p.shot('admin-simulator')
  })
} finally {
  await browser.close()
}
assert.deepEqual(problems, [], 'browser console errors')
console.log('Journey complete with no browser errors')
