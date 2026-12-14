// client.js — the browser half of dsh-plugin-updater.
//
// One registration, disposable with the row's fiber:
//   * plugins.tab — an 「更新」 tab after the Plugins page's own Installed tab.
//
// The tab lists every installed plugin with its installed and newest version and
// drives two actions: re-check, and update everything that has an update. Both go
// through this package's typert Remote contract; the Host re-checks and decides
// the target, so nothing the page sends can pick a version a source no longer
// publishes.
window.__ModuleLoader__.load({
  id: 'dsh-plugin-updater',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useSyncExternalStore } = React

    const PACKAGE = 'dsh-plugin-updater'
    const TAB_ID = 'updater'
    const NS = PACKAGE

    const DICT_ZH = {
      tab: '更新',
      title: '插件更新',
      sub: '检查全部已安装插件（含自身）的最新版本，并一键更新。',
      refresh: '检查更新',
      update_all_n: '一键更新全部（{n}）',
      include_prerelease: '包含预发布版本',
      chip_total: '已安装 {n}',
      chip_update: '可更新 {n}',
      chip_current: '已最新 {n}',
      chip_skipped: '无法自动检查 {n}',
      checking: '检查中…',
      never: '尚未检查',
      checked_at: '检查于 {time}',
      dsh_version: 'DSH {version}',
      status_update: '可更新',
      status_current: '已最新',
      status_blocked: '新版本不兼容',
      status_manual: '需手动更新',
      status_local: '本地安装',
      status_git: 'git 安装',
      status_managed: '随 DSH',
      status_failed: '检查失败',
      status_notfound: '注册表未找到',
      badge_self: '自身',
      badge_disabled: '已停用',
      badge_incompatible: '与当前 DSH 不兼容',
      action_update: '更新',
      action_details: '详情',
      action_running: '更新中…',
      empty_title: '没有可更新的插件',
      empty_hint: '从插件页安装插件后，这里会列出它们。',
      confirm_title: '更新 {n} 个插件？',
      confirm_body: '将依次更新：{names}。更新过程中插件会重新加载，界面可能短暂刷新。',
      confirm_ok: '开始更新',
      cancel: '取消',
      notice_updated: '已更新 {n} 个插件',
      notice_failed: '完成：成功 {ok} 个，失败 {fail} 个',
      notice_none: '所有插件都是最新版本',
      notice_self: '正在更新自身，页面稍后重新加载',
      notice_pending_builds: '新版本需要先允许构建脚本：{names}',
      err_scan: '检查失败：{reason}',
      err_channel: '当前宿主没有可用的 Remote 通道',
      err_endpoint: '端点未挂载（插件主机半未激活）',
      report_title: '本次更新结果',
      self_label: '本插件',
    }

    const DICT_EN = {
      tab: 'Updates',
      title: 'Plugin updates',
      sub: 'Check every installed plugin, including this one, for newer versions and update them in one click.',
      refresh: 'Check for updates',
      update_all_n: 'Update all ({n})',
      include_prerelease: 'Include prereleases',
      chip_total: '{n} installed',
      chip_update: '{n} updatable',
      chip_current: '{n} up to date',
      chip_skipped: '{n} unchecked',
      checking: 'Checking…',
      never: 'Not checked yet',
      checked_at: 'Checked {time}',
      dsh_version: 'DSH {version}',
      status_update: 'Update',
      status_current: 'Up to date',
      status_blocked: 'Newer version incompatible',
      status_manual: 'Manual update',
      status_local: 'Local install',
      status_git: 'Git install',
      status_managed: 'Ships with DSH',
      status_failed: 'Check failed',
      status_notfound: 'Not on registry',
      badge_self: 'This plugin',
      badge_disabled: 'Disabled',
      badge_incompatible: 'Incompatible with this DSH',
      action_update: 'Update',
      action_details: 'Details',
      action_running: 'Updating…',
      empty_title: 'Nothing to update',
      empty_hint: 'Plugins installed from the Plugins page appear here.',
      confirm_title: 'Update {n} plugins?',
      confirm_body: 'In order: {names}. Plugins reload while they update, so the page may refresh briefly.',
      confirm_ok: 'Start updating',
      cancel: 'Cancel',
      notice_updated: 'Updated {n} plugins',
      notice_failed: 'Finished: {ok} updated, {fail} failed',
      notice_none: 'Every plugin is up to date',
      notice_self: 'Updating this plugin; the page reloads shortly',
      notice_pending_builds: 'The new version needs build scripts approved first: {names}',
      err_scan: 'Could not check: {reason}',
      err_channel: 'This host exposes no Remote channel',
      err_endpoint: 'Endpoint not mounted (host half inactive)',
      report_title: 'Result of this run',
      self_label: 'This plugin',
    }

    const STATUS_KEYS = {
      update: 'status_update',
      current: 'status_current',
      blocked: 'status_blocked',
      manual: 'status_manual',
      local: 'status_local',
      git: 'status_git',
      managed: 'status_managed',
      failed: 'status_failed',
      notfound: 'status_notfound',
    }

    const CSS = [
      '.pu-section{display:flex;flex-direction:column;gap:14px;min-height:0;width:100%;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55;}',
      '.pu-head{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;}',
      '.pu-head-text{flex:1;min-width:220px;}',
      '.pu-title{margin:0;font-size:16px;font-weight:650;letter-spacing:.1px;}',
      '.pu-sub{margin:3px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;}',
      '.pu-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
      '.pu-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border:.5px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:18px;}',
      '.pu-chip-update{border-color:rgba(122,162,255,.5);color:#8fb4ff;}',
      '.pu-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.pu-spacer{flex:1;min-width:8px;}',
      '.pu-btn{flex:none;display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;cursor:pointer;}',
      '.pu-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);}',
      '.pu-btn:disabled{opacity:.45;cursor:default;}',
      '.pu-btn-primary{border-color:transparent;background:var(--dsw-alias-state-business-primary,#3b6cf6);color:#fff;font-weight:600;}',
      '.pu-btn-primary:hover:not(:disabled){background:var(--dsw-alias-state-business-primary,#3b6cf6);color:#fff;filter:brightness(1.08);}',
      '.pu-toggle{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-label-tertiary);font-size:12px;cursor:pointer;}',
      '.pu-toggle input{accent-color:var(--dsw-alias-state-business-primary);}',
      '.pu-confirm{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border:.5px solid rgba(240,180,92,.45);border-radius:10px;background:rgba(240,180,92,.08);}',
      '.pu-confirm-text{flex:1;min-width:200px;font-size:12.5px;color:var(--dsw-alias-label-secondary);}',
      '.pu-list{display:flex;flex-direction:column;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;}',
      '.pu-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:9px 14px;border-bottom:.5px solid var(--dsw-alias-border-l1);}',
      '.pu-row:last-child{border-bottom:0;}',
      '.pu-row:hover{background:var(--dsw-alias-bg-layer-2);}',
      '.pu-row-self{background:rgba(122,162,255,.06);}',
      '.pu-main{min-width:0;}',
      '.pu-name{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-weight:600;font-size:13px;}',
      '.pu-name-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pu-tag{flex:none;padding:0 6px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary);font-size:10.5px;font-weight:600;line-height:16px;}',
      '.pu-tag-self{color:#8fb4ff;border-color:rgba(122,162,255,.5);}',
      '.pu-tag-warn{color:#f0b45c;border-color:rgba(240,180,92,.45);}',
      '.pu-meta{margin-top:1px;color:var(--dsw-alias-label-tertiary);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.pu-versions{font-variant-numeric:tabular-nums;}',
      '.pu-versions strong{color:var(--dsw-alias-label-primary);font-weight:600;}',
      '.pu-target{color:#8fb4ff;}',
      '.pu-status{flex:none;font-size:11.5px;padding:1px 8px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;}',
      '.pu-status-update{color:#7fb2ff;border-color:rgba(122,162,255,.5);}',
      '.pu-status-failed,.pu-status-notfound{color:#ff8f8f;border-color:rgba(255,143,143,.45);}',
      '.pu-status-blocked,.pu-status-manual{color:#f0b45c;border-color:rgba(240,180,92,.45);}',
      '.pu-status-local,.pu-status-git,.pu-status-managed{color:var(--dsw-alias-label-tertiary);}',
      '.pu-actions{display:flex;align-items:center;gap:6px;}',
      '.pu-link{border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;cursor:pointer;padding:2px 4px;border-radius:6px;white-space:nowrap;}',
      '.pu-link:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-3);}',
      '.pu-empty{padding:34px 16px;text-align:center;color:var(--dsw-alias-label-tertiary);}',
      '.pu-empty strong{display:block;margin-bottom:4px;color:var(--dsw-alias-label-secondary);font-size:13px;}',
      '.pu-notice{font-size:12px;}',
      '.pu-notice-ok{color:#5fd08a;}',
      '.pu-notice-err{color:#ff8f8f;}',
      '.pu-notice-warn{color:#f0b45c;}',
      '.pu-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary);font-size:11.5px;}',
      '.pu-report{border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;padding:8px 12px;font-size:12px;}',
      '.pu-report h4{margin:0 0 4px;font-size:12px;font-weight:650;color:var(--dsw-alias-label-secondary);}',
      '.pu-report-row{display:flex;gap:8px;align-items:baseline;}',
      '.pu-report-ok{color:#5fd08a;}',
      '.pu-report-err{color:#ff8f8f;}',
      '.pu-pulse{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-business-primary,#3b6cf6);animation:pu-pulse 1.1s ease-in-out infinite;}',
      '@keyframes pu-pulse{0%,100%{opacity:.35;}50%{opacity:1;}}',
      '@media(max-width:640px){.pu-row{grid-template-columns:minmax(0,1fr) auto;}.pu-actions{grid-column:1 / -1;justify-content:flex-end;}}',
    ].join('')

    const listeners = new Set()
    let state = {
      data: null,
      checking: false,
      error: null,
      notice: null,
      noticeKind: 'ok',
      confirm: false,
      confirmNames: [],
      includePrerelease: false,
      updating: {},
      report: null,
      scannedAt: 0,
      started: false,
    }

    function snapshot() {
      return state
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }

    function commit(next) {
      state = Object.assign({}, state, next)
      for (const listener of Array.from(listeners)) {
        try {
          listener()
        } catch {
          /* one broken subscriber must not stop the others */
        }
      }
    }

    function formatTime(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return ''
      const date = new Date(ms)
      const pad = (value) => (value < 10 ? '0' + value : String(value))
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const locale = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
        let translate = (key) => (DICT_ZH[key] !== undefined ? DICT_ZH[key] : key)
        if (locale !== undefined && typeof locale.register === 'function') {
          try {
            const dispose = locale.register(NS, { zh: DICT_ZH, en: DICT_EN })
            if (typeof dispose === 'function') ctx.effect(() => dispose, 'dsh-plugin-updater: client locale')
            if (typeof locale.bind === 'function') translate = locale.bind(NS)
          } catch {
            translate = (key) => (DICT_ZH[key] !== undefined ? DICT_ZH[key] : key)
          }
        }

        function t(key, vars) {
          const raw = translate(key)
          const text = typeof raw === 'string' ? raw : String(raw === undefined ? key : raw)
          if (vars === null || vars === undefined) return text
          let out = text
          for (const name of Object.keys(vars)) out = out.split('{' + name + '}').join(String(vars[name]))
          return out
        }

        let styleTag = null
        function installStyles() {
          if (styleTag !== null) return
          styleTag = document.createElement('style')
          styleTag.setAttribute('data-dsh-plugin-updater', '1')
          styleTag.textContent = CSS
          document.head.append(styleTag)
        }
        ctx.effect(() => () => {
          if (styleTag !== null) styleTag.remove()
          styleTag = null
        }, 'dsh-plugin-updater: styles')

        const ENDPOINTS = ['scan', 'updateOne']
        const DESCRIPTORS = ENDPOINTS.map((method) => ({
          id: PACKAGE + '#' + PACKAGE + '/' + method,
          service: PACKAGE,
          namespace: PACKAGE,
          method: method,
          invocation: { kind: 'direct' },
          parameters: [{
            name: 'args',
            wire: 'args',
            source: 'json',
            codec: {
              mode: 'strict',
              typeSymbol: PACKAGE + '/typert#EndpointArgs',
              create: () => ({
                parse(value) {
                  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
                    throw new TypeError(PACKAGE + ': endpoint args must be a plain object')
                  }
                  return value
                },
              }),
            },
          }],
          result: { mode: 'src-json' },
        }))

        let mounting = null

        async function namespace() {
          const remote = ctx.get('remote')
          if (!remote || typeof remote.$mount !== 'function') throw new Error(t('err_channel'))
          if (mounting === null) {
            mounting = remote.$mount({ package: PACKAGE, descriptors: DESCRIPTORS }).catch((error) => {
              mounting = null
              throw error
            })
          }
          await mounting
          const ns = ctx.get('remote.' + PACKAGE) || remote[PACKAGE]
          if (!ns) throw new Error(t('err_endpoint'))
          return ns
        }

        function unwrap(answer) {
          if (!answer || typeof answer !== 'object' || typeof answer.ok !== 'boolean') return answer
          if (answer.ok === false) {
            const failure = answer.error
            const message = typeof failure === 'string'
              ? failure
              : String((failure && failure.message) || (failure && failure.code) || 'remote error')
            throw new Error(message)
          }
          return Object.prototype.hasOwnProperty.call(answer, 'value') ? answer.value : answer
        }

        async function call(method, args) {
          const ns = await namespace()
          if (typeof ns[method] !== 'function') throw new Error(t('err_endpoint'))
          return unwrap(await ns[method](args || {}))
        }

        function describe(error) {
          if (error instanceof Error) return error.message
          return String(error)
        }

        function notify(kind, text) {
          commit({ notice: text, noticeKind: kind })
        }

        async function refresh() {
          if (state.checking) return
          commit({ checking: true, error: null })
          try {
            const data = await call('scan', { includePrerelease: state.includePrerelease })
            if (!data || data.ok === false) {
              const reason = data && data.error ? String(data.error.message || data.error.code || data.error) : 'unknown'
              commit({ checking: false, error: t('err_scan', { reason }) })
              return
            }
            commit({ checking: false, data, error: null, scannedAt: Date.now() })
          } catch (error) {
            commit({ checking: false, error: t('err_scan', { reason: describe(error) }) })
          }
        }

        function rows() {
          return state.data && Array.isArray(state.data.rows) ? state.data.rows : []
        }

        function updatable() {
          return rows().filter((row) => row.status === 'update' && row.target !== null && typeof row.target === 'object')
        }

        function markUpdated(name, outcome) {
          if (!state.data) return
          const nextRows = state.data.rows.map((row) => (
            row.name === name && outcome && outcome.applied === true
              ? Object.assign({}, row, {
                version: outcome.to || row.version,
                latest: outcome.to || row.version,
                status: 'current',
                target: undefined,
                reason: '',
                detail: '',
              })
              : row
          ))
          const summary = Object.assign({}, state.data.summary)
          summary.update = nextRows.filter((row) => row.status === 'update').length
          summary.current = nextRows.filter((row) => row.status === 'current').length
          commit({ data: Object.assign({}, state.data, { rows: nextRows, summary }) })
        }

        function failureText(outcome) {
          if (!outcome) return ''
          const result = outcome.result || {}
          if (result.error && result.error.message) return String(result.error.message)
          if (outcome.error && outcome.error.message) return String(outcome.error.message)
          if (result.application === 'cancelled') return 'cancelled'
          return ''
        }

        async function runUpdates(names) {
          const queue = Array.from(new Set(names))
          if (queue.length === 0) return
          const updating = {}
          for (const name of queue) updating[name] = 'pending'
          commit({ updating, confirm: false, confirmNames: [], report: null, notice: null })

          const results = []
          let ok = 0
          let failed = 0
          let selfScheduled = false

          for (const name of queue) {
            commit({ updating: Object.assign({}, state.updating, { [name]: 'running' }) })
            let outcome = null
            try {
              outcome = await call('updateOne', { name, includePrerelease: state.includePrerelease })
            } catch (error) {
              outcome = { ok: false, error: { message: describe(error) } }
            }

            if (outcome && outcome.scheduled === true) {
              selfScheduled = true
              ok += 1
              commit({ updating: Object.assign({}, state.updating, { [name]: 'scheduled' }) })
              results.push({ name, ok: true, text: t('notice_self') })
              break
            }

            const applied = outcome && outcome.applied === true
            if (applied) {
              ok += 1
              markUpdated(name, outcome)
              commit({ updating: Object.assign({}, state.updating, { [name]: 'done' }) })
              results.push({ name, ok: true, text: 'v' + (outcome.from || '') + ' → v' + (outcome.to || '') })
            } else if (outcome && outcome.skipped === true) {
              ok += 1
              commit({ updating: Object.assign({}, state.updating, { [name]: 'skipped' }) })
              results.push({ name, ok: true, text: outcome.reason || t('notice_none') })
            } else {
              failed += 1
              commit({ updating: Object.assign({}, state.updating, { [name]: 'failed' }) })
              const pending = outcome && outcome.result && Array.isArray(outcome.result.pendingBuilds)
                ? outcome.result.pendingBuilds
                : []
              results.push({
                name,
                ok: false,
                text: pending.length > 0
                  ? t('notice_pending_builds', { names: pending.join(', ') })
                  : failureText(outcome) || t('status_failed'),
              })
            }
          }

          commit({ updating: {}, report: { at: Date.now(), results } })
          if (selfScheduled) notify('warn', t('notice_self'))
          else if (failed > 0) notify('err', t('notice_failed', { ok, fail: failed }))
          else if (ok > 0) notify('ok', t('notice_updated', { n: ok }))
          if (!selfScheduled) await refresh()
        }

        function requestUpdateAll() {
          const names = updatable().map((row) => row.name)
          if (names.length === 0) {
            notify('ok', t('notice_none'))
            return
          }
          commit({ confirm: true, confirmNames: names })
        }

        function togglePrerelease(event) {
          commit({ includePrerelease: event.target.checked === true })
          void refresh()
        }

        function StatusBadge({ row }) {
          const label = STATUS_KEYS[row.status] ? t(STATUS_KEYS[row.status]) : row.status
          return h('span', { className: 'pu-status pu-status-' + row.status }, label)
        }

        function BucketRow({ row, openPackage }) {
          const updatingState = state.updating[row.name]
          const tags = []
          if (row.self === true) tags.push(h('span', { key: 'self', className: 'pu-tag pu-tag-self' }, t('badge_self')))
          if (row.enabled === false) tags.push(h('span', { key: 'off', className: 'pu-tag' }, t('badge_disabled')))
          if (row.incompatible !== undefined) tags.push(h('span', { key: 'bad', className: 'pu-tag pu-tag-warn' }, t('badge_incompatible')))

          const versions = h('span', { className: 'pu-versions' },
            h('strong', {}, 'v' + (row.version || '?')),
            row.status === 'update' && typeof row.latest === 'string' && row.latest !== row.version
              ? h('span', { className: 'pu-target' }, ' → v' + row.latest)
              : null)

          const detail = typeof row.reason === 'string' && row.reason !== ''
            ? row.reason
            : typeof row.detail === 'string' ? row.detail : ''

          let action = null
          if (updatingState === 'running' || updatingState === 'pending') {
            action = h('span', { className: 'pu-link' }, h('span', { className: 'pu-pulse' }), ' ' + t('action_running'))
          } else if (row.status === 'update') {
            action = h('button', {
              type: 'button',
              className: 'pu-btn',
              disabled: Object.keys(state.updating).length > 0,
              onClick: () => void runUpdates([row.name]),
            }, t('action_update'))
          }

          const open = typeof openPackage === 'function' ? openPackage : null
          return h('div', { className: 'pu-row' + (row.self ? ' pu-row-self' : '') },
            h('div', { className: 'pu-main' },
              h('div', { className: 'pu-name' },
                h('span', { className: 'pu-name-text', title: row.description || row.name }, row.name || '?'),
                tags),
              h('div', { className: 'pu-meta' },
                versions,
                detail !== '' ? h('span', {}, ' · ' + detail) : null)),
            h(StatusBadge, { row }),
            h('div', { className: 'pu-actions' },
              action,
              open !== null
                ? h('button', { type: 'button', className: 'pu-link', onClick: () => open(row.name) }, t('action_details'))
                : null))
        }

        function UpdaterTab(ownerProps) {
          installStyles()
          const current = useSyncExternalStore(subscribe, snapshot, snapshot)
          const data = current.data
          const list = data && Array.isArray(data.rows) ? data.rows : []
          const summary = data && data.summary ? data.summary : null
          const total = summary ? summary.total || 0 : list.length
          const updateCount = summary ? summary.update || 0 : 0
          const currentCount = summary ? summary.current || 0 : 0
          const skipped = summary
            ? (summary.blocked || 0) + (summary.manual || 0) + (summary.failed || 0) + (summary.notfound || 0) + (summary.local || 0) + (summary.git || 0)
            : 0
          const running = Object.keys(current.updating).length > 0

          useEffect(() => {
            if (state.started) return
            state.started = true
            void refresh()
          }, [])

          const header = h('div', { className: 'pu-head' },
            h('div', { className: 'pu-head-text' },
              h('h3', { className: 'pu-title' }, t('title')),
              h('p', { className: 'pu-sub' }, t('sub'))))

          const chips = h('div', { className: 'pu-chips' },
            h('span', { className: 'pu-chip' }, t('chip_total', { n: total })),
            h('span', { className: 'pu-chip' + (updateCount > 0 ? ' pu-chip-update' : '') }, t('chip_update', { n: updateCount })),
            h('span', { className: 'pu-chip' }, t('chip_current', { n: currentCount })),
            skipped > 0 ? h('span', { className: 'pu-chip' }, t('chip_skipped', { n: skipped })) : null)

          const toolbar = h('div', { className: 'pu-toolbar' },
            h('button', {
              type: 'button',
              className: 'pu-btn',
              disabled: current.checking || running,
              onClick: () => void refresh(),
            }, current.checking ? t('checking') : t('refresh')),
            h('button', {
              type: 'button',
              className: 'pu-btn pu-btn-primary',
              disabled: updateCount === 0 || running || current.checking,
              onClick: requestUpdateAll,
            }, t('update_all_n', { n: updateCount })),
            h('span', { className: 'pu-spacer' }),
            h('label', { className: 'pu-toggle' },
              h('input', { type: 'checkbox', checked: current.includePrerelease, onChange: togglePrerelease }),
              t('include_prerelease')))

          const confirmBar = current.confirm === true
            ? h('div', { className: 'pu-confirm' },
              h('span', { className: 'pu-confirm-text' },
                t('confirm_title', { n: current.confirmNames.length }) + ' ' +
                t('confirm_body', { names: current.confirmNames.join('、') })),
              h('button', { type: 'button', className: 'pu-btn', onClick: () => commit({ confirm: false, confirmNames: [] }) }, t('cancel')),
              h('button', {
                type: 'button',
                className: 'pu-btn pu-btn-primary',
                onClick: () => void runUpdates(current.confirmNames),
              }, t('confirm_ok')))
            : null

          const body = list.length === 0
            ? h('div', { className: 'pu-empty' },
              h('strong', {}, current.checking ? t('checking') : t('empty_title')),
              h('span', {}, t('empty_hint')))
            : h('div', { className: 'pu-list' }, list.map((row) => h(BucketRow, {
              key: row.name,
              row,
              openPackage: ownerProps && typeof ownerProps.openPackage === 'function' ? ownerProps.openPackage : null,
            })))

          const notice = current.notice === null
            ? null
            : h('div', {
              className: 'pu-notice ' + (current.noticeKind === 'ok' ? 'pu-notice-ok' : current.noticeKind === 'warn' ? 'pu-notice-warn' : 'pu-notice-err'),
            }, String(current.notice))

          const report = current.report !== null && Array.isArray(current.report.results) && current.report.results.length > 0
            ? h('div', { className: 'pu-report' },
              h('h4', {}, t('report_title')),
              current.report.results.map((item) => h('div', { className: 'pu-report-row', key: item.name },
                h('span', { className: item.ok ? 'pu-report-ok' : 'pu-report-err' }, item.ok ? '✓' : '✗'),
                h('span', { className: 'pu-name-text' }, item.name),
                h('span', { className: 'pu-meta' }, item.text))))
            : null

          const foot = h('div', { className: 'pu-foot' },
            h('span', {}, current.scannedAt === 0 ? t('never') : t('checked_at', { time: formatTime(current.scannedAt) })),
            data && data.dshVersion ? h('span', {}, t('dsh_version', { version: data.dshVersion })) : null,
            data && data.selfVersion ? h('span', {}, PACKAGE + ' v' + data.selfVersion) : null,
            data && data.selfRepository && data.selfRepository.url
              ? h('span', {}, data.selfRepository.url)
              : null)

          return h('div', { className: 'pu-section', 'data-plugin-tab': TAB_ID },
            header,
            chips,
            toolbar,
            confirmBar,
            current.error !== null ? h('div', { className: 'pu-notice pu-notice-err', role: 'alert' }, current.error) : null,
            body,
            notice,
            report,
            foot)
        }

        function onManagerChanged() {
          if (Object.keys(state.updating).length > 0) return
          void refresh()
        }

        ctx.effect(() => {
          const disposers = []
          try {
            const remote = ctx.get('remote')
            if (remote && typeof remote.$on === 'function') {
              disposers.push(remote.$on('plugin-manager/changed', onManagerChanged))
            }
          } catch {
            /* a host without this event still works on demand */
          }
          return () => {
            for (const dispose of disposers) {
              if (typeof dispose === 'function') {
                try {
                  dispose()
                } catch {
                  /* already released */
                }
              }
            }
          }
        }, 'dsh-plugin-updater: plugin manager events')

        ctx.effect(() => {
          let dispose = null
          try {
            dispose = ctx.slots.inject('plugins.tab', () => ctx.slots.register({
              name: 'plugins.tab',
              id: TAB_ID,
              order: 100,
              label: () => t('tab'),
              locale: NS,
            }, UpdaterTab))
          } catch {
            dispose = null
          }
          return () => {
            if (typeof dispose === 'function') {
              try {
                dispose()
              } catch {
                /* already released */
              }
            }
          }
        }, 'dsh-plugin-updater: plugins page tab')
      },
    }
  },
})
