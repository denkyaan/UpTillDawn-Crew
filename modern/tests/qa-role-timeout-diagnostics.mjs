const allowedOrigins = new Set(['candidate', 'source', 'qa-auth'])
function classifyResource(origin, pathname, kind) {
 if (kind === 'document') return 'document'
 if (kind === 'script') return 'script'
 if (kind === 'stylesheet') return 'style'
 if (origin === 'qa-auth') {
  if (pathname.startsWith('/auth/v1/')) return 'auth'
  if (pathname.startsWith('/rest/v1/rpc/')) return 'rpc'
  if (pathname.startsWith('/rest/v1/')) return 'rest'
 }
 if (pathname === '/api/v1/session') return 'session'
 if (pathname === '/api/migration/view-data') return 'view'
 if (pathname === '/api/auth/portal-login') return 'portal-login'
 return null
}
// Session transport facts only. Never retain URLs, credentials, response
// bodies, headers, IDs, exception text or any other user data.
export function recordRoleTransport(page, origins) {
 const groups = {}
 const record = (request, outcome) => {
  const {origin, pathname} = new URL(request.url())
  const target = origins[origin]
  if (!allowedOrigins.has(target)) return
  const group = classifyResource(target, pathname, request.resourceType())
  if (!group || !/^(?:[1-5]\d\d|failed)$/.test(outcome)) return
  const key = target + ':' + group + ':' + outcome
  groups[key] = (groups[key] || 0) + 1
 }
 page.on('response', response => record(response.request(), String(response.status())))
 page.on('requestfailed', request => record(request, 'failed'))
 return () => ({...groups})
}

// Only immutable build fingerprints, never a pathname, filename, query,
// payload, referrer, header or identifier supplied by a user.
export function publishedAssetFailure(pathname,kind,status){
 if(!Number.isInteger(status)||status<500||status>599)return null
 const match=/^\/assets\/[A-Za-z0-9_-]{1,120}-([A-Za-z0-9_-]{8})\.(js|css)$/.exec(pathname)
 if(!match)return null
 const target=match[2]==='js'?'script':'stylesheet'
 return target===kind?{resource:target,status,fingerprint:match[1]}:null
}

export function roleTimeoutDom() {
 const has = (selector) => Boolean(document.querySelector(selector))
 return {
  shell: has('[data-app-shell-ready="true"]'),
  loading: has('[data-route-loading="true"]'),
  appError: has('[data-app-error="true"]'),
  main: has('main'),
  nav: has('nav'),
  loginForm: has('form input[name="password"]'),
  hidden: document.hidden,
  chatReadError: has('[data-chat-read-error="true"]'),
  chatComposer: has('section textarea'),
 }
}
