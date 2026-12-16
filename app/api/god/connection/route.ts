import { z } from 'zod'
import { authorizeStudio, github, studioBody, studioFailure, studioResponse, StudioError } from '@/lib/god-studio-server'
import {withRequestDeadline} from '@/lib/request-deadline'
import { STUDIO_REPOSITORY } from '@/lib/god-studio'
import {confirmGodGithubConnectionWrite,GOD_GITHUB_CONNECTION_UNCONFIRMED} from '@/lib/god-github-connection-receipt'

const unconfirmed=()=>studioResponse({
  error:'De GitHub-wijziging is niet bevestigd. Vernieuw eerst de status.',
  code:GOD_GITHUB_CONNECTION_UNCONFIRMED,
},503)

export async function POST(request: Request) {
  try {
    const context = await authorizeStudio(request)
    const body = z.object({credential: z.string().trim().min(20).max(500)}).strict().parse(await studioBody(request))
    const repo=await withRequestDeadline(18_000,signal=>github<{full_name:string;permissions?:{push?:boolean}}>('',body.credential,'GET',undefined,signal),request.signal)
    if (repo?.full_name !== STUDIO_REPOSITORY || repo.permissions?.push !== true) throw new StudioError('Deze sleutel heeft geen schrijftoegang tot UpTillDawn-Crew.', 403)
    const saved=await confirmGodGithubConnectionWrite(request.signal,signal=>context.client
      .rpc('upt_god_repository_connect',{p_token:context.token,p_secret:body.credential}).retry(false).abortSignal(signal))
    if(!saved)return unconfirmed()
    return studioResponse({ok: true})
  } catch (error) {
    if (error instanceof z.ZodError) return studioResponse({error: 'Vul een geldige GitHub-sleutel in.'}, 400)
    return studioFailure(error)
  }
}

export async function DELETE(request: Request) {
  try {
    const context = await authorizeStudio(request)
    const removed=await confirmGodGithubConnectionWrite(request.signal,signal=>context.client
      .rpc('upt_god_repository_disconnect',{p_token:context.token}).retry(false).abortSignal(signal))
    if(!removed)return unconfirmed()
    return studioResponse({ok: true})
  } catch (error) { return studioFailure(error) }
}
