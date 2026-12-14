import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSource, pickAsset, versionFromAsset } from '../lib/sources.js'
import { parseRepository } from '../lib/probes.js'

test('parseSource reads a registry spec', () => {
  assert.deepEqual(parseSource('dsh-context@0.95.0'), { kind: 'registry', name: 'dsh-context', version: '0.95.0' })
  assert.deepEqual(parseSource('@scope/name@1.2.3'), { kind: 'registry', name: '@scope/name', version: '1.2.3' })
})

test('parseSource reads a GitHub release asset', () => {
  const source = 'https://github.com/example-org/demo-bundle/releases/download/v1.7.20/demo-bundle-1.7.20.tgz'
  const parsed = parseSource(source)
  assert.equal(parsed.kind, 'github')
  assert.equal(parsed.owner, 'example-org')
  assert.equal(parsed.repo, 'demo-bundle')
  assert.equal(parsed.tag, 'v1.7.20')
  assert.equal(parsed.asset, 'demo-bundle-1.7.20.tgz')
})

test('parseSource distinguishes local paths, tarballs and git remotes', () => {
  assert.equal(parseSource('file:E:\\plugins\\demo\\x-0.4.2.tgz').kind, 'path')
  assert.equal(parseSource('C:\\plugins\\thing').kind, 'path')
  assert.deepEqual(parseSource('link:E:\\dev\\my-plugin'), { kind: 'path', location: 'E:\\dev\\my-plugin' })
  assert.equal(parseSource('github:Dofang-C/dsh-file-integrity-check').kind, 'git')
  assert.equal(parseSource('git+https://github.com/a/b.git').kind, 'git')
  assert.equal(parseSource('https://example.com/pkg-1.0.0.tgz').kind, 'tarball')
  assert.equal(parseSource('').kind, 'unknown')
  assert.equal(parseSource(undefined).kind, 'unknown')
})

test('versionFromAsset reads the version inside a release file name', () => {
  assert.equal(versionFromAsset('demo-bundle-1.7.33.tgz'), '1.7.33')
  assert.equal(versionFromAsset('name-1.2.3-rc.1.tgz'), '1.2.3-rc.1')
  assert.equal(versionFromAsset('SHA256SUMS.txt'), null)
})

test('pickAsset prefers the versioned tarball', () => {
  const assets = [
    { name: 'SHA256SUMS.txt', url: 'u0' },
    { name: 'demo-bundle.tgz', url: 'u1' },
    { name: 'demo-bundle-1.7.33.tgz', url: 'u2' },
  ]
  assert.deepEqual(pickAsset(assets, '1.7.33', 'demo-bundle'), { name: 'demo-bundle-1.7.33.tgz', url: 'u2' })
})

test('pickAsset falls back to the floating tarball of the same package', () => {
  const assets = [
    { name: 'SHA256SUMS.txt', url: 'u0' },
    { name: 'demo-bundle.tgz', url: 'u1' },
  ]
  assert.deepEqual(pickAsset(assets, '1.7.33', 'demo-bundle'), { name: 'demo-bundle.tgz', url: 'u1' })
  assert.equal(pickAsset(assets, '1.7.33', 'other-plugin'), null)
  assert.equal(pickAsset([], '1.0.0', 'x'), null)
})

test('parseRepository accepts the forms a package.json may carry', () => {
  assert.deepEqual(parseRepository({ url: 'git+https://github.com/sharrrkno/dsh-plugin-updater.git' }), {
    owner: 'sharrrkno',
    repo: 'dsh-plugin-updater',
    url: 'https://github.com/sharrrkno/dsh-plugin-updater',
  })
  assert.deepEqual(parseRepository('https://github.com/owner/repo'), {
    owner: 'owner',
    repo: 'repo',
    url: 'https://github.com/owner/repo',
  })
  assert.equal(parseRepository('gitlab.com/owner/repo'), null)
  assert.equal(parseRepository(undefined), null)
})
