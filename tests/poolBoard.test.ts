import assert from 'node:assert/strict'
import test from 'node:test'
import { poolPlayerLabel } from '../src/poolBoard.ts'

test('public standings use ordinary player names', () => {
  assert.equal(poolPlayerLabel('DANNY'), 'Danny')
  assert.equal(poolPlayerLabel('BILL E'), 'Bill E')
  assert.equal(poolPlayerLabel('DAVE K'), 'Dave K')
})
