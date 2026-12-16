import type { operations, components } from './api'

type Sale = operations['postSales']
type Body = Sale['requestBody']['content']['application/json']
type Success = Sale['responses'][200]['content']['application/json']
type Failure = components['schemas']['ErrorResponse']

export function prepareSale(body: Body, token: string, key: string) {
  return {
    url: '/api/v1/sales',
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      'X-Vendora-Client': 'web'
    },
    body: JSON.stringify(body)
  } as const
}

export type SaleResponse = Success | Failure
