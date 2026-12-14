/**
 * Where an installed bundle came from, read from the `source` string the plugin
 * manager reports. The kind decides whether a newer version can be looked up at
 * all, and which installation spec an update uses.
 */

/** Registry spec such as `dsh-context@0.95.0` or `@scope/name@1.2.3`. */
const REGISTRY_PATTERN = /^((?:@[^/@\s]+\/)?[^@/\s]+)@([^@\s]+)$/
/** GitHub release asset such as `https://github.com/owner/repo/releases/download/v1.2.3/name-1.2.3.tgz`. */
const GITHUB_RELEASE_PATTERN = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/?#]+)/
/** Git remotes, including the `github:` shorthand the plugin manager accepts. */
const GITHUB_SHORTHAND_PATTERN = /^github:([^/#]+)\/([^/#]+?)(?:#(.*))?$/
const GIT_URL_PATTERN = /^(?:git\+|git@|https?:\/\/github\.com\/[^/]+\/[^/]+(?:\.git)?(?:\/)?$)/

/**
 * Split a GitHub release asset name into the version it carries.
 * @param {string} assetName - release asset file name.
 * @returns {string | null} the version found in the name, or null.
 */
export function versionFromAsset(assetName) {
  if (typeof assetName !== 'string') return null
  const base = assetName.replace(/\.(?:tgz|tar\.gz|zip)$/i, '')
  const match = /(?:^|[^0-9.])(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(base)
  return match === null ? null : match[1]
}

/**
 * Classify one bundle source.
 * @param {unknown} source - the `source` reported by the plugin manager.
 * @returns {{kind: 'registry'|'github'|'git'|'path'|'tarball'|'unknown', name?: string, version?: string,
 *   owner?: string, repo?: string, tag?: string, asset?: string, location?: string}} the classification.
 */
export function parseSource(source) {
  if (typeof source !== 'string' || source.trim() === '') return { kind: 'unknown' }
  const text = source.trim()

  if (/^file:/i.test(text)) return { kind: 'path', location: text.slice(5) }
  // A linked directory install reports `link:<absolute path>`.
  if (/^link:/i.test(text)) return { kind: 'path', location: text.slice(5) }
  if (/^[A-Za-z]:[\\/]/.test(text) || /^\.{1,2}[\\/]/.test(text) || text.startsWith('/')) {
    return { kind: 'path', location: text }
  }

  const release = GITHUB_RELEASE_PATTERN.exec(text)
  if (release !== null) {
    return { kind: 'github', owner: release[1], repo: release[2], tag: release[3], asset: release[4] }
  }

  const shorthand = GITHUB_SHORTHAND_PATTERN.exec(text)
  if (shorthand !== null) {
    return { kind: 'git', owner: shorthand[1], repo: shorthand[2], location: text }
  }
  if (GIT_URL_PATTERN.test(text)) return { kind: 'git', location: text }

  const registry = REGISTRY_PATTERN.exec(text)
  if (registry !== null) return { kind: 'registry', name: registry[1], version: registry[2] }

  if (/^https?:\/\//i.test(text)) return { kind: 'tarball', location: text }
  return { kind: 'unknown', location: text }
}

/**
 * Pick the release asset that installs one version.
 *
 * A release may ship a versioned tarball (`name-1.2.3.tgz`) next to a floating
 * one (`name.tgz`); the versioned file wins, and the floating file is accepted
 * only when it names this package, because release assets are immutable.
 * @param {readonly {name: string, url: string}[]} assets - assets of one release.
 * @param {string} version - target version.
 * @param {string} packageName - npm package name of the bundle.
 * @returns {{name: string, url: string} | null} the chosen asset.
 */
export function pickAsset(assets, version, packageName) {
  const candidates = (Array.isArray(assets) ? assets : []).filter(
    (asset) => asset && typeof asset.url === 'string' && /\.(?:tgz|tar\.gz|zip)$/.test(String(asset.name)),
  )
  const versioned = candidates.find((asset) => String(asset.name).includes(version))
  if (versioned !== undefined) return versioned
  const base = String(packageName).split('/').pop()
  const floating = candidates.find((asset) => String(asset.name).startsWith(base + '.'))
  return floating === undefined ? null : floating
}
