import express from 'express'
import { randomUUID } from 'node:crypto'
import type { components } from '@supplier/contracts'

export const app = express()
app.disable('x-powered-by')
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'supplier-api' })
})

export const api = express.Router()
app.use('/api/v1', express.json({ limit: '128kb' }), api)
// Add the authenticated product and stock routes to api as you implement P0.
app.use((_req, res) => {
  const body: components['schemas']['ErrorResponse'] = {
    error: { code: 'NOT_FOUND', message: 'المسار غير موجود', requestId: randomUUID() }
  }
  res.status(404).json(body)
})
