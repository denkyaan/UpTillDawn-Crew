import {godRepositoryCredential} from '@/lib/god-repository-credential'
import {GOD_SESSION_UNAVAILABLE,godSessionState} from '@/lib/god-session-check'
import {getCloudflareContext} from '@opennextjs/cloudflare'
import type {ManagedGodGitHubBindings} from '@/lib/god-managed-github-read'
import {ManagedGodGitHubError} from '@/lib/god-github-installation'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/crew-server'
import { STUDIO_REPOSITORY } from '@/lib/god-studio'
import { canReadPublicRepository, githubRetryHeaders, godGitHubRequest, GodGitHubError, godBoundedJson, publicGodRepositoryReader, validGodGitHubPath } from '@/lib/god-github-read'

export class StudioError extends Error {
  readonly status: number
  constructor(message: string, status = 400) { super(message); this.status=status }
}

export async function authorizeStudio(request: Request) {
  const origin = request.headers.get('origin')
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && origin !== new URL(request.url).origin)) {
    throw new StudioError('Ongeldige oorsprong.', 403)
  }
  const token = (await cookies()).get('uptilldawn-god-session')?.value
  if (!token) throw new StudioError('Meld opnieuw aan bij God Mode.', 401)
  const client = await createClient()
  const state=await godSessionState(signal=>client.rpc('upt_god_session_valid',{p_token:token}).retry(false).abortSignal(signal),request.signal)
  if(state==='unavailable')throw new StudioError(GOD_SESSION_UNAVAILABLE,503)
  if(state==='expired')throw new StudioError('God Mode sessie verlopen.',401)
  return {client, token, signal:request.signal}
}

export async function repositoryCredential(context: Awaited<ReturnType<typeof authorizeStudio>>) {
  const result=await godRepositoryCredential(signal=>context.client.rpc('upt_god_repository_secret',
    {p_token:context.token}).retry(false).abortSignal(signal),context.signal)
  if(result.status==='unavailable')throw new StudioError('De repositorykoppeling kon niet worden gelezen.',503)
  if(result.status==='missing')throw new StudioError('Koppel GitHub in het tabblad Koppeling om code op te slaan.',428)
  return result.key
}

export async function github<T>(path: string, credential?: string, method = 'GET', body?: unknown, signal=AbortSignal.timeout(25_000)): Promise<T> {
  if (!validGodGitHubPath(path)) throw new StudioError('Ongeldig repositorypad.')
  const response = await godGitHubRequest(credential, () => fetch(`https://api.github.com/repos/${STUDIO_REPOSITORY}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'UpTillDawn-GodMode',
      ...(credential ? {Authorization: `Bearer ${credential}`} : {}),
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
    },
    ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    cache: 'no-store',
    redirect: 'manual',
    signal,
  }))
  if (response.status === 204) return undefined as T
  return await godBoundedJson(response) as T
}

export function studioManagedGitHubEnv():ManagedGodGitHubBindings {
  try {return getCloudflareContext().env as ManagedGodGitHubBindings}
  catch {
    const {MAKER_GITHUB_APP_ID,MAKER_GITHUB_INSTALLATION_ID,MAKER_GITHUB_PRIVATE_KEY,MAKER_GITHUB_ENVIRONMENT}=process.env
    return {MAKER_GITHUB_APP_ID,MAKER_GITHUB_INSTALLATION_ID,MAKER_GITHUB_PRIVATE_KEY,MAKER_GITHUB_ENVIRONMENT}
  }
}

export function studioPublicRepositoryReader(credential?: string,allowFallback=true,failure:unknown=null) {
  const reader = publicGodRepositoryReader(credential, async (path, key) => {if(failure)throw failure;return github<unknown>(path,key)},
    error=>allowFallback&&canReadPublicRepository(error))
  return {
    get degraded() { return reader.degraded },
    get retryAt() { return reader.retryAt },
    async read<T>(path: string) { return await reader.read(path) as T },
  }
}

export function studioResponse(payload: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(payload, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers}})
}

export function studioFailure(error: unknown) {
  if (error instanceof ManagedGodGitHubError) return studioResponse({error:error.message},503)
  if (error instanceof StudioError || error instanceof GodGitHubError) return studioResponse({error: error.message}, error.status, githubRetryHeaders(error))
  return studioResponse({error: 'De actie kon niet worden voltooid. Vernieuw de status voordat je opnieuw opslaat.'}, 500)
}

export async function studioBody(request: Request) {
  if (Number(request.headers.get('content-length') || 0) > 2_000_000) throw new StudioError('Aanvraag te groot.', 413)
  const reader = request.body?.getReader()
  if (!reader) throw new StudioError('Lege aanvraag.')
  const decoder = new TextDecoder()
  let size = 0, text = ''
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2_000_000) { await reader.cancel(); throw new StudioError('Aanvraag te groot.', 413) }
      text += decoder.decode(value, {stream: true})
    }
    text += decoder.decode()
  } finally { reader.releaseLock() }
  try { return JSON.parse(text) as unknown } catch { throw new StudioError('Ongeldige aanvraag.') }
}
