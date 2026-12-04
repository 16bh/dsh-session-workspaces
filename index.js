/**
 * Host half of the session-workspaces plugin.
 *
 * Exposes one read-only route that answers, for one session:
 *   - which working directories / git repositories the session touched,
 *   - the current branch of each repository (plus detached-HEAD commits),
 *   - the merge-request (or pull-request) links mentioned in the session log.
 *
 * The client half renders that answer in the conversation header.
 */
import { execFile } from 'node:child_process'
import { accessSync, constants as fsConstants, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

export const name = 'dsh-session-workspaces'
export const inject = ['webServer', 'sessions', 'connection']

const ROUTE_PATH = '/session-workspaces/api/state'
const HIDDEN_ROUTE_PATH = '/session-workspaces/api/hidden'
const CONFIG_DIR = process.env.DSH_SESSION_WORKSPACES_DIR?.trim() || join(homedir(), '.dsh', 'session-workspaces')
const CONFIG_PATH = join(CONFIG_DIR, 'config.json')
const MAX_BODY_BYTES = 8 * 1024
const CACHE_TTL_MS = 20_000
const MAX_CACHE_ENTRIES = 24
const MAX_CANDIDATES = 24
const MAX_SCAN_CHARS = 12 * 1024 * 1024
const GIT_TIMEOUT_MS = 4_000
const NETWORK_TIMEOUT_MS = 8_000
const MAX_MRS_PER_WORKSPACE = 6
const REMOTE_TTL_MS = 5 * 60_000
const MR_HEAD_TTL_MS = 2 * 60_000
const MR_STATE_TTL_MS = 60_000
const MAX_REMOTE_CACHE = 128
const MAX_SCAN_ENTRIES = 24
const MAX_BACKGROUND_REFRESH = 2

/** Event types whose payload may carry a merge-request link. */
const SCANNED_EVENT_TYPES = new Set([
  'tool/call',
  'tool/ptc-dispatch',
  'tool/ptc-dispatch-start',
  'tool/result',
  'assistant/message',
  'user/message',
  'command/run',
  'command/done',
  'system/message',
  'developer/message',
])

/** Tool names whose arguments may name a working directory. */
const DIRECTORY_TOOL_NAMES = /(^|[-_.])(bash|shell|worktree|working-directory|working_directory|workspace)($|[-_.])/i
const DIRECTORY_ARG_KEYS = ['workdir', 'cwd', 'path', 'directory', 'repoPath', 'repositoryRoot']

/** Tool names whose arguments may name a file inside some repository. */
const FILE_TOOL_NAMES = /(^|[-_.])(read|write|edit|read_image|grep|glob|apply_patch)($|[-_.])/i
const FILE_ARG_KEYS = ['file_path', 'filePath', 'path']

/**
 * `cd <dir>` inside a shell command. Only entering a directory counts: a bare
 * `git -C <dir>` inspects the repository without working in it, so it must not
 * promote a directory into a workspace of its own.
 */
const CD_TARGET = /(?<![\w./-])cd\s+("([^"]+)"|'([^']+)'|([^\s;&|()]+))/g

/** Branches that are never the source branch of a merge request. */
const DEFAULT_BRANCH = /^(?:master|main|develop|dev|trunk|HEAD)$/

/** The branch a duplicate checkout of the same repository usually sits on. */
const CANONICAL_BRANCH = /^(?:master|main)$/i

/** Paths that are never a session workspace, however often they appear. */
const SYSTEM_PATH = /^(?:\/(?:usr|opt|bin|sbin|etc|tmp|var\/folders|private\/var|private\/tmp|nix|Library|Applications)(?:\/|$)|.*\/node_modules(?:\/|$))/

const URL_PATTERN = /https?:\/\/[^\s"'<>()\[\]{}|]+/g
const GITLAB_MR_PATTERN = /\/-\/merge_requests\/(\d+)(?!\d)/
const GITHUB_PR_PATTERN = /\/pull\/(\d+)(?!\d)/

/**
 * TAPD work-item links. Two generations of TAPD's web UI serve the same item —
 * `tapd_fe/<workspace>/story/detail/<id>` and `<workspace>/prong/stories/view/<id>` —
 * so the type is read off a path segment, never off the shape of the whole URL.
 * Only a full link on tapd.cn counts: a bare identifier is not a link, and an
 * unrecognised path (an iteration card, a saved view) is dropped rather than
 * guessed at.
 */
const TAPD_HOST = /(?:^|\.)tapd\.cn$/i
const TAPD_KINDS = [
  { kind: 'story', pattern: /(?:^|\/)(?:story|stories)\//i },
  { kind: 'bug', pattern: /(?:^|\/)(?:bug|bugtrace)\//i },
  { kind: 'task', pattern: /(?:^|\/)(?:task|tasks)\//i },
]
/** Chat text glues punctuation onto a URL; none of it belongs to the link. */
const URL_TAIL = /[.,;:!?*'"。，、；：！？）】》」』]+$/
const MAX_TAPD_LINKS = 20

export function apply(ctx) {
  const state = createState()

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    handler: (req, res) => handleRequest(ctx, state, req, res),
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: HIDDEN_ROUTE_PATH,
    handler: (req, res) => handleHiddenRequest(ctx, state, req, res),
  }))
}

/**
 * The panel asks for one session twice at a time — the header chip and the
 * Sidebar body each keep their own copy of the answer — and a burst of
 * background work is worse than one shared answer, so the whole state of the
 * plugin lives here: settled answers, the answer still being computed, and the
 * merge-request details still being fetched for an answer already sent.
 */
function createState() {
  return {
    answers: new Map(),
    pending: new Map(),
    refreshing: new Set(),
    queue: new Map(),
    running: 0,
    generation: 0,
  }
}

function resetState(state) {
  state.answers.clear()
  state.pending.clear()
  state.refreshing.clear()
  state.queue.clear()
  state.generation += 1
}

async function handleRequest(ctx, state, req, res) {
  let admitted = false
  try {
    admitted = isAdmitted(ctx, req)
  } catch (error) {
    return sendJson(res, 500, failure('admission_unavailable', String(error?.message ?? error)))
  }
  if (!admitted) return sendJson(res, 403, failure('forbidden', '这个接口仅对本机 DSH 界面开放'))

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, failure('method_not_allowed', '仅支持 GET'))
  }

  let sessionId = ''
  try {
    sessionId = new URL(req.url ?? '/', 'http://dsh.internal').searchParams.get('sessionId') ?? ''
  } catch {
    sessionId = ''
  }
  if (!sessionId) return sendJson(res, 400, failure('bad_request', '缺少 sessionId'))

  const session = ctx.sessions.get(sessionId)
  if (!session) return sendJson(res, 404, failure('not_found', '找不到这个会话'))

  const key = sessionId + ':' + String(session.seq ?? 0)

  let value
  try {
    value = await answerFor(state, key, session)
  } catch (error) {
    return sendJson(res, 500, failure('internal_error', String(error?.message ?? error)))
  }

  sendJson(res, 200, { ok: true, value })
}

/**
 * One answer per session revision, however many requests ask for it at once:
 * the chip and the Sidebar body ask for the same session in the same tick, and
 * the second caller must join the computation already running rather than start
 * a scan and a set of git calls of its own.
 */
function answerFor(state, key, session) {
  const cached = state.answers.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    // Asked again while the merge-request details were still on their way:
    // keep that work scheduled instead of only remembering it was needed.
    if (cached.value?.pending) refreshInBackground(state, key, session)
    return Promise.resolve(cached.value)
  }

  const running = state.pending.get(key)
  if (running) return running

  const promise = inspectSession(session, 'fast')
    .then((value) => {
      rememberAnswer(state, key, value)
      if (value.pending) refreshInBackground(state, key, session)
      return value
    })
    .finally(() => {
      state.pending.delete(key)
    })
  state.pending.set(key, promise)
  return promise
}

function rememberAnswer(state, key, value) {
  state.answers.delete(key)
  state.answers.set(key, { at: Date.now(), value })
  while (state.answers.size > MAX_CACHE_ENTRIES) {
    const oldest = state.answers.keys().next()
    if (oldest.done) break
    state.answers.delete(oldest.value)
  }
}

/**
 * Merge-request state and source branches live on the platform, so reading them
 * costs seconds. The first answer is sent without them and this fills them in:
 * the client asks again as soon as it sees `pending`, so the badge appears a
 * moment later instead of holding the whole panel behind the network.
 *
 * Two at a time — the session list is easier to click through than the platform
 * is to answer — and one job per session revision, so a burst of requests joins
 * the work instead of multiplying it.
 */
function refreshInBackground(state, key, session) {
  if (state.refreshing.has(key) || state.queue.has(key)) return
  const generation = state.generation
  state.queue.set(key, () => {
    inspectSession(session, 'full')
      .then((value) => {
        // A hidden-workspace change rebuilt the answers this was computed from.
        if (state.generation !== generation) return
        rememberAnswer(state, key, value)
      })
      .catch(() => {})
      .finally(() => {
        state.refreshing.delete(key)
        state.running -= 1
        pumpRefresh(state)
      })
  })
  pumpRefresh(state)
}

function pumpRefresh(state) {
  while (state.running < MAX_BACKGROUND_REFRESH && state.queue.size) {
    const next = state.queue.entries().next()
    if (next.done) return
    state.queue.delete(next.value[0])
    state.refreshing.add(next.value[0])
    state.running += 1
    next.value[1]()
  }
}

/* ------------------------------------------------------------------ */
/* admission                                                           */
/* ------------------------------------------------------------------ */

function isAdmitted(ctx, req) {
  const connection = ctx.connection ?? ctx.get?.('connection')
  if (!connection) return false

  let authentication
  try {
    authentication = ctx.get?.('connection.authentication')
  } catch {
    authentication = undefined
  }

  const refused = (verdict) => verdict !== null && typeof verdict === 'object' && 'rejection' in verdict

  if (typeof connection.requestRejection === 'function') {
    return connection.requestRejection(req) === undefined
  }
  if (typeof connection.admit === 'function') {
    return !refused(connection.admit(req, authentication))
  }
  throw new TypeError('connection exposes neither requestRejection nor admit')
}

function sendJson(res, status, body) {
  try {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(body))
  } catch {
    /* the client may have gone away already */
  }
}

function failure(code, message) {
  return { ok: false, error: { code, message } }
}

/* ------------------------------------------------------------------ */
/* hidden workspaces                                                   */
/* ------------------------------------------------------------------ */

/**
 * A workspace can be kept out of the panel even though the session touched it:
 * a repository the session only brushed past is noise next to the one it is
 * working in. The list lives in the plugin's own config file, so the panel's
 * hide button and a hand-edited JSON share one source of truth.
 */
async function handleHiddenRequest(ctx, state, req, res) {
  let admitted = false
  try {
    admitted = isAdmitted(ctx, req)
  } catch (error) {
    return sendJson(res, 500, failure('admission_unavailable', String(error?.message ?? error)))
  }
  if (!admitted) return sendJson(res, 403, failure('forbidden', '这个接口仅对本机 DSH 界面开放'))

  if (req.method !== 'POST') {
    return sendJson(res, 405, failure('method_not_allowed', '仅支持 POST'))
  }

  let body
  try {
    body = await readJsonBody(req)
  } catch {
    return sendJson(res, 400, failure('bad_request', '请求体不是合法 JSON'))
  }

  const key = typeof body?.key === 'string' ? body.key.trim() : ''
  if (!key) return sendJson(res, 400, failure('bad_request', '缺少 key'))
  if (typeof body?.hidden !== 'boolean') return sendJson(res, 400, failure('bad_request', '缺少 hidden'))

  const current = readHidden()
  const next = body.hidden
    ? (current.includes(key) ? current : current.concat(key))
    : current.filter((entry) => entry !== key)

  try {
    writeHidden(next)
  } catch (error) {
    return sendJson(res, 500, failure('write_failed', String(error?.message ?? error)))
  }

  // Every cached answer was filtered with the previous list.
  resetState(state)
  sendJson(res, 200, { ok: true, value: { hidden: next } })
}

function readJsonBody(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    let body = ''
    let settled = false
    // Settle once, and keep reading: destroying the request would take the
    // 400 down with the socket.
    const settle = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }
    req.setEncoding('utf8')
    req.on('data', (chunk) => {
      if (settled) return
      body += chunk
      if (body.length > MAX_BODY_BYTES) settle(rejectPromise, new Error('body too large'))
    })
    req.on('end', () => {
      if (settled) return
      try {
        settle(resolvePromise, JSON.parse(body || '{}'))
      } catch (error) {
        settle(rejectPromise, error)
      }
    })
    req.on('error', (error) => settle(rejectPromise, error))
  })
}

/** Entries may name a workspace by its name, its path, or its remote project path. */
function readHidden() {
  let parsed = null
  try {
    parsed = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
  } catch {
    return []
  }
  const list = Array.isArray(parsed?.hidden) ? parsed.hidden : []
  const seen = new Set()
  const hidden = []
  for (const entry of list) {
    if (typeof entry !== 'string') continue
    const key = entry.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    hidden.push(key)
  }
  return hidden
}

function writeHidden(hidden) {
  mkdirSync(CONFIG_DIR, { recursive: true })
  const temp = CONFIG_PATH + '.tmp'
  writeFileSync(temp, JSON.stringify({ hidden }, null, 2) + '\n', 'utf8')
  renameSync(temp, CONFIG_PATH)
}

function normalizeKey(value) {
  return String(value).trim().replace(/^~(?=\/|$)/, homedir()).replace(/\/+$/, '')
}

function identityKeys(workspace) {
  const keys = [
    workspace.name,
    workspace.path,
    workspace.repositoryPath,
    basename(workspace.path),
    workspace.repositoryPath ? basename(workspace.repositoryPath) : '',
  ]
  if (workspace.remote) {
    keys.push(
      workspace.remote.projectPath,
      basename(workspace.remote.projectPath),
      workspace.remote.host + '/' + workspace.remote.projectPath,
    )
  }
  return keys.filter(Boolean).map(normalizeKey)
}

function isHidden(workspace, hidden) {
  if (!hidden.length) return false
  const keys = identityKeys(workspace)
  return hidden.some((entry) => keys.includes(normalizeKey(entry)))
}

/** `name` is what the panel shows; `key` is the entry to drop when restoring. */
function describeHiddenEntry(key) {
  return { key, name: basename(normalizeKey(key)) || key }
}

/* ------------------------------------------------------------------ */
/* session inspection                                                  */
/* ------------------------------------------------------------------ */

/**
 * The working directories and merge-request links a session mentions, read off
 * its log. The log is append-only, so this answer only ever grows: what was
 * scanned last time is kept per session and only the events appended since then
 * are read, which is what makes coming back to a long conversation cheap.
 */
const scanCache = new Map()

function scanSession(session) {
  const header = session.header ?? {}
  const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
  const sessionId = session.id ?? ''

  const previous = scanCache.get(sessionId)
  const reusable = Boolean(previous)
    && previous.length <= events.length
    && (previous.length === 0 || events[previous.length - 1] === previous.tail)

  const scan = reusable ? previous : {
    length: 0,
    tail: null,
    candidates: [],
    seen: new Set(),
    activeCwd: '',
    // The checkouts DSH itself created for this session: everything else the
    // session touched is context, these are the workspace the session runs in.
    sessionWorkspaces: new Set(),
    mrHits: [],
    hitIndex: 0,
    tapdHits: [],
    tapdIndex: 0,
    scanBudget: MAX_SCAN_CHARS,
  }

  if (!reusable) {
    scan.activeCwd = typeof header.cwd === 'string' ? header.cwd : ''
    addScanCandidate(scan, scan.activeCwd, 'session')
  }

  const addCandidate = (cwd, source) => addScanCandidate(scan, cwd, source)

  for (let index = scan.length; index < events.length; index += 1) {
    const event = events[index]
    const type = event?.type
    const data = event?.data
    if (type === 'working-directory/change') {
      const cwd = data?.cwd
      if (typeof cwd === 'string' && cwd) {
        scan.activeCwd = cwd
        addCandidate(cwd, 'directory')
      }
      continue
    }
    if (type === 'plugin:worktree/created') {
      if (typeof data?.path === 'string' && data.path) scan.sessionWorkspaces.add(safeRealpath(data.path))
      addCandidate(data?.path, 'worktree')
      addCandidate(data?.repositoryRoot, 'worktree')
      continue
    }
    // TAPD links come from the user's own words only: an assistant reply that
    // repeats a link is not the user naming a work item, and a tool result
    // carries whatever the tool happened to print. A PTC session does not change
    // this — what the user typed stays a user/message with the user as its source.
    if (type === 'user/message') {
      const spoken = userText(data)
      if (spoken) scan.tapdIndex = collectTapdLinks(spoken, scan.tapdHits, scan.tapdIndex)
    }
    // PTC sessions dispatch inner tool calls as their own events, and the
    // arguments there are already parsed objects; plain tool/call carries a JSON string.
    if (typeof data?.name === 'string' && data?.arguments !== undefined) {
      collectToolDirectories(data.name, data.arguments, addCandidate)
    }
    if (scan.scanBudget <= 0 || !SCANNED_EVENT_TYPES.has(type)) continue
    const text = safeJson(data)
    if (!text) continue
    scan.scanBudget -= text.length
    scan.hitIndex = collectMergeRequests(text, scan.mrHits, scan.hitIndex)
  }

  scan.length = events.length
  scan.tail = events.length ? events[events.length - 1] : null

  scanCache.delete(sessionId)
  scanCache.set(sessionId, scan)
  while (scanCache.size > MAX_SCAN_ENTRIES) {
    const oldest = scanCache.keys().next()
    if (oldest.done) break
    scanCache.delete(oldest.value)
  }

  // A copy: a later append extends the kept entry, and a caller still waiting on
  // git must not see its candidate list grow underneath it.
  return {
    candidates: scan.candidates.slice(),
    mrHits: scan.mrHits.slice(),
    tapd: scan.tapdHits.slice(),
    activeCwd: scan.activeCwd,
    headerCwd: typeof header.cwd === 'string' ? header.cwd : '',
    sessionWorkspaces: new Set(scan.sessionWorkspaces),
  }
}

function addScanCandidate(scan, cwd, source) {
  if (typeof cwd !== 'string') return
  const trimmed = cwd.trim()
  if (!trimmed || !isAbsolute(trimmed)) return
  const resolved = resolve(trimmed)
  if (scan.seen.has(resolved)) return
  scan.seen.add(resolved)
  if (scan.candidates.length >= MAX_CANDIDATES) return
  scan.candidates.push({ cwd: resolved, source })
}

/**
 * `mode` decides how far the answer goes: 'fast' answers from the caches only
 * and reports itself `pending` when a merge request is not in them yet, 'full'
 * goes to the platform. The panel renders the fast answer first and the full one
 * a moment later, so the conversation list never waits on `git ls-remote` or on
 * `glab`.
 */
async function inspectSession(session, mode) {
  const scan = scanSession(session)
  const meta = { online: mode === 'full', pending: false }

  const gitAvailable = await detectGit()
  const groups = new Map()

  if (gitAvailable) {
    // One call per candidate, all at once: each is a process, and 24 of them in
    // a row cost more than their answers are worth.
    const resolved = await Promise.all(scan.candidates.map(async (candidate) => {
      if (!isDirectory(candidate.cwd)) return null
      const toplevel = await git(['rev-parse', '--show-toplevel'], candidate.cwd)
      return toplevel ? { candidate, root: safeRealpath(toplevel) } : null
    }))
    for (const entry of resolved) {
      if (!entry) continue
      let group = groups.get(entry.root)
      if (!group) {
        group = { path: entry.root, cwds: [], sources: new Set() }
        groups.set(entry.root, group)
      }
      if (!group.cwds.includes(entry.candidate.cwd)) group.cwds.push(entry.candidate.cwd)
      group.sources.add(entry.candidate.source)
    }
  }

  const activeRoot = scan.activeCwd ? safeRealpath(scan.activeCwd) : ''
  const workspaces = await Promise.all(
    [...groups.values()].map((group) => describeWorkspace(group, scan.mrHits, activeRoot, scan.sessionWorkspaces, meta)),
  )
  // Both helpers return what they kept: dropping a checkout builds a new array,
  // so its result has to be the one returned, not the array passed in.
  const matched = preferSessionWorkspace(dropSupersededCheckouts(workspaces))
  disambiguateNames(matched)

  const hidden = readHidden()
  const visible = hidden.length ? matched.filter((workspace) => !isHidden(workspace, hidden)) : matched

  return {
    sessionId: session.id ?? '',
    cwd: scan.activeCwd || scan.headerCwd || '',
    gitAvailable,
    generatedAt: Date.now(),
    pending: meta.pending,
    workspaces: visible,
    // TAPD is not a property of a repository, so the links sit beside the
    // workspaces rather than inside one of them.
    tapd: scan.tapd,
    hidden: hidden.map((key) => describeHiddenEntry(key)),
  }
}

async function describeWorkspace(group, mrHits, activeRoot, sessionWorkspaces, meta) {
  const [branchName, headCommit, originUrl, remotes, gitDir, commonDir] = await Promise.all([
    git(['rev-parse', '--abbrev-ref', 'HEAD'], group.path),
    git(['rev-parse', '--short', 'HEAD'], group.path),
    git(['remote', 'get-url', 'origin'], group.path),
    git(['remote'], group.path),
    git(['rev-parse', '--git-dir'], group.path),
    git(['rev-parse', '--git-common-dir'], group.path),
  ])

  let remoteUrl = originUrl
  if (!remoteUrl && remotes) {
    const first = remotes.split('\n').map((line) => line.trim()).filter(Boolean)[0]
    if (first) remoteUrl = await git(['remote', 'get-url', first], group.path)
  }

  const resolvedGitDir = gitDir ? resolve(group.path, gitDir) : ''
  const resolvedCommonDir = commonDir ? resolve(group.path, commonDir) : ''
  const isWorktree = Boolean(resolvedGitDir && resolvedCommonDir && resolvedGitDir !== resolvedCommonDir)

  let repositoryPath = resolvedCommonDir || group.path
  if (basename(repositoryPath) === '.git') repositoryPath = dirname(repositoryPath)

  const detached = !branchName || branchName === 'HEAD'
  const branch = detached ? '' : branchName
  const remote = parseRemote(remoteUrl)
  const allMrs = associateMergeRequests(mrHits, remote)
  // One repository, several branches: a session that worked on a service and a
  // job opens a merge request per branch. Each request therefore carries the
  // branch it was opened from instead of standing in for the whole workspace,
  // and a closed request still names its branch even though its link is gone.
  const mrsWithBranch = await attachMergeRequestBranches(group.path, remote, allMrs, meta)
  const mrs = await annotateMergeRequests(mrsWithBranch, remote, meta)
  const branches = listBranches(branch, mrsWithBranch)
  // Answered separately from `branches`: the checkout sits on one of these on
  // someone's machine and on another of them elsewhere, so de-duplication has
  // to compare the requests' branches, never the checkout's.
  const mrBranchNames = listBranches('', mrsWithBranch)
  // A new request can only start from a branch this checkout has, so the link
  // follows the checkout rather than a source branch that may not exist here.
  const fromBranch = branch || branches[0] || ''

  return {
    id: group.path,
    path: group.path,
    name: basename(repositoryPath) || basename(group.path),
    repositoryPath,
    worktreeName: isWorktree ? basename(group.path) : '',
    isWorktree,
    cwds: group.cwds,
    sources: [...group.sources],
    branch,
    branches,
    mrBranches: mrBranchNames,
    detached,
    commit: detached ? (headCommit ?? '') : '',
    remote,
    mrCreateUrl: remote ? buildMrCreateUrl(remote, fromBranch) : '',
    mrs,
    current: Boolean(activeRoot) && activeRoot === group.path,
    // group.path is already a realpath, matching the recorded worktree paths.
    sessionWorkspace: Boolean(sessionWorkspaces?.has(group.path)),
  }
}

function associateMergeRequests(hits, remote) {
  const associated = []
  const seen = new Set()
  for (const hit of hits) {
    if (!matchesRemote(hit.url, remote)) continue
    if (seen.has(hit.url)) continue
    seen.add(hit.url)
    associated.push({ url: hit.url, kind: hit.kind, iid: hit.iid, host: hit.host })
    if (associated.length >= MAX_MRS_PER_WORKSPACE) break
  }
  return associated
}

function matchesRemote(url, remote) {
  if (!remote) return false
  const host = safeHost(url).toLowerCase()
  if (host && host !== remote.host.toLowerCase()) return false
  const path = url.toLowerCase().replace(/^https?:\/\/[^/]+/i, '').replace(/[?#].*$/, '')
  return path.startsWith('/' + remote.projectPath.toLowerCase())
}

/* ------------------------------------------------------------------ */
/* merge request state                                                 */
/* ------------------------------------------------------------------ */

const mrStateCache = new Map()
/** One read per request, however many workspaces mention the same one. */
const mrStateInflight = new Map()

/**
 * Attach each merge request's state and drop the closed ones: the link is dead,
 * and the workspace is better described by the entry that opens a new one. The
 * state comes from the platform CLI (glab / gh), which already holds the user's
 * credentials, so the plugin never stores a token of its own. When neither CLI
 * is installed nor the platform answers, the state stays unknown and the link
 * is kept — an unreachable API must not hide real work, and the panel must not
 * claim a merge request is open when it merely cannot tell.
 */
async function annotateMergeRequests(mrs, remote, meta) {
  if (!mrs.length) return mrs
  if (!remote) return mrs.map((mr) => ({ ...mr, state: '' }))
  const states = await Promise.all(mrs.map((mr) => mergeRequestState(remote, mr.iid, meta)))
  return mrs
    .map((mr, index) => ({ ...mr, state: states[index] || '' }))
    .filter((mr) => mr.state !== 'closed')
}

async function mergeRequestState(remote, iid, meta) {
  if (!iid) return ''
  const key = remote.host + '/' + remote.projectPath + '!' + iid
  const cached = mrStateCache.get(key)
  if (cached) {
    if (Date.now() - cached.at < MR_STATE_TTL_MS) return cached.state
    // A known-but-old state beats no state at all: the answer is marked pending
    // and refreshed, and the panel does not blink from "opened" to "unknown".
    if (meta && !meta.online) {
      meta.pending = true
      return cached.state
    }
  }
  if (meta && !meta.online) {
    meta.pending = true
    return ''
  }
  const running = mrStateInflight.get(key)
  if (running) return running
  const promise = readMergeRequestState(remote, iid)
    .then((state) => {
      remember(mrStateCache, key, { at: Date.now(), state })
      return state
    })
    .finally(() => {
      mrStateInflight.delete(key)
    })
  mrStateInflight.set(key, promise)
  return promise
}

async function readMergeRequestState(remote, iid) {
  if (remote.kind === 'github') {
    const parsed = parseJson(await runCli('gh', ['api', '--hostname', remote.host, 'repos/' + remote.projectPath + '/pulls/' + iid]))
    if (!parsed) return ''
    // GitHub files a merged pull request under "closed"; merged_at tells them apart.
    if (parsed.merged_at) return 'merged'
    return parsed.state === 'closed' ? 'closed' : parsed.state === 'open' ? 'opened' : ''
  }
  const endpoint = 'projects/' + encodeURIComponent(remote.projectPath) + '/merge_requests/' + iid
  const parsed = parseJson(await runCli('glab', ['api', '--hostname', remote.host, endpoint]))
  const state = typeof parsed?.state === 'string' ? parsed.state : ''
  // "locked" is GitLab's merged-and-discussion-locked, not a third outcome.
  if (state === 'locked') return 'merged'
  return state === 'opened' || state === 'closed' || state === 'merged' ? state : ''
}

/** A desktop app does not always inherit the PATH that has the CLIs. */
const CLI_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']

const cliCache = new Map()

function resolveCli(name) {
  if (cliCache.has(name)) return cliCache.get(name)
  const candidates = []
  for (const dir of String(process.env.PATH ?? '').split(':')) {
    if (dir) candidates.push(join(dir, name))
  }
  for (const dir of CLI_DIRS) candidates.push(join(dir, name))
  let found = ''
  for (const candidate of candidates) {
    try {
      accessSync(candidate, fsConstants.X_OK)
      found = candidate
      break
    } catch {
      /* keep looking */
    }
  }
  cliCache.set(name, found)
  return found
}

function runCli(name, args) {
  const bin = resolveCli(name)
  if (!bin) return Promise.resolve(null)
  return new Promise((resolvePromise) => {
    execFile(
      bin,
      args,
      {
        cwd: homedir(),
        timeout: NETWORK_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', GLAB_NO_PROMPT: '1', GIT_TERMINAL_PROMPT: '0' },
      },
      (error, stdout) => resolvePromise(error ? null : String(stdout).trim() || null),
    )
  })
}

function parseJson(text) {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}


/* ------------------------------------------------------------------ */
/* merge request source branch                                         */
/* ------------------------------------------------------------------ */

const remoteCache = new Map()
/** One `ls-remote` per repository, however many workspaces ask for it. */
const remoteHeadsInflight = new Map()

/**
 * The branch each merge request was opened from. A session can run a service
 * and a job side by side, one branch per piece of work, so every request names
 * its own branch rather than one of them standing in for the repository.
 * GitLab publishes `refs/merge-requests/<iid>/head`, GitHub
 * `refs/pull/<iid>/head`; those commits are then looked up among the
 * repository branches. Best effort: an unreachable remote yields '' and the
 * request is shown without a branch.
 */
async function attachMergeRequestBranches(repoPath, remote, mrs, meta) {
  if (!mrs.length) return mrs
  const refs = mrs.map((mr) => (remote && mr.iid ? mergeRequestHeadRef(remote, mr.iid) : ''))
  if (!refs.some(Boolean)) return mrs.map((mr) => ({ ...mr, branch: '' }))
  const heads = await mergeRequestHeads(repoPath, refs, meta.online)
  if (heads.deferred) meta.pending = true
  const commits = refs.map((ref) => (ref ? heads.commits.get(ref) ?? '' : ''))
  const local = await localBranchesByCommit(repoPath)
  // A checkout often only tracks its own branches, so anything the local refs
  // cannot name is looked up on the remote — once, for all of them.
  const unknown = commits.filter((commit) => commit && !(local.get(commit) ?? []).length)
  let remoteBranches = new Map()
  if (unknown.length) {
    // An answer from before the commit was pushed still names a branch; only a
    // cache that cannot answer at all leaves the request pending.
    const looked = await remoteHeads(repoPath, meta.online)
    if (looked) remoteBranches = looked
    else meta.pending = true
  }
  return mrs.map((mr, index) => {
    const commit = commits[index]
    if (!commit) return { ...mr, branch: '' }
    const known = local.get(commit) ?? []
    const candidates = known.length ? known : remoteBranches.get(commit) ?? []
    return { ...mr, branch: pickSourceBranch(candidates) }
  })
}

function mergeRequestHeadRef(remote, iid) {
  return remote.kind === 'github'
    ? 'refs/pull/' + iid + '/head'
    : 'refs/merge-requests/' + iid + '/head'
}

/** Branches of the repository, in the order the panel should prefer them. */
function listBranches(checkoutBranch, mrs) {
  const names = []
  if (checkoutBranch) names.push(checkoutBranch)
  for (const mr of mrs) {
    if (mr.branch && !names.includes(mr.branch)) names.push(mr.branch)
  }
  return names
}

function pickSourceBranch(names) {
  const cleaned = names.filter((name) => name && name !== 'HEAD' && !/^origin$/.test(name))
  if (!cleaned.length) return ''
  const preferred = cleaned.filter((name) => !DEFAULT_BRANCH.test(name) && !/^release[-_/]/i.test(name))
  const pool = preferred.length ? preferred : cleaned.filter((name) => !DEFAULT_BRANCH.test(name))
  const pick = (pool.length ? pool : cleaned).slice().sort((a, b) => a.length - b.length)
  return pick[0]
}

/** Every branch this repository knows about, keyed by the commit it points at. */
async function localBranchesByCommit(repoPath) {
  const byCommit = new Map()
  const output = await git(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/remotes', 'refs/heads'], repoPath)
  if (!output) return byCommit
  for (const line of output.split('\n')) {
    const [sha, ref] = line.trim().split(' ')
    if (!sha || !ref) continue
    const name = ref.replace(/^refs\/remotes\/[^/]+\//, '').replace(/^refs\/heads\//, '')
    const list = byCommit.get(sha)
    if (list) list.push(name)
    else byCommit.set(sha, [name])
  }
  return byCommit
}

async function remoteHeads(repoPath, online = true) {
  const cached = remoteCache.get(repoPath)
  if (cached && Date.now() - cached.at < REMOTE_TTL_MS) return cached.heads
  // Offline asks for what is already known: an old list still names branches,
  // and the answer is marked pending so the fresh one replaces it shortly.
  if (!online) return cached ? cached.heads : null
  const running = remoteHeadsInflight.get(repoPath)
  if (running) return running
  const promise = gitNetwork(['ls-remote', '--heads', 'origin'], repoPath).then((output) => {
    const heads = new Map()
    if (output) {
      for (const line of output.split('\n')) {
        const [sha, ref] = line.trim().split('\t')
        if (!sha || !ref) continue
        const name = ref.replace(/^refs\/heads\//, '')
        const list = heads.get(sha)
        if (list) list.push(name)
        else heads.set(sha, [name])
      }
      remember(remoteCache, repoPath, { at: Date.now(), heads })
    }
    return heads
  })
  remoteHeadsInflight.set(repoPath, promise)
  try {
    return await promise
  } finally {
    remoteHeadsInflight.delete(repoPath)
  }
}

/**
 * The commit each request was opened from, one entry per ref in the order given.
 * `ls-remote` accepts several refs at once, so a workspace with three requests
 * still costs one round trip.
 */
async function mergeRequestHeads(repoPath, refs, online) {
  const commits = new Map()
  const wanted = []
  for (const ref of refs) {
    if (!ref || wanted.includes(ref)) continue
    const cached = remoteCache.get(repoPath + ' ' + ref)
    if (cached && Date.now() - cached.at < MR_HEAD_TTL_MS) {
      commits.set(ref, cached.sha)
      continue
    }
    wanted.push(ref)
  }
  if (!wanted.length) return { commits, deferred: false }
  if (!online) return { commits, deferred: true }
  const output = await gitNetwork(['ls-remote', 'origin', ...wanted], repoPath)
  const found = new Map()
  if (output) {
    for (const line of output.split('\n')) {
      const [sha, ref] = line.trim().split('\t')
      if (sha && ref) found.set(ref, sha)
    }
  }
  for (const ref of wanted) {
    const sha = found.get(ref) ?? ''
    if (!sha) continue
    remember(remoteCache, repoPath + ' ' + ref, { at: Date.now(), sha })
    commits.set(ref, sha)
  }
  return { commits, deferred: false }
}

/**
 * Last write moves to the end and the oldest entry goes, so a burst of
 * workspaces never throws away the whole table: a session list is worth more
 * than the few entries that fall off the front.
 */
function remember(cache, key, value) {
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > MAX_REMOTE_CACHE) {
    const oldest = cache.keys().next()
    if (oldest.done) break
    cache.delete(oldest.value)
  }
}

function collectToolDirectories(toolName, rawArguments, addCandidate) {
  const wantsDirectory = DIRECTORY_TOOL_NAMES.test(toolName)
  const wantsFile = FILE_TOOL_NAMES.test(toolName)
  if (!wantsDirectory && !wantsFile) return
  let parsed = rawArguments
  if (typeof rawArguments === 'string') {
    try {
      parsed = JSON.parse(rawArguments)
    } catch {
      return
    }
  }
  if (!parsed || typeof parsed !== 'object') return

  const keys = wantsDirectory ? DIRECTORY_ARG_KEYS.concat(FILE_ARG_KEYS) : FILE_ARG_KEYS
  for (const key of keys) {
    const value = parsed[key]
    if (typeof value !== 'string' || !isAbsolute(value) || SYSTEM_PATH.test(value)) continue
    // A file argument names a file; its repository decides the workspace.
    const root = repositoryRootOf(value)
    if (root) addCandidate(root, 'tool:' + toolName)
    else if (wantsDirectory && isAbsolute(value)) addCandidate(value, 'tool:' + toolName)
  }

  // Shell commands usually name the repository as "cd <dir> && ..." instead of
  // the structured workdir field, so follow those.
  if (typeof parsed.command === 'string') {
    for (const token of cdTargets(parsed.command)) {
      const root = repositoryRootOf(token)
      if (root) addCandidate(root, 'command')
    }
  }
}

function collectMergeRequests(text, hits, hitIndex) {
  let index = hitIndex
  const pattern = new RegExp(URL_PATTERN.source, 'g')
  let match
  while ((match = pattern.exec(text)) !== null) {
    let url = match[0].replace(/[.,;:!?*]+$/, '')
    const gitlab = GITLAB_MR_PATTERN.exec(url)
    const github = GITHUB_PR_PATTERN.exec(url)
    if (!gitlab && !github) continue
    // Chat text glues markdown and punctuation onto the number itself
    // (`!8738**（Draft…`). Cut at the end of the match: a longer URL would both
    // leak those characters into the link and defeat the de-duplication below,
    // because every mention would produce a different string.
    const matched = gitlab ?? github
    url = url.slice(0, matched.index + matched[0].length)
    hits.push({
      url,
      kind: gitlab ? 'gitlab' : 'github',
      iid: Number((gitlab ?? github)[1]),
      host: safeHost(url),
      at: index,
    })
    index += 1
  }
  // keep the most recent mention of each URL, newest first
  const deduped = new Map()
  for (const hit of hits) deduped.set(hit.url, hit)
  hits.length = 0
  hits.push(...[...deduped.values()].sort((a, b) => b.at - a.at))
  return index
}

/** What a person typed into a user/message; '' for any injected message. */
function userText(data) {
  if (data === null || typeof data !== 'object') return ''
  const source = data.source
  if (source === null || typeof source !== 'object' || source.kind !== 'user') return ''
  const content = data.content
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += block.text + '\n'
    }
  }
  return text.trim()
}

/**
 * The TAPD work items one message names, newest mention first. The list is keyed
 * by type plus identifier rather than by URL: both generations of TAPD's UI
 * address the same item, and pasting both forms of one link is one work item,
 * not two entries.
 */
function collectTapdLinks(text, hits, hitIndex) {
  let index = hitIndex
  const pattern = new RegExp(URL_PATTERN.source, 'g')
  let match
  while ((match = pattern.exec(text)) !== null) {
    const link = parseTapdLink(match[0])
    if (!link) continue
    hits.push({ url: link.url, kind: link.kind, id: link.id, at: index })
    index += 1
  }
  const deduped = new Map()
  for (const hit of hits) deduped.set(hit.kind + ':' + hit.id, hit)
  hits.length = 0
  hits.push(...[...deduped.values()].sort((a, b) => b.at - a.at).slice(0, MAX_TAPD_LINKS))
  return index
}

function parseTapdLink(candidate) {
  const url = String(candidate).replace(URL_TAIL, '')
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (!TAPD_HOST.test(parsed.hostname)) return null
  const kind = TAPD_KINDS.find((entry) => entry.pattern.test(parsed.pathname))
  if (!kind) return null
  // The identifier is the path's last segment, and a saved view has none: its
  // `…/story/list` ends on a word, while `…/story/detail/1160942802004817211`
  // ends on the item. Accepting any numeric segment would report the workspace id
  // of a view URL as a story.
  const segments = parsed.pathname.split('/').filter(Boolean)
  const id = segments.length ? segments[segments.length - 1] : ''
  if (!/^\d{4,}$/.test(id)) return null
  // The link is kept as the user pasted it: rewriting it into the other UI's
  // shape would be a guess about an address this plugin cannot verify.
  return { url, kind: kind.kind, id }
}

/* ------------------------------------------------------------------ */
/* remotes and links                                                   */
/* ------------------------------------------------------------------ */

function parseRemote(rawUrl) {
  if (typeof rawUrl !== 'string') return null
  const raw = rawUrl.trim()
  if (!raw) return null

  let host = ''
  let projectPath = ''
  let scheme = 'https'

  const withScheme = /^([a-z][a-z0-9+.-]*):\/\/([^/]+)\/(.+)$/i.exec(raw)
  const scpLike = /^(?:([^@/]+)@)?([^:/]+):(.+)$/.exec(raw)

  if (withScheme) {
    scheme = withScheme[1].toLowerCase()
    host = withScheme[2].replace(/^[^@]*@/, '').replace(/:\d+$/, '')
    projectPath = withScheme[3]
  } else if (scpLike && !raw.startsWith('/')) {
    host = scpLike[2]
    projectPath = scpLike[3]
  } else {
    return null
  }

  projectPath = projectPath
    .replace(/^\/+/, '')
    .replace(/^~[^/]*\//, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  if (!host || !projectPath) return null

  const webScheme = scheme === 'ssh' || scheme === 'git' ? 'https' : scheme
  return {
    host,
    projectPath,
    webBase: webScheme + '://' + host + '/' + projectPath,
    kind: /github/i.test(host) ? 'github' : 'gitlab',
  }
}

function buildMrCreateUrl(remote, branch) {
  if (!remote || !branch) return ''
  if (remote.kind === 'github') {
    return remote.webBase + '/compare/' + encodeURIComponent(branch) + '?expand=1'
  }
  return remote.webBase + '/-/merge_requests/new?merge_request%5Bsource_branch%5D=' + encodeURIComponent(branch)
}

function safeHost(url) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** The branch a checkout itself sits on, as opposed to the branches its requests came from. */
function checkoutBranch(workspace) {
  return String(workspace.branch || '').replace(/^origin\//, '')
}

/**
 * One repository checked out twice — the working checkout beside a master/main
 * checkout of the same project — is one workspace, not two: the working branch
 * already says what the repository is, and the panel would otherwise show the
 * same project twice under one name.
 *
 * Grouping uses the remote, which two clones of one project share, and falls
 * back to the repository path, which a main checkout and its worktrees share.
 *
 * Which checkout is the surplus one is decided on the branch the checkout sits
 * on, not on the branch the panel displays: a master checkout whose merge
 * request came from the work branch must still count as a master checkout,
 * otherwise it survives beside the worktree that branch belongs to. The checkout
 * the session is sitting in is never dropped, whatever branch it is on.
 */
function dropSupersededCheckouts(workspaces) {
  const groups = new Map()
  for (const workspace of workspaces) {
    const key = repositoryKey(workspace)
    const group = groups.get(key)
    if (group) group.push(workspace)
    else groups.set(key, [workspace])
  }

  const dropped = new Set()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    // A checkout on a working branch — a dev branch, a feature branch, a
    // detached worktree — says what the repository is. The master/main copies
    // the session started from are its context, not workspaces of their own,
    // whatever that work branch happens to be called.
    const working = group.some((workspace) => !CANONICAL_BRANCH.test(checkoutBranch(workspace)))
    if (!working) continue
    for (const workspace of group) {
      if (workspace.current) continue
      if (!CANONICAL_BRANCH.test(checkoutBranch(workspace))) continue
      dropped.add(workspace)
    }
  }
  if (!dropped.size) return workspaces
  return workspaces.filter((workspace) => !dropped.has(workspace))
}

/**
 * The merge requests' source branches are resolved per checkout, so several
 * checkouts of one repository can advertise the same ones, and the panel would
 * show them all as workspaces working on the same branches.
 *
 * This is a plugin for DSH sessions, so the workspace DSH created for the
 * session wins: it is the one the session runs in, and the checkout the work
 * happens to be parked in elsewhere is context. Without one, the checkout
 * sitting on one of those branches is kept; with neither, the branches are
 * context here and they all stay.
 */
function preferSessionWorkspace(workspaces) {
  const groups = new Map()
  for (const workspace of workspaces) {
    const branches = workspace.mrBranches || []
    if (!branches.length) continue
    const key = repositoryKey(workspace) + '|' + branches.join('|')
    const group = groups.get(key)
    if (group) group.push(workspace)
    else groups.set(key, [workspace])
  }

  const dropped = new Set()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const own = group.filter((workspace) => workspace.sessionWorkspace)
    const keep = own.length
      ? own
      : group.filter((workspace) => (workspace.mrBranches || []).includes(checkoutBranch(workspace)))
    if (!keep.length) continue
    for (const workspace of group) {
      if (!keep.includes(workspace)) dropped.add(workspace)
    }
  }
  if (!dropped.size) return workspaces
  return workspaces.filter((workspace) => !dropped.has(workspace))
}

/**
 * Two clones of one project share the remote; a main checkout and its worktrees
 * share repositoryPath. Without either, the checkouts are only namesakes and
 * must both survive.
 */
function repositoryKey(workspace) {
  return workspace.remote
    ? 'remote:' + workspace.remote.host.toLowerCase() + '/' + workspace.remote.projectPath.toLowerCase()
    : 'repo:' + (workspace.repositoryPath || workspace.path)
}

function disambiguateNames(workspaces) {
  // A worktree shares its repository name, so carry the worktree name instead
  // of falling back to a parent directory: "storefront-admin · 277c".
  for (const workspace of workspaces) {
    if (!workspace.isWorktree) continue
    const suffix = workspace.worktreeName && workspace.worktreeName !== workspace.name
      ? workspace.worktreeName
      : basename(dirname(workspace.path))
    if (suffix && suffix !== workspace.name) workspace.name = workspace.name + ' · ' + suffix
  }
  const counts = new Map()
  for (const workspace of workspaces) {
    counts.set(workspace.name, (counts.get(workspace.name) ?? 0) + 1)
  }
  for (const workspace of workspaces) {
    if ((counts.get(workspace.name) ?? 0) > 1) {
      const parent = basename(dirname(workspace.path))
      if (parent) workspace.name = parent + '/' + workspace.name
    }
  }
}

/* ------------------------------------------------------------------ */
/* git plumbing                                                        */
/* ------------------------------------------------------------------ */

let gitPromise

function detectGit() {
  if (!gitPromise) {
    gitPromise = new Promise((resolvePromise) => {
      execFile('git', ['--version'], { timeout: GIT_TIMEOUT_MS }, (error) => resolvePromise(!error))
    })
  }
  return gitPromise
}

function git(args, cwd) {
  return new Promise((resolvePromise) => {
    execFile(
      'git',
      ['-C', cwd, ...args],
      {
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
      },
      (error, stdout) => {
        if (error) return resolvePromise(null)
        resolvePromise(String(stdout).trim() || null)
      },
    )
  })
}

/** Same as `git`, for the few calls that talk to the remote. */
function gitNetwork(args, cwd) {
  return new Promise((resolvePromise) => {
    execFile(
      'git',
      ['-C', cwd, ...args],
      {
        timeout: NETWORK_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
      },
      (error, stdout) => {
        if (error) return resolvePromise(null)
        resolvePromise(String(stdout).trim() || null)
      },
    )
  })
}

/**
 * Nearest ancestor of `target` that contains a `.git` entry, or '' when the
 * path is outside any repository. Bounded walk: repositories deeper than ten
 * levels are not expected and not worth the stats.
 */
function repositoryRootOf(target) {
  const resolved = resolve(target)
  let current = resolved
  if (!isDirectory(current)) {
    if (!isFile(current)) return ''
    current = dirname(current)
  }
  for (let depth = 0; depth < 10; depth += 1) {
    if (hasGitEntry(current)) return current
    const parent = dirname(current)
    if (parent === current) return ''
    current = parent
  }
  return ''
}

function hasGitEntry(directory) {
  try {
    return existsSync(join(directory, '.git'))
  } catch {
    return false
  }
}

function isFile(target) {
  try {
    return statSync(target).isFile()
  } catch {
    return false
  }
}

function cdTargets(text) {
  const found = []
  const pattern = new RegExp(CD_TARGET.source, 'g')
  let match
  while ((match = pattern.exec(text)) !== null) {
    const token = (match[2] || match[3] || match[4] || '').replace(/[.,;:!?*)\]}]+$/, '')
    if (!isAbsolute(token) || SYSTEM_PATH.test(token)) continue
    if (!found.includes(token)) found.push(token)
    if (found.length >= 8) break
  }
  return found
}

function isDirectory(target) {
  try {
    return statSync(target).isDirectory()
  } catch {
    return false
  }
}

function safeRealpath(target) {
  try {
    return realpathSync(target)
  } catch {
    return target
  }
}

function safeJson(value) {
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return ''
  }
}
