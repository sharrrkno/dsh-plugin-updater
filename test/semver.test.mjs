import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compareVersions,
  highestVersion,
  isNewer,
  isPrerelease,
  parseVersion,
  stripPrefix,
} from '../lib/semver.js'

test('parseVersion accepts release, prerelease and v-prefixed versions', () => {
  assert.deepEqual(parseVersion('1.7.20'), { major: 1, minor: 7, patch: 20, prerelease: [] })
  assert.deepEqual(parseVersion('v0.3.0-rc.1'), { major: 0, minor: 3, patch: 0, prerelease: ['rc', '1'] })
  assert.deepEqual(parseVersion('1.0.0+build.5'), { major: 1, minor: 0, patch: 0, prerelease: [] })
  assert.equal(parseVersion('latest'), null)
  assert.equal(parseVersion('1.2'), null)
  assert.equal(parseVersion(undefined), null)
})

test('stripPrefix removes one leading v', () => {
  assert.equal(stripPrefix('v1.7.33'), '1.7.33')
  assert.equal(stripPrefix('1.7.33'), '1.7.33')
  assert.equal(stripPrefix(''), '')
})

test('isPrerelease flags hyphenated versions only', () => {
  assert.equal(isPrerelease('0.3.0-rc.1'), true)
  assert.equal(isPrerelease('0.3.0'), false)
  assert.equal(isPrerelease('nonsense'), false)
})

test('compareVersions orders releases and prereleases by SemVer precedence', () => {
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0)
  assert.ok(compareVersions('1.0.1', '1.0.0') > 0)
  assert.ok(compareVersions('2.0.0', '1.9.9') > 0)
  assert.ok(compareVersions('0.3.0-rc.1', '0.3.0') < 0)
  assert.ok(compareVersions('0.3.0-rc.2', '0.3.0-rc.1') > 0)
  assert.ok(compareVersions('0.3.0-rc.1', '0.3.0-beta.9') > 0)
  assert.ok(compareVersions('1.0.0-alpha.1.2', '1.0.0-alpha.1.1') > 0)
  assert.ok(compareVersions('1.0.0-alpha', '1.0.0-alpha.1') < 0)
  assert.equal(compareVersions('nope', '1.0.0'), null)
})

test('isNewer never upgrades on an unparseable side', () => {
  assert.equal(isNewer('1.7.33', '1.7.20'), true)
  assert.equal(isNewer('1.7.20', '1.7.20'), false)
  assert.equal(isNewer('1.7.20', '1.7.33'), false)
  assert.equal(isNewer('latest', '1.7.20'), false)
})

test('highestVersion ignores unparseable entries', () => {
  assert.equal(highestVersion(['1.0.0', '1.2.0', 'oops', '1.1.9']), '1.2.0')
  assert.equal(highestVersion(['oops', undefined]), null)
  assert.equal(highestVersion(['0.3.0-rc.1', '0.3.0']), '0.3.0')
})
