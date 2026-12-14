import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRows, summarize } from '../lib/plan.js'

/**
 * A bundle row shaped like `pluginManager.listBundles()` output.
 * @param {object} overrides - fields to replace.
 * @returns {object} the bundle.
 */
function bundle(overrides) {
  return {
    name: 'demo-plugin',
    version: '1.0.0',
    availability: 'profile',
    installed: true,
    enabled: true,
    official: false,
    removable: true,
    source: 'demo-plugin@1.0.0',
    rows: [],
    overrides: [],
    ...overrides,
  }
}

/**
 * Injected probes; anything not listed answers "no fixture".
 * @param {{registry?: object, github?: object, self?: object}} fixtures - per-name answers.
 * @returns {object} the probes.
 */
function probes(fixtures = {}) {
  return {
    registry: async ({ name }) => fixtures.registry?.[name] ?? { status: 'ok', versions: [] },
    github: async ({ owner, repo }) => fixtures.github?.[owner + '/' + repo] ?? { status: 'failed', reason: 'no fixture' },
    selfRepository: async () => fixtures.self ?? { status: 'failed', reason: 'no fixture' },
  }
}

const OPTIONS = { selfName: 'dsh-plugin-updater', includePrerelease: false }

test('a registry package at its newest published version is current', async () => {
  const { rows, summary } = await buildRows([bundle()], OPTIONS, probes())
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'current')
  assert.equal(rows[0].kind, 'registry')
  assert.equal(rows[0].latest, '1.0.0')
  assert.equal(summary.current, 1)
  assert.equal(summary.update, 0)
})

test('a newer compatible registry version becomes the install target', async () => {
  const { rows } = await buildRows([bundle()], OPTIONS, probes({
    registry: {
      'demo-plugin': { status: 'ok', versions: [{ version: '1.2.0', prerelease: false }] },
    },
  }))
  assert.equal(rows[0].status, 'update')
  assert.equal(rows[0].latest, '1.2.0')
  assert.deepEqual(rows[0].target, { version: '1.2.0', spec: 'demo-plugin@1.2.0' })
})

test('the newest version is skipped when it rejects the running DSH', async () => {
  const incompatible = { name: 'demo-plugin', version: '2.0.0', runtimeVersion: '0.3.0-rc.1', requirements: { 'engines.dsh': '^0.4.0' } }
  const { rows } = await buildRows([bundle()], OPTIONS, probes({
    registry: { 'demo-plugin': { status: 'ok', versions: [{ version: '2.0.0', prerelease: false, incompatible }] } },
  }))
  assert.equal(rows[0].status, 'blocked')
  assert.equal(rows[0].latest, '2.0.0')
  assert.deepEqual(rows[0].blocked.requirements, { 'engines.dsh': '^0.4.0' })
  assert.equal(rows[0].target, undefined)
})

test('a compatible release outranks a newer incompatible one', async () => {
  const incompatible = { name: 'demo-plugin', version: '3.0.0', runtimeVersion: '0.3.0-rc.1', requirements: { 'engines.dsh': '^0.5.0' } }
  const { rows } = await buildRows([bundle()], OPTIONS, probes({
    registry: {
      'demo-plugin': {
        status: 'ok',
        versions: [
          { version: '3.0.0', prerelease: false, incompatible },
          { version: '1.5.0', prerelease: false },
        ],
      },
    },
  }))
  assert.equal(rows[0].status, 'update')
  assert.equal(rows[0].latest, '1.5.0')
})

test('prereleases only count when the scan asks for them', async () => {
  const answer = { status: 'ok', versions: [{ version: '1.1.0-rc.2', prerelease: true }] }
  const steady = await buildRows([bundle()], OPTIONS, probes({ registry: { 'demo-plugin': answer } }))
  assert.equal(steady.rows[0].status, 'current')
  assert.match(steady.rows[0].detail, /1\.1\.0-rc\.2/)

  const edge = await buildRows([bundle()], { ...OPTIONS, includePrerelease: true }, probes({ registry: { 'demo-plugin': answer } }))
  assert.equal(edge.rows[0].status, 'update')
  assert.equal(edge.rows[0].latest, '1.1.0-rc.2')
})

test('deprecated versions are never offered', async () => {
  const { rows } = await buildRows([bundle()], OPTIONS, probes({
    registry: { 'demo-plugin': { status: 'ok', versions: [{ version: '1.3.0', prerelease: false, deprecated: 'broken' }] } },
  }))
  assert.equal(rows[0].status, 'current')
})

test('refused and failed registry answers map to distinct statuses', async () => {
  const notFound = await buildRows([bundle()], OPTIONS, probes({
    registry: { 'demo-plugin': { status: 'refused', problem: 'not-found', reason: 'package not found' } },
  }))
  assert.equal(notFound.rows[0].status, 'notfound')

  const offline = await buildRows([bundle()], OPTIONS, probes({
    registry: { 'demo-plugin': { status: 'failed', reason: 'ECONNRESET' } },
  }))
  assert.equal(offline.rows[0].status, 'failed')
  assert.match(offline.rows[0].reason, /ECONNRESET/)
})

test('a GitHub release newer than the installed version installs its own asset', async () => {
  const source = 'https://github.com/owner/repo/releases/download/v1.7.20/repo-1.7.20.tgz'
  const { rows } = await buildRows([bundle({ name: 'repo', source, version: '1.7.20' })], OPTIONS, probes({
    github: {
      'owner/repo': {
        status: 'ok',
        releases: [
          { tag: 'v1.7.33', prerelease: false, assets: [{ name: 'repo-1.7.33.tgz', url: 'https://example.test/repo-1.7.33.tgz' }] },
          { tag: 'v1.7.32', prerelease: false, assets: [{ name: 'repo-1.7.32.tgz', url: 'https://example.test/repo-1.7.32.tgz' }] },
        ],
      },
    },
  }))
  assert.equal(rows[0].kind, 'github')
  assert.equal(rows[0].status, 'update')
  assert.equal(rows[0].latest, '1.7.33')
  assert.deepEqual(rows[0].target, { version: '1.7.33', spec: 'https://example.test/repo-1.7.33.tgz' })
})

test('a GitHub release without a matching asset is reported, not installed', async () => {
  const source = 'https://github.com/owner/repo/releases/download/v1.0.0/repo-1.0.0.tgz'
  const { rows } = await buildRows([bundle({ name: 'repo', source, version: '1.0.0' })], OPTIONS, probes({
    github: { 'owner/repo': { status: 'ok', releases: [{ tag: 'v2.0.0', prerelease: false, assets: [{ name: 'SHA256SUMS.txt', url: 'u' }] }] } },
  }))
  assert.equal(rows[0].status, 'blocked')
  assert.equal(rows[0].latest, '2.0.0')
})

test('a GitHub repository at the installed release stays current', async () => {
  const source = 'https://github.com/owner/repo/releases/download/v1.0.0/repo-1.0.0.tgz'
  const { rows } = await buildRows([bundle({ name: 'repo', source, version: '1.0.0' })], OPTIONS, probes({
    github: { 'owner/repo': { status: 'ok', releases: [{ tag: 'v1.0.0', prerelease: false, assets: [] }] } },
  }))
  assert.equal(rows[0].status, 'current')
  assert.equal(rows[0].latest, '1.0.0')
})

test('an unreachable GitHub repository reports the failure', async () => {
  const source = 'https://github.com/owner/repo/releases/download/v1.0.0/repo-1.0.0.tgz'
  const { rows } = await buildRows([bundle({ name: 'repo', source, version: '1.0.0' })], OPTIONS, probes({
    github: { 'owner/repo': { status: 'failed', reason: '仓库或发布不存在（404）' } },
  }))
  assert.equal(rows[0].status, 'failed')
  assert.match(rows[0].reason, /404/)
})

test('a local copy of another plugin is reported as unchecked', async () => {
  const { rows } = await buildRows([bundle({ source: 'file:E:\\plugins\\x.tgz' })], OPTIONS, probes())
  assert.equal(rows[0].status, 'local')
  assert.equal(rows[0].kind, 'path')
  assert.match(rows[0].reason, /本地安装/)
})

test('this plugin checks its own repository even when installed from disk', async () => {
  const self = { name: 'dsh-plugin-updater', source: 'link:E:\\dev\\dsh-plugin-updater', version: '0.1.0' }
  const newer = await buildRows([bundle(self)], OPTIONS, probes({ self: { status: 'ok', version: '0.2.0' } }))
  assert.equal(newer.rows[0].self, true)
  assert.equal(newer.rows[0].status, 'manual')
  assert.equal(newer.rows[0].latest, '0.2.0')

  const same = await buildRows([bundle(self)], OPTIONS, probes({ self: { status: 'ok', version: '0.1.0' } }))
  assert.equal(same.rows[0].status, 'current')

  const unreachable = await buildRows([bundle(self)], OPTIONS, probes({
    self: { status: 'failed', reason: '无法读取 GitHub 仓库版本（仓库可能尚未发布）' },
  }))
  assert.equal(unreachable.rows[0].status, 'local')
  assert.match(unreachable.rows[0].reason, /仓库版本/)
})

test('official, git and unknown sources are never offered an automatic update', async () => {
  const { rows } = await buildRows([
    bundle({ name: 'a-official', official: true, source: '@deepseek-ai/a-official@0.3.0-rc.1' }),
    bundle({ name: 'b-git', source: 'github:owner/repo' }),
    bundle({ name: 'c-unknown', source: 'weird:thing' }),
  ], OPTIONS, probes())
  const byStatus = Object.fromEntries(rows.map((row) => [row.name, row.status]))
  assert.equal(byStatus['a-official'], 'managed')
  assert.equal(byStatus['b-git'], 'git')
  assert.equal(byStatus['c-unknown'], 'failed')
})

test('bundles that are not installed profile dependencies are ignored', async () => {
  const { rows } = await buildRows([
    bundle({ name: 'shipped', availability: 'installation', installed: false }),
    bundle({ name: 'missing', availability: 'missing', installed: false }),
    bundle({ name: 'kept' }),
  ], OPTIONS, probes())
  assert.deepEqual(rows.map((row) => row.name), ['kept'])
})

test('incompatible installed versions keep their evidence on the row', async () => {
  const { rows } = await buildRows([bundle({
    name: 'dsh-ops',
    version: '0.5.7',
    source: 'dsh-ops@0.5.7',
    error: { code: 'incompatible-version', incompatible: [{ name: 'dsh-ops', version: '0.5.7', requirements: { 'engines.dsh': '^0.2.0' } }] },
  })], OPTIONS, probes())
  assert.deepEqual(rows[0].incompatible.requirements, { 'engines.dsh': '^0.2.0' })
})

test('rows are ordered by what needs attention first', async () => {
  const { rows } = await buildRows([
    bundle({ name: 'zzz-current', source: 'zzz-current@1.0.0' }),
    bundle({ name: 'aaa-update', source: 'aaa-update@1.0.0' }),
  ], OPTIONS, probes({
    registry: { 'aaa-update': { status: 'ok', versions: [{ version: '1.1.0', prerelease: false }] } },
  }))
  assert.deepEqual(rows.map((row) => row.name), ['aaa-update', 'zzz-current'])
})

test('summarize counts every status', () => {
  const summary = summarize([
    { status: 'update' },
    { status: 'update' },
    { status: 'current' },
    { status: 'managed' },
  ])
  assert.equal(summary.total, 4)
  assert.equal(summary.update, 2)
  assert.equal(summary.current, 1)
  assert.equal(summary.managed, 1)
  assert.equal(summary.failed, 0)
})

test('a probe that throws fails only its own row', async () => {
  const throwing = {
    registry: async () => {
      throw new Error('registry exploded')
    },
    github: async () => ({ status: 'ok', releases: [] }),
    selfRepository: async () => ({ status: 'failed', reason: 'no fixture' }),
  }
  const { rows } = await buildRows([bundle()], OPTIONS, throwing)
  assert.equal(rows[0].status, 'failed')
  assert.match(rows[0].reason, /exploded/)
})