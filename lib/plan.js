/**
 * Turn the plugin manager's bundle list plus version probes into one row per
 * installed plugin, each carrying its version status and — when an update is
 * possible — the exact target version and installation spec.
 *
 * Everything here is pure: the probes are injected, so the decision table is
 * covered by unit tests without a network or a running Host.
 */

import { isNewer, parseVersion, stripPrefix } from './semver.js'
import { parseSource, pickAsset } from './sources.js'

/** Every status a row can carry. */
export const STATUSES = [
  'update',
  'current',
  'blocked',
  'manual',
  'local',
  'git',
  'managed',
  'failed',
  'notfound',
]

/** Display order: rows that need the user's attention come first. */
const RANK = {
  update: 0,
  blocked: 1,
  manual: 2,
  failed: 3,
  notfound: 4,
  current: 5,
  local: 6,
  git: 7,
  managed: 8,
}

/**
 * Read the compatibility failure an installed bundle reports, if any.
 * @param {unknown} bundle - one `listBundles()` entry.
 * @returns {{version?: string, requirements?: Record<string, string>} | undefined} the failure, or undefined.
 */
function installedIncompatibility(bundle) {
  const error = bundle !== null && typeof bundle === 'object' ? bundle.error : undefined
  if (error === null || typeof error !== 'object' || error.code !== 'incompatible-version') return undefined
  const first = Array.isArray(error.incompatible) ? error.incompatible[0] : undefined
  return {
    version: typeof first?.version === 'string' ? first.version : undefined,
    requirements: first?.requirements !== null && typeof first?.requirements === 'object' ? first.requirements : undefined,
  }
}

/**
 * A row before its version question is answered.
 * @param {any} bundle - one `listBundles()` entry.
 * @param {{selfName?: string}} options - scan options.
 * @returns {any} the base row.
 */
function baseRow(bundle, options) {
  const name = String(bundle.name)
  const version = typeof bundle.version === 'string' ? bundle.version : ''
  const row = {
    name,
    title: typeof bundle.description === 'string' && bundle.description !== '' ? bundle.description : name,
    description: typeof bundle.description === 'string' ? bundle.description : '',
    version,
    latest: version,
    kind: 'unknown',
    status: 'current',
    enabled: bundle.enabled === true,
    installed: bundle.installed === true,
    official: bundle.official === true,
    self: options.selfName === name,
    removable: bundle.removable === true,
    source: typeof bundle.source === 'string' ? bundle.source : '',
    reason: '',
    detail: '',
  }
  const incompatible = installedIncompatibility(bundle)
  if (incompatible !== undefined) row.incompatible = incompatible
  return row
}

/**
 * Registry packages: ask the plugin manager for the versions newer than the
 * installed one, then take the newest version the running DSH accepts.
 * @param {any} row - the base row.
 * @param {any} probe - injected registry probe.
 * @param {{includePrerelease?: boolean}} options - scan options.
 * @returns {Promise<any>} the finished row.
 */
async function checkRegistry(row, probe, options) {
  const answer = await probe.registry({ name: row.name, version: row.version })
  if (answer === null || typeof answer !== 'object') {
    return { ...row, kind: 'registry', status: 'failed', reason: '注册表没有返回结果' }
  }
  if (answer.status === 'refused' || answer.status === 'failed') {
    const status = answer.problem === 'not-found' ? 'notfound' : 'failed'
    return { ...row, kind: 'registry', status, reason: answer.reason || '注册表查询失败' }
  }

  const published = Array.isArray(answer.versions) ? answer.versions : []
  const candidates = published.filter(
    (entry) =>
      parseVersion(entry.version) !== null &&
      entry.deprecated === undefined &&
      (options.includePrerelease === true || entry.prerelease !== true),
  )
  const usable = candidates.find((entry) => entry.incompatible === undefined)
  if (usable !== undefined) {
    return {
      ...row,
      kind: 'registry',
      status: 'update',
      latest: usable.version,
      target: { version: usable.version, spec: `${row.name}@${usable.version}` },
    }
  }
  if (candidates.length > 0) {
    const newest = candidates[0]
    return {
      ...row,
      kind: 'registry',
      status: 'blocked',
      latest: newest.version,
      blocked: {
        version: newest.version,
        requirements:
          newest.incompatible !== null && typeof newest.incompatible === 'object'
            ? newest.incompatible.requirements
            : undefined,
      },
    }
  }
  const prereleaseOnly = published.find((entry) => entry.prerelease === true && entry.deprecated === undefined)
  return {
    ...row,
    kind: 'registry',
    status: 'current',
    detail: prereleaseOnly === undefined ? '' : `有预发布版 ${prereleaseOnly.version}`,
  }
}

/**
 * GitHub release installs: compare the installed version with the highest
 * published release tag and use that release's own asset as the install spec.
 * @param {any} row - the base row.
 * @param {{owner: string, repo: string}} source - the parsed release source.
 * @param {any} probe - injected GitHub probe.
 * @param {{includePrerelease?: boolean}} options - scan options.
 * @returns {Promise<any>} the finished row.
 */
async function checkGithub(row, source, probe, options) {
  const answer = await probe.github({ owner: source.owner, repo: source.repo })
  if (answer === null || typeof answer !== 'object' || answer.status !== 'ok') {
    return {
      ...row,
      kind: 'github',
      status: 'failed',
      reason:
        answer !== null && typeof answer === 'object' && typeof answer.reason === 'string'
          ? answer.reason
          : '无法读取 GitHub 发布信息',
    }
  }
  const releases = (Array.isArray(answer.releases) ? answer.releases : [])
    .map((release) => ({
      version: stripPrefix(String(release.tag ?? '')),
      prerelease: release.prerelease === true,
      assets: Array.isArray(release.assets) ? release.assets : [],
    }))
    .filter((release) => parseVersion(release.version) !== null)
  if (releases.length === 0) {
    return { ...row, kind: 'github', status: 'current', detail: '仓库没有版本发布' }
  }

  const candidates = releases
    .filter((release) => options.includePrerelease === true || release.prerelease !== true)
    .sort((left, right) => (isNewer(left.version, right.version) ? -1 : isNewer(right.version, left.version) ? 1 : 0))
  if (candidates.length === 0) {
    return { ...row, kind: 'github', status: 'current', detail: '只有预发布版本' }
  }

  const newest = candidates[0]
  if (!isNewer(newest.version, row.version)) {
    return { ...row, kind: 'github', status: 'current', latest: row.version }
  }
  const asset = pickAsset(newest.assets, newest.version, row.name)
  if (asset === null) {
    return { ...row, kind: 'github', status: 'blocked', latest: newest.version, reason: '该发布没有可安装的压缩包' }
  }
  return {
    ...row,
    kind: 'github',
    status: 'update',
    latest: newest.version,
    target: { version: newest.version, spec: asset.url },
  }
}

/**
 * A local copy publishes no version: only this plugin can ask its own
 * repository, and even then the result needs a manual reinstall.
 * @param {any} row - the base row.
 * @param {{location?: string}} source - the parsed local source.
 * @param {any} probe - injected self-repository probe.
 * @returns {Promise<any>} the finished row.
 */
async function checkLocal(row, source, probe) {
  const local = { ...row, kind: source.kind === 'tarball' ? 'tarball' : 'path' }
  if (row.self !== true) {
    return { ...local, status: 'local', reason: '本地安装，没有可查询的上游版本' }
  }
  const answer = await probe.selfRepository()
  if (answer === null || typeof answer !== 'object' || answer.status !== 'ok') {
    return {
      ...local,
      status: 'local',
      reason:
        answer !== null && typeof answer === 'object' && typeof answer.reason === 'string'
          ? answer.reason
          : '无法读取自身仓库版本',
    }
  }
  if (isNewer(answer.version, row.version)) {
    return {
      ...local,
      status: 'manual',
      latest: answer.version,
      reason: '本地安装：请重新安装新版本（插件页卸载后重新安装即可）',
    }
  }
  return { ...local, status: 'current', detail: '本地安装，已与仓库版本一致' }
}

/**
 * Answer one bundle's version question.
 * @param {any} bundle - one `listBundles()` entry.
 * @param {any} options - scan options.
 * @param {any} probe - injected probes.
 * @returns {Promise<any>} the finished row.
 */
async function inspectBundle(bundle, options, probe) {
  const row = baseRow(bundle, options)
  if (row.official) {
    return { ...row, kind: 'registry', status: 'managed', reason: '官方插件随 DSH 版本发布' }
  }
  const source = parseSource(row.source)
  try {
    switch (source.kind) {
      case 'registry':
        return await checkRegistry(row, probe, options)
      case 'github':
        return await checkGithub(row, source, probe, options)
      case 'path':
      case 'tarball':
        return await checkLocal(row, source, probe)
      case 'git':
        return { ...row, kind: 'git', status: 'git', reason: 'git 安装：DSH 未记录本地提交，无法判断版本' }
      default:
        return { ...row, kind: 'unknown', status: 'failed', reason: '无法识别该插件的安装来源' }
    }
  } catch (error) {
    return { ...row, kind: source.kind, status: 'failed', reason: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Count rows by status.
 * @param {readonly any[]} rows - finished rows.
 * @returns {Record<string, number>} one count per status plus `total`.
 */
export function summarize(rows) {
  const summary = { total: rows.length }
  for (const status of STATUSES) summary[status] = 0
  for (const row of rows) {
    summary[row.status] = (summary[row.status] ?? 0) + 1
  }
  return summary
}

/**
 * Build every row for one scan.
 * @param {readonly any[]} bundles - `pluginManager.listBundles()` output.
 * @param {{selfName?: string, includePrerelease?: boolean}} options - scan options.
 * @param {any} probe - injected probes.
 * @returns {Promise<{rows: any[], summary: Record<string, number>, warnings: string[]}>} the scan result.
 */
export async function buildRows(bundles, options, probe) {
  const list = (Array.isArray(bundles) ? bundles : []).filter(
    (bundle) => bundle !== null && typeof bundle === 'object' && bundle.availability === 'profile' && bundle.installed === true,
  )
  const settled = await Promise.allSettled(list.map((bundle) => inspectBundle(bundle, options, probe)))
  const rows = []
  const warnings = []
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      rows.push(result.value)
      return
    }
    const bundle = list[index]
    const row = baseRow(bundle, options)
    rows.push({ ...row, status: 'failed', reason: result.reason instanceof Error ? result.reason.message : String(result.reason) })
    warnings.push(`${row.name}：检查失败`)
  })
  rows.sort((left, right) => {
    const delta = (RANK[left.status] ?? 99) - (RANK[right.status] ?? 99)
    return delta === 0 ? left.name.localeCompare(right.name) : delta
  })
  return { rows, summary: summarize(rows), warnings }
}
