import {readStrictJson} from './strict-json-body.ts'

/** A request-scoped fallback for the Studio's public read-only repository.
 * Never use for connection verification, private data or a repository write. */
export function publicGodRepositoryReader<T>(
 credential: string | undefined,
 fetchRead: (path: string, credential?: string) => Promise<T>,
 canRetry: (error: unknown) => boolean,
) {
 let key = credential
 let degraded = false
 let retryAt: number | null = null
 async function request(path: string, credential?: string) {
  try { return await fetchRead(path, credential) }
  catch (error) {
   if (error instanceof GodGitHubError && error.retryAt !== undefined) retryAt = Math.max(retryAt ?? 0, error.retryAt)
   throw error
  }
 }
 return {
  get degraded() { return degraded },
  get retryAt() { return retryAt },
  async read(path: string) {
   const attempted = key
   try { return await request(path, attempted) }
   catch (error) {
    if (!attempted || !canRetry(error)) throw error
    key = undefined
    degraded = true
    return request(path)
   }
  },
 }
}

export function githubRateLimited(response: Pick<Response, 'status' | 'headers'>) {
 return response.status === 429 || (response.status === 403 &&
  (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))
}

export function canReadPublicRepository(error: unknown) {
 if (!(error instanceof Error) || !('providerStatus' in error)) return false
 if(error instanceof GodGitHubError&&error.status!==403)return false
 return !('rateLimited' in error && error.rateLimited === true) &&
  (error.providerStatus === 401 || error.providerStatus === 403)
}

/** Only controlled, externally meaningful repository failure text is surfaced. */
export class GodGitHubError extends Error {
 readonly status: number
 readonly providerStatus: number
 readonly rateLimited: boolean
 readonly retryAt: number | undefined
 constructor(message: string, status: number, providerStatus: number, rateLimited = false, retryAt?: number) {
  super(message)
  this.status = status
  this.providerStatus = providerStatus
  this.rateLimited = rateLimited
  this.retryAt = retryAt
 }
}

const cooldowns = new Map<string, number>()

function rateLimitError(status: number, retryAt: number) {
 return new GodGitHubError('De GitHub-API-limiet is bereikt. Probeer straks opnieuw.', 429, status, true, retryAt)
}

export function githubRetrySeconds(error: unknown, now = Date.now()) {
 return error instanceof GodGitHubError && error.retryAt !== undefined
  ? Math.max(1, Math.ceil((error.retryAt - now) / 1000)) : null
}

async function gitHubBucket(credential?: string) {
 if (!credential) return 'anonymous'
 const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(credential))
 return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function githubRetryHeaders(error: unknown): Record<string, string> {
 const wait = githubRetrySeconds(error)
 return wait === null ? {} : {'Retry-After': String(wait)}
}

export async function godGitHubRequest(credential: string | undefined, send: () => Promise<Response>, signal?:AbortSignal) {
 const bucket = await gitHubBucket(credential)
 const until = cooldowns.get(bucket)
 if (until !== undefined) {
  if (until > Date.now()) throw rateLimitError(429, until)
  cooldowns.delete(bucket)
 }
 signal?.throwIfAborted()
 const response = await send()
 if (response.ok) return response
 try { return await githubFailed(response, Date.now(), signal) }
 catch (error) {
  if (error instanceof GodGitHubError && error.retryAt !== undefined) {
   for (const [key, expires] of cooldowns) if (expires <= Date.now()) cooldowns.delete(key)
   const prior = cooldowns.get(bucket)
   if (prior === undefined && cooldowns.size >= 32) {
    const oldest = cooldowns.keys().next().value
    if (oldest !== undefined) cooldowns.delete(oldest)
   }
   cooldowns.set(bucket, Math.max(prior ?? 0, error.retryAt))
  }
  throw error
 }
}

export async function githubFailed(response: Response, now = Date.now(), signal?:AbortSignal): Promise<never> {
 const {status} = response
 let limited = githubRateLimited(response)
 if (status === 403 && !limited) {
  try {
   // GitHub may omit both limit headers on a secondary 403. Read only a
   // bounded JSON message to distinguish throttling from a permission error.
   const data = await godBoundedJson(response, 8_192, signal) as {message?: unknown} | null
   limited = typeof data?.message === 'string' && /(?:secondary rate limit|API rate limit exceeded|abuse detection)/i.test(data.message)
  } catch(error) {
   if(error instanceof GodGitHubError&&error.status===503)throw error
   /* No recognizable GitHub throttle message. */
  }
 } else {
  void response.body?.cancel().catch(() => {})
 }
 if (limited) {
  const wait = response.headers.get('retry-after')?.trim()
  const seconds = wait && /^\d{1,9}$/.test(wait) ? Number(wait) : -1
  const retryTime = seconds >= 0 ? now + seconds * 1000 : wait ? Date.parse(wait) : NaN
  const reset = response.headers.get('x-ratelimit-reset')?.trim()
  const resetTime = response.headers.get('x-ratelimit-remaining') === '0' && reset && /^\d{1,12}$/.test(reset)
   ? Number(reset) * 1000 : NaN
  const known = Math.max(Number.isFinite(retryTime) ? retryTime : 0, Number.isFinite(resetTime) ? resetTime : 0)
  throw rateLimitError(status, known > now ? known : now + 60_000)
 }
 const messages: Record<number, string> = {
  401: 'De GitHub-sleutel is ongeldig of verlopen.',
  403: 'GitHub weigert deze actie. Controleer de repositoryrechten.',
  404: 'GitHub-bestand, workflow of toegangsrecht ontbreekt.',
  409: 'De broncode is intussen gewijzigd. Laad de nieuwste versie.',
  412: 'De broncode is intussen gewijzigd. Laad de nieuwste versie.',
  422: 'GitHub kon de wijziging niet toepassen. Controleer de bestanden en branch.',
 }
 throw new GodGitHubError(messages[status] || 'GitHub is tijdelijk niet beschikbaar.',
  status === 401 || status === 403 ? 403 : status >= 500 ? 503 : 409, status)
}

/** The sole allowed use of three dots is GitHub's pinned Main compare route. */
export function validGodGitHubPath(path: string) {
 return !/[\r\n]/.test(path) && (/^\/compare\/main\.\.\.[a-f0-9]{40}$/.test(path) ||
  ((path === '' || path.startsWith('/')) && !path.includes('..')))
}

export async function godBoundedJson(response: Response, limit = 6_000_000, signal?:AbortSignal): Promise<unknown> {
 const oversized = () => new GodGitHubError('GitHub-resultaat is te groot.', 413, response.status)
 const unusable = () => new GodGitHubError('GitHub gaf geen bruikbaar antwoord.', 502, response.status)
 const length = response.headers.get('content-length')
 if (length && Number(length) > limit) {
  void response.body?.cancel().catch(() => {})
  throw oversized()
 }
 const unavailable=()=>new GodGitHubError('GitHub is tijdelijk niet beschikbaar.',503,response.status)
 if(signal?.aborted){
  void response.body?.cancel().catch(()=>{})
  throw unavailable()
 }
 try{return await readStrictJson(response,limit,{signal:signal??new AbortController().signal,timeoutMs:8000})}
 catch(error){
  if(signal?.aborted||(error instanceof Error&&error.name==='TimeoutError'))throw unavailable()
  if(error instanceof Error&&error.message==='too_large')throw oversized()
  throw unusable()
 }
}
