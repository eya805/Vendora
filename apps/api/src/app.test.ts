import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from './app.js'

test('health and missing route', async (t) => {
  const server = app.listen(0, '127.0.0.1')
  t.after(() => { server.close() })
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const url = 'http://127.0.0.1:' + addr.port
  const health = await fetch(url + '/health')
  assert.equal(health.status, 200)
  assert.equal((await health.json()).status, 'ok')
  const missing = await fetch(url + '/api/v1/example-missing-route')
  assert.equal(missing.status, 404)
  assert.equal((await missing.json()).error.code, 'NOT_FOUND')
})
