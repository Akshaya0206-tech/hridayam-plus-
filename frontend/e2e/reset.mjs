/** Rebuilds the demo data through the API (development only). node e2e/reset.mjs [apiUrl] */
const api = `${process.argv[2] ?? 'http://127.0.0.1:8000'}/api/v1`
const post = async (path, body, token) => {
  const r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body ?? {}) })
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
  return r.json()
}
const login = await post('/auth/login', { identifier: 'admin@hridayam.demo', password: process.env.HP_DEMO_PASSWORD ?? 'Hridayam@123' })
await post('/dev/reset-demo-data', {}, login.access_token)
console.log('Demo data reset')
