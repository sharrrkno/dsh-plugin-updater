/**
 * Version probes: the only place this plugin touches the network.
 *
 * Each probe returns a plain result object instead of throwing, so one
 * unreachable registry or repository can never fail a whole scan.
 */

/** Per-request ceiling; a scan issues its probes in parallel. */
const TIMEOUT_MS = 12_000

/**
 * Render any thrown value as a short message.
 * @param {unknown} error - the thrown value.
 * @returns {string} a message suitable for a row.
 */
export function describeError(error) {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

/**
 * Build the JSON fetcher used by the GitHub probes.
 * @param {typeof fetch | undefined} fetchImpl - the runtime fetch.
 * @returns {(url: string) => Promise<{status: 'ok', value: any} | {status: 'failed', reason: string, httpStatus?: number}>} the fetcher.
 */
export function createFetchJson(fetchImpl) {
  return async function fetchJson(url) {
    if (typeof fetchImpl !== 'function') return { status: 'failed', reason: '当前运行环境没有 fetch' }
    try {
      const response = await fetchImpl(url, {
        headers: { accept: 'application/json', 'user-agent': 'dsh-plugin-updater' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!response.ok) return { status: 'failed', reason: `HTTP ${response.status}`, httpStatus: response.status }
      return { status: 'ok', value: await response.json() }
    } catch (error) {
      return { status: 'failed', reason: describeError(error) }
    }
  }
}

/**
 * Ask the plugin manager for the versions published after the installed one.
 * @param {any} pluginManager - the Host plugin manager service.
 * @returns {(target: {name: string, version: string}) => Promise<any>} the registry probe.
 */
export function createRegistryProbe(pluginManager) {
  return async function registry({ name }) {
    if (pluginManager === undefined || typeof pluginManager.listVersions !== 'function') {
      return { status: 'failed', reason: '插件管理服务不支持版本查询' }
    }
    try {
      const answer = await pluginManager.listVersions(name)
      if (answer === null || typeof answer !== 'object') return { status: 'failed', reason: '注册表没有返回结果' }
      if (answer.status !== 'listed') {
        return {
          status: 'refused',
          problem: answer.problem,
          reason: typeof answer.reason === 'string' ? answer.reason : '注册表拒绝了这次查询',
        }
      }
      return {
        status: 'ok',
        archived: answer.archived === true,
        versions: (Array.isArray(answer.versions) ? answer.versions : []).map((entry) => ({
          version: entry.version,
          prerelease: entry.prerelease === true,
          deprecated: typeof entry.deprecated === 'string' ? entry.deprecated : undefined,
          incompatible: entry.incompatible,
        })),
      }
    } catch (error) {
      return { status: 'failed', reason: describeError(error) }
    }
  }
}

/**
 * Read the releases of a GitHub repository.
 * @param {(url: string) => Promise<any>} fetchJson - the JSON fetcher.
 * @returns {(target: {owner: string, repo: string}) => Promise<any>} the GitHub probe.
 */
export function createGithubProbe(fetchJson) {
  return async function github({ owner, repo }) {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=30`
    const answer = await fetchJson(url)
    if (answer.status !== 'ok') {
      if (answer.httpStatus === 404) return { status: 'failed', reason: '仓库或发布不存在（404）' }
      if (answer.httpStatus === 403) return { status: 'failed', reason: 'GitHub API 已限流，请稍后再试' }
      return { status: 'failed', reason: answer.reason }
    }
    const releases = (Array.isArray(answer.value) ? answer.value : []).map((release) => ({
      tag: release?.tag_name,
      prerelease: release?.prerelease === true,
      assets: (Array.isArray(release?.assets) ? release.assets : []).map((asset) => ({
        name: asset?.name,
        url: asset?.browser_download_url,
      })),
    }))
    return { status: 'ok', releases }
  }
}

/**
 * Read `owner/repo` out of a package repository declaration.
 * @param {unknown} repository - a `repository` field, string or `{url}`.
 * @returns {{owner: string, repo: string, url: string} | null} the parsed repository, or null.
 */
export function parseRepository(repository) {
  const raw = typeof repository === 'string' ? repository : repository !== null && typeof repository === 'object' ? repository.url : undefined
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const match = /github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:#.*)?$/.exec(raw.trim())
  if (match === null) return null
  return { owner: match[1], repo: match[2], url: `https://github.com/${match[1]}/${match[2]}` }
}

/**
 * Read this plugin's own published version from its repository, so an
 * installation that has no registry address can still be checked.
 * @param {{repository?: unknown, fetchJson: (url: string) => Promise<any>}} input - the own repository and fetcher.
 * @returns {((target?: any) => Promise<any>) & {repository: {owner: string, repo: string, url: string} | null}} the probe.
 */
export function createSelfRepositoryProbe({ repository, fetchJson }) {
  const parsed = parseRepository(repository)
  const probe = async function selfRepository() {
    if (parsed === null) return { status: 'failed', reason: '本插件未声明 GitHub 仓库，无法检查自身更新' }
    for (const branch of ['main', 'master']) {
      const answer = await fetchJson(`https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${branch}/package.json`)
      if (answer.status !== 'ok') continue
      const version = answer.value !== null && typeof answer.value === 'object' ? answer.value.version : undefined
      if (typeof version === 'string' && version !== '') {
        return { status: 'ok', version, branch, url: parsed.url }
      }
    }
    return { status: 'failed', reason: '无法读取 GitHub 仓库版本（仓库可能尚未发布）' }
  }
  probe.repository = parsed
  return probe
}
