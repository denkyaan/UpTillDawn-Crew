/** A request-scoped fallback for the Studio's public read-only repository.
 * Never use for connection verification, private data or a repository write. */
export function publicGodRepositoryReader<T>(
 credential: string | undefined,
 fetchRead: (path: string, credential?: string) => Promise<T>,
 canRetry: (error: unknown) => boolean,
) {
 let key = credential
 let degraded = false
 return {
  get degraded() { return degraded },
  async read(path: string) {
   const attempted = key
   try { return await fetchRead(path, attempted) }
   catch (error) {
    if (!attempted || !canRetry(error)) throw error
    key = undefined
    degraded = true
    return fetchRead(path)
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
 return !('rateLimited' in error && error.rateLimited === true) &&
  (error.providerStatus === 401 || error.providerStatus === 403)
}

/** Only controlled, externally meaningful repository failure text is surfaced. */
export class GodGitHubError extends Error {
 readonly status: number
 readonly providerStatus: number
 readonly rateLimited: boolean
 constructor(message: string, status: number, providerStatus: number, rateLimited = false) {
  super(message)
  this.status = status
  this.providerStatus = providerStatus
  this.rateLimited = rateLimited
 }
}

export function githubFailed(response: Response): never {
 const {status} = response
 if (githubRateLimited(response)) throw new GodGitHubError(
  'De GitHub-API-limiet is bereikt. Probeer straks opnieuw.', 429, status, true)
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

export async function godBoundedJson(response: Response, limit = 6_000_000): Promise<unknown> {
 const oversized = () => new GodGitHubError('GitHub-resultaat is te groot.', 413, response.status)
 const unusable = () => new GodGitHubError('GitHub gaf geen bruikbaar antwoord.', 502, response.status)
 const length = response.headers.get('content-length')
 if (length && Number(length) > limit) {
  void response.body?.cancel().catch(() => {})
  throw oversized()
 }
 if (!response.body) throw unusable()
 const chunks: Uint8Array[] = []
 let size = 0
 const reader = response.body.getReader()
 try {
  for (;;) {
   const {done, value} = await reader.read()
   if (done) break
   size += value.byteLength
   if (size > limit) {
    await reader.cancel().catch(() => {})
    throw oversized()
   }
   chunks.push(value)
  }
 } finally { reader.releaseLock() }
 const bytes = new Uint8Array(size)
 let offset = 0
 for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
 try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)) }
 catch { throw unusable() }
}
