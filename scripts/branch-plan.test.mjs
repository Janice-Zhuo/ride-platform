import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptanceCase, plannedBranches } from './branch-plan.mjs'

test('all planned task branches have a valid name and a verification case', () => {
  const branches = plannedBranches()
  assert.equal(branches.length, 33)
  for (const branch of branches) {
    assert.match(branch, /^(docs|ci|feat|infra|test)\/[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.ok(acceptanceCase(branch).trim())
  }
  assert.match(acceptanceCase('test/api-acceptance-audit'), /30 个/)
  assert.match(acceptanceCase('feat/ride-carpool'), /两单上限/)
  assert.match(acceptanceCase('infra/mysql-ha'), /自动接管/)
})

test('unknown branches and the protected base branch are rejected', () => {
  for (const branch of ['main', 'feat/carpool', 'unknown', '']) {
    assert.throws(() => acceptanceCase(branch), /分支未登记/)
  }
})
