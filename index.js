/**
 * dsh-plugin-updater — host half.
 *
 * Two Remote endpoints, no tools, no prompt text, no HTTP routes of its own:
 *
 * - scan       every installed profile bundle, its installed version, and the
 *              newest version its source publishes for the running DSH
 * - updateOne  re-check one bundle, then install the target version it found
 *
 * The heavy lifting lives beside this file: `lib/plan.js` decides what each row
 * means, `lib/probes.js` is the only network boundary, and `lib/typert.host.js`
 * is the contract the browser half calls through.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildRows } from './lib/plan.js'
import {
  createFetchJson,
  createGithubProbe,
  createRegistryProbe,
  createSelfRepositoryProbe,
  describeError,
} from './lib/probes.js'

/** This package's name; also the Host service key and the typert namespace. */
const PACKAGE = 'dsh-plugin-updater'

/** Delay before a self-update starts, so the RPC answer reaches the browser first. */
const SELF_UPDATE_DELAY_MS = 400

/**
 * Read this package's own manifest.
 * @returns {{version: string, repository?: unknown}} the installed version and repository.
 */
function readOwnManifest() {
  try {
    const text = readFileSync(new URL('./package.json', import.meta.url), 'utf8')
    const parsed = JSON.parse(text)
    return { version: typeof parsed.version === 'string' ? parsed.version : '0.0.0', repository: parsed.repository }
  } catch {
    return { version: '0.0.0', repository: undefined }
  }
}

const MANIFEST = readOwnManifest()

/**
 * Look a service up without making this row depend on it.
 * @param {any} ctx - the Host row context.
 * @param {string} key - service key.
 * @returns {any} the service, or undefined.
 */
function serviceOf(ctx, key) {
  if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return undefined
  try {
    return ctx.get(key)
  } catch {
    return undefined
  }
}

/**
 * Read the running DSH version from the installation manifest, when the
 * launcher exposed its directory.
 * @returns {string | null} the version, or null.
 */
function runtimeVersion() {
  try {
    const installDir = process.env.DSH_INSTALL_DIR
    if (typeof installDir === 'string' && installDir !== '') {
      const manifest = JSON.parse(readFileSync(join(installDir, 'package.json'), 'utf8'))
      if (typeof manifest.version === 'string') return manifest.version
    }
  } catch {
    /* fall through to the Desktop layout */
  }
  try {
    // The Desktop build keeps the CLI package inside its extracted application.
    const resources = process.resourcesPath
    if (typeof resources === 'string' && resources !== '') {
      const manifest = JSON.parse(readFileSync(join(resources, 'app.asar', 'dsh', 'package.json'), 'utf8'))
      if (typeof manifest.version === 'string') return manifest.version
    }
  } catch {
    /* no runtime version; the tab omits it */
  }
  return null
}

/**
 * An answer every endpoint can return for a request it cannot serve.
 * @param {string} code - stable machine code.
 * @param {string} message - human message.
 * @returns {{ok: false, error: {code: string, message: string}}} the failure.
 */
function failure(code, message) {
  return { ok: false, error: { code, message } }
}

/**
 * Keep a change result small enough for one RPC answer.
 * @param {any} change - a plugin manager `ChangeResult`.
 * @returns {any} the fields the browser half shows.
 */
function summarizeChange(change) {
  if (change === null || typeof change !== 'object') return { application: 'unknown' }
  const summary = {
    application: change.application,
    stage: change.stage,
    changed: change.changed === true,
  }
  if (typeof change.version === 'string') summary.version = change.version
  if (typeof change.target === 'string') summary.target = change.target
  if (typeof change.enabled === 'boolean') summary.enabled = change.enabled
  if (change.error !== null && typeof change.error === 'object') {
    summary.error = {
      code: change.error.code,
      message: typeof change.error.diagnostic === 'string' ? change.error.diagnostic : change.error.code,
    }
  }
  if (Array.isArray(change.warnings) && change.warnings.length > 0) {
    summary.warnings = change.warnings.slice(0, 4).map((warning) => String(warning))
  }
  if (Array.isArray(change.pendingBuilds) && change.pendingBuilds.length > 0) {
    summary.pendingBuilds = change.pendingBuilds.map((name) => String(name))
  }
  return summary
}

/**
 * Whether a change result left the target version installed.
 * @param {any} change - a plugin manager `ChangeResult`.
 * @returns {boolean} true when the new version runs now or after a restart.
 */
function installed(change) {
  return change !== null && typeof change === 'object' && (change.application === 'applied' || change.application === 'restart-required')
}

/**
 * Scan every installed profile bundle.
 * @param {any} ctx - the Host row context.
 * @param {{includePrerelease?: boolean}} args - scan options.
 * @returns {Promise<any>} the scan payload.
 */
async function scanPlugins(ctx, args) {
  const pluginManager = serviceOf(ctx, 'pluginManager')
  if (pluginManager === undefined || typeof pluginManager.listBundles !== 'function') {
    return failure('plugin-manager/unavailable', '插件管理服务不可用，无法读取已安装插件')
  }
  const includePrerelease = args !== null && typeof args === 'object' && args.includePrerelease === true
  let bundles
  try {
    bundles = await pluginManager.listBundles()
  } catch (error) {
    return failure('plugin-manager/read-failed', `读取已安装插件失败：${describeError(error)}`)
  }

  const fetchJson = createFetchJson(globalThis.fetch)
  const selfRepository = createSelfRepositoryProbe({ repository: MANIFEST.repository, fetchJson })
  const result = await buildRows(bundles, { selfName: PACKAGE, includePrerelease }, {
    registry: createRegistryProbe(pluginManager),
    github: createGithubProbe(fetchJson),
    selfRepository,
  })
  return {
    ok: true,
    at: Date.now(),
    dshVersion: runtimeVersion(),
    selfName: PACKAGE,
    selfVersion: MANIFEST.version,
    selfRepository: selfRepository.repository,
    includePrerelease,
    rows: result.rows,
    summary: result.summary,
    warnings: result.warnings,
  }
}

/**
 * Re-check one installed bundle and install the version its source publishes.
 * @param {any} ctx - the Host row context.
 * @param {{name?: string, includePrerelease?: boolean}} args - the request.
 * @returns {Promise<any>} the update outcome.
 */
async function updatePlugin(ctx, args) {
  const name = args !== null && typeof args === 'object' && typeof args.name === 'string' ? args.name.trim() : ''
  if (name === '') return failure('update/invalid-name', '缺少插件名')
  const includePrerelease = args !== null && typeof args === 'object' && args.includePrerelease === true

  const pluginManager = serviceOf(ctx, 'pluginManager')
  if (pluginManager === undefined) return failure('plugin-manager/unavailable', '插件管理服务不可用')

  // Re-check right before installing: the target is chosen by the Host, never trusted from the browser.
  const scanned = await scanPlugins(ctx, { includePrerelease })
  if (scanned.ok !== true) return scanned
  const row = scanned.rows.find((entry) => entry.name === name)
  if (row === undefined) return failure('update/unknown-plugin', `未安装插件 ${name}`)
  if (row.status !== 'update' || row.target === undefined) {
    return { ok: true, name, applied: false, skipped: true, status: row.status, reason: row.reason || '没有可用的更新' }
  }

  /**
   * Install the target this scan chose.
   * @returns {Promise<any>} the update outcome.
   */
  const install = async () => {
    const startedAt = Date.now()
    if (row.kind === 'registry') {
      const update = await pluginManager.updateBundle(name, row.target.version)
      return {
        ok: true,
        name,
        kind: 'registry',
        from: typeof update?.from === 'string' ? update.from : row.version,
        to: typeof update?.to === 'string' ? update.to : row.target.version,
        step: update?.step,
        applied: installed(update?.result),
        result: summarizeChange(update?.result),
        restore: update?.restore === undefined ? undefined : summarizeChange(update.restore),
        ms: Date.now() - startedAt,
      }
    }
    if (row.kind === 'github') {
      const change = await pluginManager.installBundle(row.target.spec, {
        expected: { name, version: row.target.version },
      })
      return {
        ok: true,
        name,
        kind: 'github',
        from: row.version,
        to: row.target.version,
        applied: installed(change),
        result: summarizeChange(change),
        ms: Date.now() - startedAt,
      }
    }
    return failure('update/unsupported', `不支持的更新来源：${row.kind}`)
  }

  if (row.self === true) {
    // Replacing this very package unloads the row running the request, so the
    // answer is committed first and the installation follows just after it.
    const timer = setTimeout(() => {
      install().catch(() => {})
    }, SELF_UPDATE_DELAY_MS)
    if (typeof timer === 'object' && timer !== null && typeof timer.unref === 'function') timer.unref()
    return {
      ok: true,
      name,
      self: true,
      scheduled: true,
      applied: false,
      from: row.version,
      to: row.target.version,
      reason: '正在更新自身，页面稍后重新加载',
    }
  }

  try {
    return await install()
  } catch (error) {
    return {
      ok: true,
      name,
      applied: false,
      from: row.version,
      to: row.target.version,
      result: { application: 'failed', error: { code: 'update/threw', message: describeError(error) } },
    }
  }
}

/**
 * Activate the plugin by providing the service the gateway calls.
 *
 * The row registers a plain object through `ctx.provide` instead of extending
 * the Loader's `Service` class: a plugin installed from a local directory is
 * linked, not copied under the profile, and bare-package imports from such a
 * directory do not resolve. `provide` is the documented way to expose a value
 * and it unregisters with the fiber.
 * @param {any} ctx - the Host row context.
 */
export function apply(ctx) {
  hostContext = ctx
  const service = createService()
  ctx.effect(() => {
    if (typeof ctx.provide === 'function') return ctx.provide(PACKAGE, service)
    const reflect = ctx.reflect
    if (reflect !== undefined && typeof reflect.provide === 'function') {
      return reflect.provide(PACKAGE, service)
    }
    throw new Error('当前 Host 不支持注册服务')
  }, 'dsh-plugin-updater: service')
  ctx.effect(() => () => {
    hostContext = null
  }, 'dsh-plugin-updater: host context')
}

/** The context this row activated in; the endpoints read services from it. */
let hostContext = null

/**
 * Build the Remote dispatch service.
 * @returns {any} the service object the gateway calls by key.
 */
function createService() {
  const service = {
    /** Read every installed bundle and its newest published version. */
    scan(args) {
      return scanPlugins(hostContext, args)
    },
    /** Install the newest version of one installed bundle. */
    updateOne(args) {
      return updatePlugin(hostContext, args)
    },
  }
  // The gateway reads this binding off the object `ctx.get(key)` returned.
  Object.defineProperty(service, 'typertRemote', {
    value: Object.freeze({ service, serviceKey: PACKAGE, namespace: PACKAGE }),
    enumerable: false,
  })
  return service
}

export { PACKAGE }

