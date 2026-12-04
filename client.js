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
      '.dsh-sw-chip-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px;color:var(--dsw-alias-label-tertiary);font-family:' + MONO + ';font-size:11px}',
      '.dsh-sw-chip-sep{flex:0 0 auto;width:1px;height:11px;background:var(--dsw-alias-border-l2)}',
      '.dsh-sw-dot{flex:0 0 auto;width:6px;height:6px;border-radius:999px;background:var(--dsw-alias-state-success-primary)}',

      // The Sidebar pane's body: a fixed header strip, the scrolling cards, a footer line.
      '.dsh-sw-side{display:flex;flex-direction:column;box-sizing:border-box;gap:8px;height:100%;min-height:0;padding:10px;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.45}',
      '.dsh-sw-head{flex:0 0 auto;display:flex;align-items:center;gap:6px;height:22px}',
      '.dsh-sw-title{font-weight:600}',
      '.dsh-sw-count{color:var(--dsw-alias-label-tertiary);font-size:11px}',
      '.dsh-sw-spacer{flex:1 1 auto;min-width:0}',
      '.dsh-sw-body{flex:1 1 auto;display:flex;flex-direction:column;gap:8px;min-height:0;overflow-y:auto;overscroll-behavior:contain}',

      '.dsh-sw-card{display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}',
      '.dsh-sw-row{display:flex;align-items:center;gap:6px;min-width:0}',
      '.dsh-sw-row[data-dim=true]{color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600}',
      '.dsh-sw-ico{flex:0 0 auto;display:inline-flex;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-tag{flex:0 0 auto;padding:0 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:15px}',
      '.dsh-sw-tag[data-live=true]{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}',
      '.dsh-sw-branch{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-family:' + MONO + ';font-size:11px}',
      '.dsh-sw-mono{font-family:' + MONO + ';font-size:11px}',
      '.dsh-sw-ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      // Requests are a list, not a row of pills: one repository can be worked on
      // through several branches at once, and pills of uneven width wrap into a
      // ragged pile where the eye cannot compare them. One line per request
      // lines the numbers up and leaves room for the branch and the state.
      '.dsh-sw-mrs{display:flex;flex-direction:column;gap:1px;min-width:0;margin:1px -4px -2px}',
      '.dsh-sw-mr{display:flex;align-items:center;gap:6px;min-width:0;height:22px;padding:0 6px;border-radius:6px;color:var(--dsw-alias-label-secondary);text-decoration:none;font-size:11px;line-height:1}',
      '.dsh-sw-mr:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsh-sw-mr:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px}',
      '.dsh-sw-mr .dsh-sw-ico{color:inherit;opacity:.75}',
      '.dsh-sw-mr-iid{flex:0 0 auto;font-family:' + MONO + ';font-size:11px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      // The branch takes what the number and the state leave, so the union of
      // all lines stays aligned however long the names are.
      '.dsh-sw-mr-branch{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:' + MONO + ';font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-mr-state{flex:0 0 auto;font-size:10px;color:var(--dsw-alias-label-tertiary)}',
      // A merged request is history: the whole line steps back, so what still
      // waits for review is what the eye lands on. Colour carries that state on
      // the right-hand word, which is the same signal the 当前 tag uses.
      '.dsh-sw-mr[data-state=merged]{color:var(--dsw-alias-label-tertiary)}',
      '.dsh-sw-mr[data-state=merged] .dsh-sw-mr-iid{color:var(--dsw-alias-label-tertiary);font-weight:400}',
      '.dsh-sw-mr[data-state=merged] .dsh-sw-mr-branch{opacity:.7}',
      '.dsh-sw-mr[data-state=opened] .dsh-sw-mr-branch{color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-mr[data-state=opened] .dsh-sw-mr-state{color:var(--dsw-alias-state-success-primary)}',
      // The fallback is only there when the workspace has no request yet, so it
      // keeps its own dashed outline instead of stretching across the list.
      '.dsh-sw-mr[data-new=true]{align-self:flex-start;height:24px;padding:0 10px;border:1px dashed var(--dsw-alias-border-l2);font-family:inherit}',
      '.dsh-sw-mr[data-new=true]:hover{border-color:var(--dsw-alias-border-l3)}',
      '.dsh-sw-mr-empty{align-self:flex-start;font-family:' + MONO + ';color:var(--dsw-alias-label-tertiary)}',
      // The remote address is a link to the repository's own page.
      '.dsh-sw-remote{display:inline-flex;align-items:center;gap:4px;min-width:0;color:var(--dsw-alias-label-secondary);text-decoration:none;font-family:' + MONO + ';font-size:11px}',
      '.dsh-sw-remote:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}',
      '.dsh-sw-remote .dsh-sw-ico{color:inherit}',
      '.dsh-sw-icon-btn{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:20px;height:20px;padding:0;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
      '.dsh-sw-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsh-sw-hidden{flex:0 0 auto;display:flex;flex-direction:column;gap:4px}',
      '.dsh-sw-hidden-toggle{display:inline-flex;align-items:center;gap:4px;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:10.5px;cursor:pointer}',
      '.dsh-sw-hidden-toggle:hover{color:var(--dsw-alias-label-primary)}',
      '.dsh-sw-hidden-list{display:flex;flex-direction:column;gap:2px;max-height:132px;overflow-y:auto}',
      '.dsh-sw-hidden-row{display:flex;align-items:center;gap:6px;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:11px}',
      '.dsh-sw-hidden-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:' + MONO + ';font-size:11px}',
      '.dsh-sw-empty{display:flex;flex-direction:column;gap:6px;padding:16px 14px;border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}',
      '.dsh-sw-empty-title{color:var(--dsw-alias-label-secondary);font-size:12.5px;font-weight:500}',
      '.dsh-sw-empty-path{word-break:break-all}',
      '.dsh-sw-foot{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);font-size:10px}',
      // TAPD work items named in the session: a list of links, not pills, for the
      // same reason as the requests — the identifiers line up and stay scannable.
      '.dsh-sw-tapd{display:flex;flex-direction:column;gap:1px;min-width:0;margin-top:2px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-sw-tapd-head{display:flex;align-items:center;gap:6px;padding:0 4px 4px}',
      '.dsh-sw-tapd-title{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
      '.dsh-sw-tapd-row{display:flex;align-items:center;gap:6px;min-width:0;height:22px;padding:0 6px;border-radius:6px;color:var(--dsw-alias-label-secondary);text-decoration:none;font-size:11px;line-height:1}',
      '.dsh-sw-tapd-row:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsh-sw-tapd-row:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px}',
      '.dsh-sw-tapd-row .dsh-sw-ico{color:inherit;opacity:.75}',
      '.dsh-sw-tapd-kind{flex:0 0 auto;padding:0 5px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:14px}',
      '.dsh-sw-tapd-id{flex:0 0 auto;font-family:' + MONO + ';font-size:11px;color:var(--dsw-alias-label-primary)}',
    ].join('\n')

    /* ---------------------------------------------------------------- */
    /* helpers                                                           */
    /* ---------------------------------------------------------------- */

    function injectStyle() {
      if (typeof document === 'undefined') return () => {}
      if (document.getElementById(STYLE_ID)) return () => {}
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

    /**
     * Pending requests first: a merged one is a record of what the session
     * finished, so it belongs below the ones still worth opening.
     */
    function orderMergeRequests(mrs) {
      const pending = mrs.filter(function (mr) { return mrState(mr) !== 'merged' })
      const merged = mrs.filter(function (mr) { return mrState(mr) === 'merged' })
      return pending.concat(merged)
    }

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

    function iconProps(extra, size) {
      const props = Object.assign({}, ICON_BASE, extra || {})
      if (size) {
        props.width = size
        props.height = size
      }
      return props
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
          if (previous.value) return Object.assign({}, previous, { error: '' })
          return { phase: 'loading', value: null, error: '' }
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
          if (error && error.name === 'AbortError') return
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
      const mrs = (workspace && workspace.mrs) || []

      if (!mrs.length) {
        const fallback = workspace && workspace.mrCreateUrl
          ? h('a', {
            className: 'dsh-sw-mr',
            'data-new': true,
            href: workspace.mrCreateUrl,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: workspace.mrCreateUrl,
          }, h(IconMr, { size: 12 }), '新建 MR')
          : h('span', { className: 'dsh-sw-mr dsh-sw-mr-empty' }, h(IconMr, { size: 12 }), '暂无 MR')
        return h('div', { className: 'dsh-sw-mrs' }, fallback)
      }

      return h('div', { className: 'dsh-sw-mrs' },
        orderMergeRequests(mrs).map(function (mr) {
          const state = mrState(mr)
          const label = mrStateText(mr)
          const detail = label ? label + ' · ' + mr.url : mr.url
          return h('a', {
            key: mr.url,
            className: 'dsh-sw-mr',
            'data-state': state || undefined,
            href: mr.url,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: detail,
          },
          h('span', { className: 'dsh-sw-ico' }, h(IconMr, { size: 12 })),
          h('span', { key: 'iid', className: 'dsh-sw-mr-iid' }, mrLabel(mr)),
          mr.branch
            ? h('span', { key: 'branch', className: 'dsh-sw-mr-branch', title: mr.branch }, mr.branch)
            : null,
          label ? h('span', { key: 'state', className: 'dsh-sw-mr-state' }, label) : null)
        }))
    }

    /**
     * The TAPD work items this session named. They are links and nothing more:
     * the plugin holds no TAPD credential, so it shows the type and the number
     * the user pasted and lets the browser do the rest.
     */
    function TapdList(props) {
      const links = props.links || []
      if (!links.length) return null
      return h('div', { className: 'dsh-sw-tapd' },
        h('div', { className: 'dsh-sw-tapd-head' },
          h('span', { className: 'dsh-sw-tapd-title' }, '本会话的 TAPD'),
          h('span', { className: 'dsh-sw-count' }, links.length + ' 个')),
        links.map(function (link) {
          const text = TAPD_KIND_TEXT[link.kind] || '链接'
          return h('a', {
            key: link.kind + ':' + link.id,
            className: 'dsh-sw-tapd-row',
            href: link.url,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: text + ' · ' + link.url,
          },
            h('span', { className: 'dsh-sw-tapd-kind' }, text),
            h('span', { className: 'dsh-sw-tapd-id' }, '#' + link.id),
            h('span', { className: 'dsh-sw-spacer' }),
            h('span', { className: 'dsh-sw-ico' }, h(IconExternal, { size: 11 })))
        }))
    }

    function WorkspaceCard(props) {
      const workspace = props.workspace
      const hasRemote = Boolean(workspace.remote)
      const extraBranches = strayBranches(workspace)

      return h('div', { className: 'dsh-sw-card' },
        h('div', { className: 'dsh-sw-row' },
          h('span', { className: 'dsh-sw-ico' }, h(IconFolder, { size: 13 })),
          h('span', { className: 'dsh-sw-name', title: workspace.path }, workspace.name),
          workspace.current ? h('span', { className: 'dsh-sw-tag', 'data-live': true }, '当前') : null,
          workspace.isWorktree && workspace.worktreeName ? h('span', { className: 'dsh-sw-tag' }, '工作树 ' + workspace.worktreeName) : null,
          h('span', { className: 'dsh-sw-spacer' }),
          h(CopyButton, { text: workspace.path, title: '复制工作区路径' }),
          h('button', {
            type: 'button',
            className: 'dsh-sw-icon-btn',
            title: '不再展示这个工作区',
            'aria-label': '不再展示 ' + workspace.name,
            onClick: function () { props.onHide(workspace) },
          }, h(IconEyeOff, { size: 12 }))),

        h('div', { className: 'dsh-sw-row' },
          h('span', { className: 'dsh-sw-ico' }, h(IconBranch, { size: 12 })),
          h('span', { className: 'dsh-sw-branch', title: branchLabel(workspace) }, branchLabel(workspace)),
          extraBranches.length
            ? h('span', {
              className: 'dsh-sw-tag',
              title: '另有 ' + extraBranches.length + ' 个分支没有 MR：' + extraBranches.join(' · '),
            }, '+' + extraBranches.length + ' 分支')
            : null,
          workspace.detached && !workspace.branch ? h('span', { className: 'dsh-sw-tag' }, 'detached') : null),

        h('div', { className: 'dsh-sw-row', 'data-dim': true, title: workspace.path },
          h('span', { className: 'dsh-sw-ellipsis dsh-sw-mono' }, workspace.path)),

        // The address is the link itself, so no separate "open repository" button.
        hasRemote ? h('div', { className: 'dsh-sw-row' },
          h('a', {
            className: 'dsh-sw-remote',
            href: workspace.remote.webBase,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: workspace.remote.webBase,
          },
            h('span', { className: 'dsh-sw-ico' }, h(IconExternal, { size: 11 })),
            h('span', { className: 'dsh-sw-ellipsis' }, workspace.remote.host + '/' + workspace.remote.projectPath))) : null,

        h(MergeRequestList, { workspace: workspace }))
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
      const [showHidden, setShowHidden] = React.useState(false)
      const [actionError, setActionError] = React.useState('')

      const setWorkspaceHidden = React.useCallback(function (key, next) {
        if (!key) return
        setActionError('')
        postHidden(key, next).then(function () {
          loaded.reload()
        }).catch(function (failure) {
          setActionError(String((failure && failure.message) || failure))
        })
      }, [loaded.reload])

      let body
      if (!workspaces.length) {
        const loading = state.phase === 'loading' && !value
        const gitMissing = Boolean(value) && value.gitAvailable === false
        const allHidden = Boolean(value) && hidden.length > 0
        body = h('div', { className: 'dsh-sw-empty' },
          h('span', { className: 'dsh-sw-empty-title' },
            loading ? '正在定位工作区…' : allHidden ? '工作区都已隐藏' : gitMissing ? '本机没有可用的 git' : '这个会话没有涉及 git 仓库'),
          loading
            ? null
            : h('span', null,
              allHidden
                ? '在下方「已隐藏」里可以恢复。'
                : gitMissing
                  ? '安装 git 后刷新即可看到分支与 MR。'
                  : (value && value.cwd ? '会话工作目录不在任何 git 仓库里。' : '还没有读取到会话的工作目录。')),
          !loading && !allHidden && value && value.cwd
            ? h('span', { className: 'dsh-sw-empty-path dsh-sw-mono' }, value.cwd)
            : null)
      } else {
        // Every workspace is a card of its own: the pane scrolls, and the cards
        // need no switcher to stay readable at the column's width.
        body = workspaces.map(function (workspace) {
          return h(WorkspaceCard, {
            key: workspace.id,
            workspace: workspace,
            onHide: function (item) { setWorkspaceHidden(hiddenKeyOf(item), true) },
          })
        })
      }

      // Hidden entries are listed on demand: restoring one is the only way back,
      // and it must stay reachable even when every workspace is hidden.
      const hiddenBlock = hidden.length
        ? h('div', { className: 'dsh-sw-hidden' },
          h('button', {
            type: 'button',
            className: 'dsh-sw-hidden-toggle',
            title: showHidden ? '收起已隐藏的工作区' : '展开已隐藏的工作区',
            onClick: function () { setShowHidden(!showHidden) },
          },
            h(IconEyeOff, { size: 11 }),
            h('span', null, '已隐藏 ' + hidden.length + ' 个'),
            h('span', {
              className: 'dsh-sw-ico',
              style: { transform: showHidden ? 'rotate(180deg)' : 'none', transition: 'transform .12s ease' },
            }, h(IconChevron, { size: 11 }))),
          showHidden
            ? h('div', { className: 'dsh-sw-hidden-list' }, hidden.map(function (entry) {
              return h('div', { className: 'dsh-sw-hidden-row', key: entry.key },
                h('span', { className: 'dsh-sw-hidden-name', title: entry.key }, entry.name),
                h('button', {
                  type: 'button',
                  className: 'dsh-sw-icon-btn',
                  title: '恢复显示',
                  'aria-label': '恢复显示 ' + entry.name,
                  onClick: function () { setWorkspaceHidden(entry.key, false) },
                }, h(IconEye, { size: 12 })))
            }))
            : null)
        : null

      return h('div', { className: 'dsh-sw-side' },
        h('div', { className: 'dsh-sw-head' },
          h('span', { className: 'dsh-sw-title' }, '本会话的工作区'),
          h('span', { className: 'dsh-sw-count' },
            workspaces.length
              ? workspaces.length + ' 个'
              : (value && value.cwd && !hidden.length && baseName(value.cwd)) || ''),
          h('span', { className: 'dsh-sw-spacer' }),
          h('button', {
            type: 'button',
            className: 'dsh-sw-icon-btn',
            title: '刷新',
            'aria-label': '刷新工作区信息',
            onClick: function () { loaded.reload() },
          }, h(IconRefresh, { size: 12 }))),
        // The links sit under the cards inside the same scrolling body, so one
        // scroll reaches everything the session touched.
        h('div', { className: 'dsh-sw-body' }, body, h(TapdList, { links: tapd })),
        hiddenBlock,
        h('div', { className: 'dsh-sw-foot' },
          h('span', { className: 'dsh-sw-ellipsis' },
            actionError
              ? '操作失败：' + actionError
              : error
                ? '刷新失败：' + error
                : value && value.pending
                  ? '正在获取 MR 状态…'
                  : '来自会话日志、本地 git 与 glab/gh')))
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

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) injectStyle()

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
          return ctx.slots.inject('sidebar.right.pane.tab', function () {
            return ctx.slots.register({
              name: 'sidebar.right.pane.tab',
              key: TAB_ID,
            }, WorkspaceSidebar)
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
