/**
 * Small SemVer subset used to compare an installed version with a published one.
 *
 * Only the parts this plugin needs are implemented: dotted releases, prerelease
 * identifiers and build metadata. Anything that does not parse is treated as
 * "unknown", so a malformed published tag can never look like an update.
 */

const PATTERN = /^[vV]?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/**
 * Parse a version string.
 * @param {unknown} value - candidate version text, with an optional `v` prefix.
 * @returns {{major: number, minor: number, patch: number, prerelease: string[]} | null} the parsed version, or null.
 */
export function parseVersion(value) {
  if (typeof value !== 'string') return null
  const match = PATTERN.exec(value.trim())
  if (match === null) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (![major, minor, patch].every((part) => Number.isSafeInteger(part))) return null
  const prerelease = match[4] === undefined ? [] : match[4].split('.')
  return { major, minor, patch, prerelease }
}

/**
 * Strip a leading `v` from a tag or version.
 * @param {string} text - tag such as `v1.7.33`.
 * @returns {string} the same text without the prefix.
 */
export function stripPrefix(text) {
  return typeof text === 'string' ? text.replace(/^[vV]/, '') : ''
}

/**
 * Whether a version carries a prerelease suffix.
 * @param {unknown} value - candidate version text.
 * @returns {boolean} true for versions such as `0.3.0-rc.1`.
 */
export function isPrerelease(value) {
  const parsed = parseVersion(value)
  return parsed !== null && parsed.prerelease.length > 0
}

/**
 * Compare one prerelease identifier against another.
 * @param {string} left - left identifier.
 * @param {string} right - right identifier.
 * @returns {number} negative, zero or positive like a comparator.
 */
function compareIdentifier(left, right) {
  const leftNumeric = /^\d+$/.test(left)
  const rightNumeric = /^\d+$/.test(right)
  if (leftNumeric && rightNumeric) return Number(left) - Number(right)
  if (leftNumeric) return -1
  if (rightNumeric) return 1
  return left === right ? 0 : left < right ? -1 : 1
}

/**
 * Compare two version strings.
 * @param {unknown} left - left version.
 * @param {unknown} right - right version.
 * @returns {number | null} a comparator result, or null when either side does not parse.
 */
export function compareVersions(left, right) {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (a === null || b === null) return null
  const release = a.major - b.major || a.minor - b.minor || a.patch - b.patch
  if (release !== 0) return release
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  // A release outranks any of its prereleases.
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1
  const shared = Math.min(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < shared; index += 1) {
    const delta = compareIdentifier(a.prerelease[index], b.prerelease[index])
    if (delta !== 0) return delta
  }
  return a.prerelease.length - b.prerelease.length
}

/**
 * Whether `candidate` is strictly newer than `installed`.
 * @param {unknown} candidate - published version.
 * @param {unknown} installed - installed version.
 * @returns {boolean} true only when both sides parse and candidate is greater.
 */
export function isNewer(candidate, installed) {
  const delta = compareVersions(candidate, installed)
  return delta !== null && delta > 0
}

/**
 * Pick the highest version from a list, ignoring entries that do not parse.
 * @param {readonly unknown[]} values - candidate versions.
 * @returns {string | null} the highest version text, or null.
 */
export function highestVersion(values) {
  let best = null
  for (const value of values) {
    if (parseVersion(value) === null) continue
    if (best === null || compareVersions(value, best) > 0) best = String(value)
  }
  return best
}
