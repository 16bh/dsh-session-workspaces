/**
 * Client half of the session-workspaces plugin.
 *
 * One chip in the conversation header names the workspaces this session
 * touched; clicking it opens the plugin's tab in the right Sidebar, where the
 * host draws the column, the tab strip and the pane and this module only fills
 * the body with one card per workspace.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-workspaces',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ENDPOINT = 'session-workspaces/api/state'
    const HIDDEN_ENDPOINT = 'session-workspaces/api/hidden'
    const REFRESH_MS = 15000
    // The host answers before the merge-request lookups finish and marks that
    // answer pending; a short retry turns the badge on a moment later instead of
    // showing the panel without it until the next poll.
    const PENDING_RETRY_MS = 1200
    const MAX_PENDING_RETRIES = 3
    const STYLE_ID = 'dsh-session-workspaces-style'
    const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    /** The right Sidebar tab type this plugin owns; the chip opens it by kind. */
    const TAB_ID = 'session-workspaces/workspaces'
    const TAB_KIND = 'session-workspaces'
    const FORGE_CHANGES_KEY = '@deepseek-ai/dsh-experimental-client-ui-forge/changes'
    const PANE_SLOT = 'sidebar.right.pane.tab'
    /** The badge a TAPD link wears; anything else never reaches the panel. */
    const TAPD_KIND_TEXT = { story: '需求', bug: '缺陷', task: '任务' }

    const CSS = [
      '.dsh-sw-chip{display:inline-flex;align-items:center;gap:6px;height:26px;max-width:320px;min-width:0;padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease,border-color .12s ease}',
      '.dsh-sw-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l3)}',
      '.dsh-sw-chip[data-tone=danger]{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-sw-chip[data-tone=muted]{color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-chip-ico{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-chip:hover .dsh-sw-chip-ico{color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:130px;font-weight:500}',
      '.dsh-sw-dot{flex:0 0 auto;width:6px;height:6px;border-radius:999px;background:var(--dsw-alias-state-success-primary)}',

      '.dsh-sw-side{display:flex;flex-direction:column;box-sizing:border-box;gap:12px;height:100%;min-height:0;padding:12px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.45}',
      '.dsh-sw-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}',
      '.dsh-sw-title,.dsh-sw-name{margin:0;font-size:14px;font-weight:600}',
      '.dsh-sw-overview{display:flex;flex-wrap:wrap;gap:0 6px;margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.dsh-sw-count{color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums}',
      '.dsh-sw-open-count{color:var(--dsw-alias-state-success-primary);font-weight:500}',
      '.dsh-sw-spacer{flex:1 1 auto;min-width:0}',
      '.dsh-sw-body{flex:1 1 auto;display:flex;flex-direction:column;gap:10px;min-height:0;overflow-y:auto;overscroll-behavior:contain;overflow-anchor:auto}',
      '.dsh-sw-body>*{flex-shrink:0}',
      '.dsh-sw-card{display:flex;flex-direction:column;gap:10px;padding:10px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.dsh-sw-card[data-current=true]{border-color:var(--dsw-alias-border-l2)}',
      '.dsh-sw-row{display:flex;align-items:center;gap:7px;min-width:0}',
      '.dsh-sw-card-heading{align-items:flex-start}',
      '.dsh-sw-card-title{flex:1;min-width:0}',
      '.dsh-sw-card-tags{display:flex;flex-wrap:wrap;gap:3px 7px;color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.dsh-sw-current{color:var(--dsw-alias-state-success-primary);font-weight:500}',
      '.dsh-sw-ico{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-mono{font-family:' + MONO + ';font-size:11px;font-variant-numeric:tabular-nums}',
      '.dsh-sw-ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.dsh-sw-branch{margin-top:3px;color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-section-title{margin:0;font-size:12px;font-weight:600}',
      '.dsh-sw-mrs{display:grid;gap:2px;margin-top:4px}',
      '.dsh-sw-link-row{display:flex;align-items:center;gap:7px;min-width:0;min-height:28px;padding:3px 6px;box-sizing:border-box;border-radius:6px;color:var(--dsw-alias-label-primary);text-decoration:none}',
      '.dsh-sw-mr{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content}',
      '.dsh-sw-mr-iid{font-weight:600}',
      '.dsh-sw-mr-state{color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap}',
      '.dsh-sw-mr[data-state=opened] .dsh-sw-mr-state{color:var(--dsw-alias-state-success-primary)}',
      '.dsh-sw-mr[data-state=merged]{color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-mr-branch{color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-create{justify-self:start;border:1px dashed var(--dsw-alias-border-l2)}',
      '.dsh-sw-icon-btn,.dsh-sw-text-btn,.dsh-sw-disclosure{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer;border-radius:6px}',
      '.dsh-sw-icon-btn{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:26px;height:26px;padding:0}',
      '.dsh-sw-icon-btn:disabled,.dsh-sw-text-btn:disabled{opacity:.55;cursor:default}',
      '.dsh-sw-text-btn{padding:4px 6px;color:var(--dsw-alias-label-primary);font-weight:600}',
      '.dsh-sw-link-row:hover,.dsh-sw-disclosure:hover,.dsh-sw-icon-btn:not(:disabled):hover,.dsh-sw-text-btn:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsh-sw-side :is(a,button,summary):focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px}',
      '.dsh-sw-details{border-top:1px solid var(--dsw-alias-border-l1);padding-top:4px}',
      '.dsh-sw-disclosure{display:flex;align-items:center;gap:6px;min-height:28px;list-style:none;padding:0 4px}',
      '.dsh-sw-disclosure::-webkit-details-marker{display:none}',
      '.dsh-sw-disclosure .dsh-sw-chevron{margin-left:auto}',
      '.dsh-sw-details[open]>.dsh-sw-disclosure .dsh-sw-chevron{transform:rotate(180deg)}',
      '.dsh-sw-detail-list{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 9px;margin:4px 4px 1px;color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.dsh-sw-detail-list dd{margin:0;overflow-wrap:anywhere}',
      '.dsh-sw-remote{color:var(--dsw-alias-label-primary);text-decoration:underline;text-underline-offset:2px}',
      '.dsh-sw-hidden,.dsh-sw-tapd{padding:6px 3px 0;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-sw-tapd-head,.dsh-sw-hidden-row{padding:0 4px;min-height:26px}',
      '.dsh-sw-tapd-kind{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-note,.dsh-sw-foot{color:var(--dsw-alias-label-secondary);font-size:11px;overflow-wrap:anywhere}',
      '.dsh-sw-notice{flex:0 0 auto;padding:5px 7px;border-radius:6px;background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-sw-notice[data-error=true]{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-sw-empty{display:grid;gap:4px;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}',
      '.dsh-sw-foot{padding-top:7px;border-top:1px solid var(--dsw-alias-border-l1)}',
    ].join('\n')

    /* ---------------------------------------------------------------- */
    /* helpers                                                           */
    /* ---------------------------------------------------------------- */

    function injectStyle() {
      if (typeof document === 'undefined') return () => {}
      document.getElementById(STYLE_ID)?.remove()
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.append(style)
      return () => style.remove()
    }

    function baseName(target) {
      if (typeof target !== 'string' || !target) return ''
      const parts = target.replace(/[\\/]+$/, '').split(/[\\/]/)
      return parts[parts.length - 1] || target
    }

    /**
     * The branch the checkout sits on. A session that ran two pieces of work
     * has more branches than this — each merge request names its own — so those
     * are listed on the request itself, never folded into this one label.
     */
    function branchLabel(workspace) {
      if (!workspace) return ''
      if (workspace.branch) return workspace.branch
      if (workspace.detached && workspace.commit) return 'detached @' + String(workspace.commit).slice(0, 8)
      return '未知分支'
    }

    /** The branches the merge requests came from, which this checkout is not on. */
    function otherBranches(workspace) {
      const all = (workspace && workspace.branches) || []
      return all.filter(function (name) { return name && name !== workspace.branch })
    }

    function workspaceSummary(list) {
      return list.map(function (workspace) { return baseName(workspace.path) }).join(' · ')
    }

    function mrLabel(mr) {
      return (mr.kind === 'github' ? '#' : '!') + mr.iid
    }

    /**
     * The state as the row styles it. An unreadable state stays empty: guessing
     * "open" would be a claim the plugin cannot back.
     */
    function mrState(mr) {
      const state = mr && mr.state
      return state === 'merged' || state === 'opened' ? state : ''
    }

    /** The word shown on the right of the row; '' when the state is unknown. */
    function mrStateText(mr) {
      const state = mrState(mr)
      if (state === 'merged') return '已合并'
      if (state === 'opened') return '待合并'
      return ''
    }

    const MR_ORDER = { opened: 0, '': 1, merged: 2 }

    /**
     * Branches this workspace touched that no listed request accounts for — a
     * closed request keeps its branch but loses its link, so its branch has no
     * line of its own and is only counted here.
     */
    function strayBranches(workspace) {
      const shown = ((workspace && workspace.mrs) || []).map(function (mr) { return mr.branch }).filter(Boolean)
      return otherBranches(workspace).filter(function (name) { return shown.indexOf(name) < 0 })
    }

    /** The config entry the hide button writes: the remote project when known. */
    function hiddenKeyOf(workspace) {
      if (workspace && workspace.remote && workspace.remote.projectPath) return workspace.remote.projectPath
      return (workspace && (workspace.repositoryPath || workspace.path)) || ''
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        /* fall through */
      }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.append(area)
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        return ok
      } catch {
        return false
      }
    }
    /** Hide or restore one workspace; the host rewrites the config file. */
    async function postHidden(key, hidden) {
      const response = await fetch(new URL(HIDDEN_ENDPOINT, document.baseURI).href, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ key: key, hidden: hidden }),
      })
      const payload = await response.json().catch(function () { return null })
      if (!response.ok || !payload || payload.ok !== true) {
        const message = (payload && payload.error && (payload.error.message || payload.error)) || ('HTTP ' + response.status)
        throw new Error(String(message))
      }
      return payload.value
    }

    /* ---------------------------------------------------------------- */
    /* icons                                                             */
    /* ---------------------------------------------------------------- */

    const ICON_BASE = {
      width: 14,
      height: 14,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      focusable: 'false',
    }

    function iconProps({ size = 14, ...props } = {}) {
      return { ...ICON_BASE, width: size, height: size, ...props }
    }

    function IconBranch(props) {
      return h('svg', iconProps(props),
        h('line', { key: 'a', x1: 6, y1: 3, x2: 6, y2: 15 }),
        h('circle', { key: 'b', cx: 18, cy: 6, r: 3 }),
        h('circle', { key: 'c', cx: 6, cy: 18, r: 3 }),
        h('path', { key: 'd', d: 'M18 9a9 9 0 0 1-9 9' }))
    }

    function IconLayers(props) {
      return h('svg', iconProps(props),
        h('path', { key: 'a', d: 'M12 3 3 7.5l9 4.5 9-4.5L12 3Z' }),
        h('path', { key: 'b', d: 'M3 12.5 12 17l9-4.5' }),
        h('path', { key: 'c', d: 'M3 17.5 12 22l9-4.5' }))
    }

    function IconFolder(props) {
      return h('svg', iconProps(props),
        h('path', { key: 'a', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z' }))
    }

    function IconMr(props) {
      return h('svg', iconProps(props),
        h('circle', { key: 'a', cx: 6, cy: 6, r: 2.6 }),
        h('circle', { key: 'b', cx: 6, cy: 18, r: 2.6 }),
        h('circle', { key: 'c', cx: 18, cy: 18, r: 2.6 }),
        h('path', { key: 'd', d: 'M6 8.6v6.8' }),
        h('path', { key: 'e', d: 'M13 6h2.5A2.5 2.5 0 0 1 18 8.5v7' }))
    }

    function IconCopy(props) {
      return h('svg', iconProps(props),
        h('rect', { key: 'a', x: 9, y: 9, width: 11, height: 11, rx: 2 }),
        h('path', { key: 'b', d: 'M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3' }))
    }

    function IconCheck(props) {
      return h('svg', iconProps(props), h('path', { key: 'a', d: 'm4 12.5 5 5L20 6.5' }))
    }

    function IconRefresh(props) {
      return h('svg', iconProps(props),
        h('path', { key: 'a', d: 'M20 12a8 8 0 1 1-2.4-5.7' }),
        h('path', { key: 'b', d: 'M20 4v4h-4' }))
    }

    function IconExternal(props) {
      return h('svg', iconProps(props),
        h('path', { key: 'a', d: 'M14 4h6v6' }),
        h('path', { key: 'b', d: 'M20 4 11 13' }),
        h('path', { key: 'c', d: 'M18 14.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3.5' }))
    }

    function IconAlert(props) {
      return h('svg', iconProps(props),
        h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }),
        h('path', { key: 'b', d: 'M12 7.5v5.5' }),
        h('path', { key: 'c', d: 'M12 16.5h.01' }))
    }
    function IconEye(props) {
      return h('svg', iconProps(props),
        h('path', { key: 'a', d: 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z' }),
        h('circle', { key: 'b', cx: 12, cy: 12, r: 2.8 }))
    }

    function IconEyeOff(props) {
      return h('svg', iconProps(props),
        h('path', { key: 'a', d: 'M4.6 8.2C3.3 9.7 2.5 12 2.5 12S6 18.2 12 18.2c1.9 0 3.4-.6 4.7-1.4' }),
        h('path', { key: 'b', d: 'M9.4 6.2c.8-.2 1.7-.4 2.6-.4 6 0 9.5 6.2 9.5 6.2s-1.1 1.9-2.9 3.5' }),
        h('path', { key: 'c', d: 'm4 4 16 16' }))
    }

    function IconChevron(props) {
      return h('svg', iconProps(props), h('path', { key: 'a', d: 'm8 10 4 4 4-4' }))
    }

    /* ---------------------------------------------------------------- */
    /* data                                                              */
    /* ---------------------------------------------------------------- */

    function useWorkspaceState(sessionId) {
      const [state, setState] = React.useState({ phase: 'idle', value: null, error: '' })
      const abortRef = React.useRef(null)
      const retryRef = React.useRef({ tries: 0, timer: 0 })

      const load = React.useCallback(async function () {
        if (!sessionId) return
        if (abortRef.current) abortRef.current.abort()
        const controller = new AbortController()
        abortRef.current = controller
        setState(function (previous) {
          return { phase: 'loading', value: previous.value, error: '' }
        })
        try {
          const url = new URL(ENDPOINT + '?sessionId=' + encodeURIComponent(sessionId), document.baseURI)
          const response = await fetch(url.href, {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
            signal: controller.signal,
          })
          const payload = await response.json().catch(function () { return null })
          if (controller.signal.aborted) return
          if (!response.ok || !payload || payload.ok !== true) {
            const message = (payload && payload.error && (payload.error.message || payload.error)) || ('HTTP ' + response.status)
            throw new Error(String(message))
          }
          setState({ phase: 'ready', value: payload.value, error: '' })
          if (payload.value && payload.value.pending) {
            if (retryRef.current.tries < MAX_PENDING_RETRIES) {
              retryRef.current.tries += 1
              window.clearTimeout(retryRef.current.timer)
              retryRef.current.timer = window.setTimeout(function () { load() }, PENDING_RETRY_MS)
            }
          } else {
            retryRef.current.tries = 0
          }
        } catch (error) {
          if (controller.signal.aborted) return
          setState(function (previous) {
            return { phase: 'error', value: previous.value, error: String((error && error.message) || error) }
          })
        }
      }, [sessionId])

      React.useEffect(function () {
        setState({ phase: 'loading', value: null, error: '' })
        retryRef.current.tries = 0
        window.clearTimeout(retryRef.current.timer)
        load()
      }, [load])

      React.useEffect(function () {
        const tick = function () { if (!document.hidden) load() }
        const timer = window.setInterval(tick, REFRESH_MS)
        document.addEventListener('visibilitychange', tick)
        window.addEventListener('focus', tick)
        return function () {
          window.clearInterval(timer)
          window.clearTimeout(retryRef.current.timer)
          document.removeEventListener('visibilitychange', tick)
          window.removeEventListener('focus', tick)
          if (abortRef.current) abortRef.current.abort()
        }
      }, [load])

      return { state: state, reload: load }
    }

    /* ---------------------------------------------------------------- */
    /* small pieces                                                      */
    /* ---------------------------------------------------------------- */

    function CopyButton(props) {
      const [done, setDone] = React.useState(false)
      const timer = React.useRef(0)

      React.useEffect(function () {
        return function () { window.clearTimeout(timer.current) }
      }, [])

      const onClick = function (event) {
        event.stopPropagation()
        copyText(props.text).then(function (ok) {
          if (!ok) return
          setDone(true)
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(function () { setDone(false) }, 1500)
        })
      }

      return h('button', {
        type: 'button',
        className: 'dsh-sw-icon-btn',
        title: done ? '已复制' : (props.title || '复制'),
        'aria-label': done ? '已复制' : (props.title || '复制'),
        onClick: onClick,
      }, done ? h(IconCheck, { size: 12 }) : h(IconCopy, { size: 12 }))
    }

    /**
     * Existing merge requests, or — only when there is none — the way to open
     * one. Both at once would ask the reader to choose between two links that
     * do the same thing, so the entry is the fallback, never an addition.
     */
    function MergeRequestList(props) {
      const workspace = props.workspace
      const mrs = workspace.mrs || []

      if (!mrs.length) {
        const fallback = workspace.mrCreateUrl
          ? h('a', {
            className: 'dsh-sw-link-row dsh-sw-create',
            href: workspace.mrCreateUrl,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: workspace.mrCreateUrl,
          }, h(IconMr, { size: 12 }), '新建 MR')
          : h('span', { className: 'dsh-sw-note' }, '暂无 MR')
        return h('div', { className: 'dsh-sw-mrs' }, fallback)
      }

      const ordered = mrs.slice().sort(function (left, right) {
        return MR_ORDER[mrState(left)] - MR_ORDER[mrState(right)]
      })
      return h('div', null,
        h('div', { className: 'dsh-sw-row' },
          h('h4', { className: 'dsh-sw-section-title' }, '变更请求'),
          h('span', { className: 'dsh-sw-count' }, mrs.length)),
        h('div', { className: 'dsh-sw-mrs' }, ordered.map(function (mr) {
          const state = mrState(mr)
          const label = mrStateText(mr) || (props.pending ? '查询中' : '状态未知')
          const branch = mr.branch || ''
          return h('a', {
            key: mr.url,
            className: 'dsh-sw-link-row dsh-sw-mr',
            'data-state': state || undefined,
            href: mr.url,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: [mrLabel(mr), branch, label, mr.url].filter(Boolean).join(' · '),
            onClick: function (event) {
              if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
              if (props.onOpenMergeRequest(mr.url)) event.preventDefault()
            },
          },
          h('span', { className: 'dsh-sw-row dsh-sw-mono dsh-sw-mr-iid' },
            h(IconMr, { size: 12, className: 'dsh-sw-ico' }), mrLabel(mr)),
          h('span', { className: 'dsh-sw-mono dsh-sw-ellipsis dsh-sw-mr-branch' }, branch),
          h('span', { className: 'dsh-sw-mr-state' }, label))
        })))
    }

    /**
     * The TAPD work items this session named. They are links and nothing more:
     * the plugin holds no TAPD credential, so it shows the type and the number
     * the user pasted and lets the browser do the rest.
     */
    function TapdList(props) {
      const links = props.links || []
      if (!links.length) return null
      return h('section', { className: 'dsh-sw-tapd', 'aria-label': '本会话 TAPD' },
        h('div', { className: 'dsh-sw-row dsh-sw-tapd-head' },
          h('h3', { className: 'dsh-sw-section-title' }, '本会话 TAPD'),
          h('span', { className: 'dsh-sw-count' }, links.length)),
        links.map(function (link) {
          const text = TAPD_KIND_TEXT[link.kind] || '链接'
          return h('a', {
            key: link.kind + ':' + link.id,
            className: 'dsh-sw-link-row',
            href: link.url,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: text + ' · ' + link.url,
          },
            h('span', { className: 'dsh-sw-tapd-kind' }, text),
            h('span', { className: 'dsh-sw-mono dsh-sw-ellipsis' }, '#' + link.id),
            h('span', { className: 'dsh-sw-spacer' }),
            h('span', { className: 'dsh-sw-ico' }, h(IconExternal, { size: 11 })))
        }))
    }

    function WorkspaceCard(props) {
      const workspace = props.workspace
      const branch = branchLabel(workspace)
      const extraBranches = strayBranches(workspace)
      const suffix = ' · ' + workspace.worktreeName
      const sharedBranchName = workspace.isWorktree && workspace.worktreeName === workspace.branch
      const name = sharedBranchName && workspace.name.endsWith(suffix)
        ? workspace.name.slice(0, -suffix.length)
        : workspace.name

      return h('article', { className: 'dsh-sw-card', 'data-current': workspace.current || undefined },
        h('div', { className: 'dsh-sw-row dsh-sw-card-heading' },
          h('div', { className: 'dsh-sw-card-title' },
            h('div', { className: 'dsh-sw-row' },
              h(IconFolder, { size: 14, className: 'dsh-sw-ico' }),
              h('h3', { className: 'dsh-sw-name dsh-sw-ellipsis', title: workspace.name }, name)),
            workspace.current || workspace.isWorktree
              ? h('div', { className: 'dsh-sw-card-tags' },
                workspace.current ? h('span', { className: 'dsh-sw-current' }, '当前') : null,
                workspace.isWorktree ? h('span', null, '工作树') : null)
              : null,
            h('div', { className: 'dsh-sw-row dsh-sw-branch' },
              h(IconBranch, { size: 12, className: 'dsh-sw-ico' }),
              h('span', { className: 'dsh-sw-mono dsh-sw-ellipsis', title: '检出分支 · ' + branch }, branch))),
          h(CopyButton, { text: workspace.path, title: '复制工作区路径' }),
          h('button', {
            type: 'button',
            className: 'dsh-sw-icon-btn',
            title: '隐藏工作区',
            'aria-label': '隐藏工作区 ' + workspace.name,
            disabled: props.changingHidden,
            onClick: function () { props.onHide(workspace) },
          }, h(IconEyeOff, { size: 12 }))),

        h(MergeRequestList, {
          workspace: workspace,
          pending: props.pending,
          onOpenMergeRequest: props.onOpenMergeRequest,
        }),
        h('details', { className: 'dsh-sw-details' },
          h('summary', { className: 'dsh-sw-disclosure' },
            '详情', h(IconChevron, { size: 13, className: 'dsh-sw-chevron' })),
          h('dl', { className: 'dsh-sw-detail-list' },
            h('dt', null, '路径'), h('dd', { className: 'dsh-sw-mono' }, workspace.path),
            workspace.remote ? h(React.Fragment, null,
              h('dt', null, '远端'),
              h('dd', null, h('a', {
                className: 'dsh-sw-remote dsh-sw-mono',
                href: workspace.remote.webBase,
                target: '_blank',
                rel: 'noreferrer noopener',
              }, workspace.remote.host + '/' + workspace.remote.projectPath))) : null,
            extraBranches.length ? h(React.Fragment, null,
              h('dt', null, '其他分支'),
              h('dd', { className: 'dsh-sw-mono' }, extraBranches.join(' · '))) : null)))
    }

    /* ---------------------------------------------------------------- */
    /* sidebar body                                                      */
    /* ---------------------------------------------------------------- */

    /**
     * The body of this plugin's right-Sidebar tab. The host hands every session
     * seat its `sessionId`, so one body instance knows which session it draws.
     */
    function WorkspaceSidebar(props) {
      const sessionId = props.sessionId || ''
      const loaded = useWorkspaceState(sessionId)
      const state = loaded.state
      const value = state.value
      const workspaces = (value && value.workspaces) || []
      const tapd = (value && value.tapd) || []
      const hidden = (value && value.hidden) || []
      const error = state.phase === 'error' ? state.error : ''
      const loading = state.phase === 'loading' || state.phase === 'idle'
      const [showHidden, setShowHidden] = React.useState(false)
      const [actionError, setActionError] = React.useState('')
      const [changingHidden, setChangingHidden] = React.useState(false)
      const [undo, setUndo] = React.useState(null)

      async function setWorkspaceHidden(key, name, next) {
        if (!key || changingHidden) return
        setChangingHidden(true)
        setActionError('')
        try {
          await postHidden(key, next)
          if (next) setUndo({ key: key, name: name })
          else setUndo(function (previous) { return previous?.key === key ? null : previous })
          await loaded.reload()
        } catch (failure) {
          setActionError('操作失败 · ' + String(failure.message || failure))
        } finally {
          setChangingHidden(false)
        }
      }

      const visibleWorkspaces = workspaces.slice().sort(function (left, right) {
        return Number(Boolean(right.current)) - Number(Boolean(left.current))
      })
      const requests = new Map()
      for (const workspace of workspaces) {
        for (const mr of workspace.mrs || []) {
          if (!requests.get(mr.url)) requests.set(mr.url, mrState(mr))
        }
      }
      const openCount = Array.from(requests.values()).filter(function (status) { return status === 'opened' }).length

      let body
      if (!workspaces.length) {
        let title = '此会话没有 Git 工作区'
        let description = value?.cwd || ''
        if (loading && !value) {
          title = '正在定位工作区…'
        } else if (error && !value) {
          title = '无法加载工作区'
          description = error
        } else if (value?.gitAvailable === false) {
          title = '本机没有可用的 Git'
          description = '安装 Git 后刷新即可查看分支和 MR。'
        } else if (hidden.length) {
          title = '没有可显示的工作区'
          description = '可在「已隐藏」中恢复工作区。'
        }
        body = h('div', { className: 'dsh-sw-empty', role: error && !value ? 'alert' : 'status' },
          h('strong', null, title),
          description ? h('span', { className: 'dsh-sw-note' }, description) : null)
      } else {
        body = visibleWorkspaces.map(function (workspace) {
          return h(WorkspaceCard, {
            key: workspace.id,
            workspace: workspace,
            pending: value.pending,
            changingHidden: changingHidden,
            onOpenMergeRequest: props.onOpenMergeRequest,
            onHide: function (item) { setWorkspaceHidden(hiddenKeyOf(item), item.name, true) },
          })
        })
      }

      const hiddenBlock = hidden.length
        ? h('details', {
          className: 'dsh-sw-details dsh-sw-hidden',
          open: showHidden,
          onToggle: function (event) { setShowHidden(event.currentTarget.open) },
        },
          h('summary', { className: 'dsh-sw-disclosure' },
            h(IconEyeOff, { size: 13 }),
            '已隐藏 ' + hidden.length + ' 个',
            h(IconChevron, { size: 13, className: 'dsh-sw-chevron' })),
          hidden.map(function (entry) {
            return h('div', { className: 'dsh-sw-row dsh-sw-hidden-row', key: entry.key },
              h('span', { className: 'dsh-sw-ellipsis dsh-sw-spacer', title: entry.key }, entry.name),
              h('button', {
                type: 'button',
                className: 'dsh-sw-icon-btn',
                title: '恢复显示',
                'aria-label': '恢复显示 ' + entry.name,
                disabled: changingHidden,
                onClick: function () { setWorkspaceHidden(entry.key, entry.name, false) },
              }, h(IconEye, { size: 13 })))
          }))
        : null

      return h('div', { className: 'dsh-sw-side' },
        h('div', { className: 'dsh-sw-head' },
          h('div', null,
            h('h2', { className: 'dsh-sw-title' }, '本会话的工作区'),
            value ? h('div', { className: 'dsh-sw-overview' },
              h('span', null, workspaces.length + ' 个工作区'),
              h('span', null, '· ' + requests.size + ' 个 MR'),
              openCount ? h('span', { className: 'dsh-sw-open-count' }, '· ' + openCount + ' 个待合并') : null) : null),
          h('button', {
            type: 'button',
            className: 'dsh-sw-icon-btn',
            title: loading ? '正在刷新' : '刷新',
            'aria-label': '刷新工作区信息',
            disabled: loading,
            onClick: function () { loaded.reload() },
          }, h(IconRefresh, { size: 15 }))),
        error && value ? h('div', { className: 'dsh-sw-note dsh-sw-notice', role: 'alert', 'data-error': true },
          '刷新失败 · ' + error) : null,
        actionError ? h('div', { className: 'dsh-sw-note dsh-sw-notice', role: 'alert', 'data-error': true },
          actionError) : null,
        undo ? h('div', { className: 'dsh-sw-row dsh-sw-notice' },
          h('span', { className: 'dsh-sw-ellipsis dsh-sw-spacer', role: 'status', title: undo.name },
            '已隐藏 ' + undo.name),
          h('button', {
            type: 'button',
            className: 'dsh-sw-text-btn',
            disabled: changingHidden,
            onClick: function () { setWorkspaceHidden(undo.key, undo.name, false) },
          }, '撤销')) : null,
        h('div', { className: 'dsh-sw-body' }, body, h(TapdList, { links: tapd }), hiddenBlock),
        value ? h('div', { className: 'dsh-sw-foot' }, '来自会话日志 · 本地 Git · glab/gh') : null)
    }

    /* ---------------------------------------------------------------- */
    /* chip                                                              */
    /* ---------------------------------------------------------------- */

    function WorkspaceChip(props) {
      const sessionId = props.sessionId || ''
      const loaded = useWorkspaceState(sessionId)
      const state = loaded.state

      const value = state.value
      const workspaces = (value && value.workspaces) || []
      const multi = workspaces.length > 1

      const tone = state.phase === 'error' && !value ? 'danger' : (!workspaces.length ? 'muted' : undefined)
      let icon = h(IconBranch, { size: 13 })
      let label = ''
      let showDot = false

      // The label is always the same word: names, branch and counts live in the
      // tooltip, so the chip keeps one width whatever the session is bound to.
      if (!workspaces.length) {
        if (state.phase === 'loading' && !value) {
          label = '定位工作区…'
        } else if (state.phase === 'error' && !value) {
          icon = h(IconAlert, { size: 13 })
          label = '工作区不可用'
        } else {
          icon = h(IconFolder, { size: 13 })
          label = '工作区'
        }
      } else if (!multi) {
        label = '工作区'
        showDot = Boolean(workspaces[0].mrs && workspaces[0].mrs.length)
      } else {
        icon = h(IconLayers, { size: 13 })
        label = '工作区'
        showDot = workspaces.some(function (workspace) { return workspace.mrs && workspace.mrs.length })
      }

      const hiddenCount = (value && value.hidden && value.hidden.length) || 0
      const tip = workspaces.length === 1
        ? '工作区：' + workspaces[0].name + ' · ' + branchLabel(workspaces[0])
        : workspaces.length
          ? '工作区：' + workspaceSummary(workspaces)
          : (state.phase === 'error'
            ? state.error
            : hiddenCount
              ? '工作区：已隐藏 ' + hiddenCount + ' 个'
              : (value && value.cwd ? '工作区：' + value.cwd + '（非 Git）' : '本会话涉及的工作区'))

      // The host draws the column; the chip only asks it to show this plugin's tab.
      return h('button', {
        type: 'button',
        className: 'dsh-sw-chip',
        'data-tone': tone,
        title: tip,
        onClick: function () { props.onOpen() },
      },
        h('span', { className: 'dsh-sw-chip-ico' }, icon),
        h('span', { className: 'dsh-sw-chip-name' }, label),
        showDot ? h('span', { className: 'dsh-sw-dot', title: '有 MR 地址' }) : null)
    }

    /* ---------------------------------------------------------------- */
    /* registration                                                      */
    /* ---------------------------------------------------------------- */

    function registerForgeDefaults(slots, locale) {
      const appliedRevisions = new WeakMap()
      const translate = locale.bind('forgePanel')
      const subscribeLocale = listener => locale.subscribe(listener)
      const localeRevision = () => locale.getSnapshot().revision
      let source
      let unregister

      function sync() {
        const entry = slots.entries(PANE_SLOT).find(function (candidate) {
          return candidate.options.key === FORGE_CHANGES_KEY && candidate.locale === 'forgePanel'
        })
        if (source === entry) return
        source = entry
        unregister?.()
        unregister = undefined
        if (!entry) return

        function ForgeChanges(props) {
          const { tab } = props.useTabInfo()
          const { revision, params } = tab.navigation
          const choices = props.useStore(store => store.byTab[tab.id])
          const localeVersion = React.useSyncExternalStore(subscribeLocale, localeRevision)
          const t = React.useMemo(() => (key, values) => translate(key, values), [localeVersion])

          React.useEffect(function () {
            // Forge creates the store entry when it applies the navigation.
            if (!params?.sessionWorkspacesReview || !tab.visible || choices?.navigated !== revision
              || appliedRevisions.get(tab.signal) === revision) return
            appliedRevisions.set(tab.signal, revision)
            if (!choices.hideTests) props.actions.toggledTests(tab.id)
          }, [params, tab, choices, revision, props.actions])

          return h(entry.component, { ...props, t: t })
        }

        // Keep the source's injection and store. Bind translations here so
        // other Forge wrappers can still identify their own source by locale.
        unregister = slots.register({
          name: PANE_SLOT,
          key: FORGE_CHANGES_KEY,
          priority: (entry.options.priority ?? 0) - 1,
          inject: entry.inject,
          store: entry.store,
        }, ForgeChanges)
      }

      return slots.inject(PANE_SLOT, function () {
        const unsubscribe = slots.subscribe(PANE_SLOT, sync)
        sync()
        return function () {
          unsubscribe()
          unregister?.()
        }
      })
    }

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(injectStyle, 'session-workspaces: styles')

        let openForgeReview
        ctx.inject(['remote', 'remote.forgePanel', 'sidebarRight', 'locale'], function (scope) {
          scope.effect(() => registerForgeDefaults(scope.slots, scope.locale), 'session-workspaces: Forge defaults')
          openForgeReview = async function (sessionId, url) {
            const result = await scope.remote.forgePanel.track(sessionId, url)
            if (!result.ok) throw new Error('DSH 无法打开这个 MR，请检查 Forge 和代码托管平台连接。')
            if (scope.sidebarRight.mounted.getSnapshot() !== sessionId) return
            const address = 'dsh-resource://forge-changes/'
              + encodeURIComponent(sessionId) + '/change/' + encodeURIComponent(url)
            scope.sidebarRight.openResource(address, {
              destination: 'sidebar',
              params: { sessionWorkspacesReview: true },
            })
          }
          return function () { openForgeReview = undefined }
        })

        const openSidebar = function () {
          const sidebar = ctx.get('sidebarRight')
          if (!sidebar) return
          try {
            // openTab expands the column and reveals the tab itself; toggling the
            // Sidebar on top of that would collapse it again on a second click.
            sidebar.openTab(TAB_KIND)
          } catch (error) {
            console.warn('[session-workspaces] 打开右侧栏失败：', error)
          }
        }

        const openMergeRequest = function (sessionId, url) {
          if (!openForgeReview || !sessionId) return false
          openForgeReview(sessionId, url).catch(function (error) {
            console.warn('[session-workspaces] Forge 无法打开 MR，改用浏览器打开：', error)
            window.open(url, '_blank', 'noopener,noreferrer')
          })
          return true
        }

        // The tab type is what openTab names; the body registers under its id,
        // which is how the host routes a tab of this type to this module.
        ctx.effect(function () {
          return ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            priority: 'extension',
            keepMounted: true,
            title: function () { return '工作区' },
            guide: [{
              id: 'session-workspaces',
              order: 30,
              title: function () { return '工作区' },
              description: function () { return '本会话涉及的工作区、分支、MR 与 TAPD 链接' },
            }],
          })
        }, 'session-workspaces: sidebar tab type')

        // key must equal the id registered above; the host keys the body by it.
        ctx.effect(function () {
          return ctx.slots.inject(PANE_SLOT, function () {
            return ctx.slots.register({
              name: PANE_SLOT,
              key: TAB_ID,
            }, function (props) {
              return h(WorkspaceSidebar, {
                ...props,
                onOpenMergeRequest: function (url) {
                  return openMergeRequest(props.sessionId, url)
                },
              })
            })
          })
        }, 'session-workspaces: sidebar tab body')

        ctx.slots.inject('conversation.session.header.utilities', function () {
          ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'session-workspaces',
            order: 1,
            inject: function (sessionId) { return { sessionId: sessionId } },
          }, function (props) {
            return h(WorkspaceChip, { sessionId: props.sessionId, onOpen: openSidebar })
          })
        })
      },
    }
  },
})
