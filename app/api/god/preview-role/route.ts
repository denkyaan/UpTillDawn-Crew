import {SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from '@/lib/god-session-check'
import { z } from 'zod'
import { authorizeStudio, studioFailure, studioResponse } from '@/lib/god-studio-server'

import {confirmedMakerPreviewRole,GOD_PREVIEW_UNCONFIRMED,makerPreviewRoles} from '@/lib/god-preview-role-receipt'
import {godRequestJsonFailure,readGodRequestJson} from '@/lib/god-request-json'

const role = z.enum(makerPreviewRoles)

// Read the real active role before opening a preview. The visual builder must
// not imply the user is viewing Admin when the stored test role differs.
export async function GET(request: Request) {
  try {
    const { client } = await authorizeStudio(request)
    const owner=await signedReadAccess(()=>client.rpc('upt_current_is_owner'),request.signal)
    if(owner==='unavailable')return studioResponse({error:SIGNED_ACCESS_UNAVAILABLE},503)
    if (owner !== 'active') return studioResponse({ error: 'Alleen de maker kan rolvoorbeelden openen.' }, 403)
    const data=await confirmedMakerPreviewRole(request.signal,signal=>client.rpc('upt_current_effective_role').retry(false).abortSignal(signal))
    if (!data) return studioResponse({ error: 'De actieve voorbeeldrol is niet beschikbaar.' }, 503)
    return studioResponse({ role: data })
  } catch (error) {
    return studioFailure(error)
  }
}

export async function POST(request: Request) {
  try {
    const { client } = await authorizeStudio(request)
    let input:unknown
    try{input=await readGodRequestJson(request,8192)}
    catch(error){
      const failure=godRequestJsonFailure(error)
      return studioResponse({error:failure.status===400?'Ongeldige voorbeeldrol.':failure.copy},failure.status)
    }
    const body = z.object({ role }).parse(input)
    const owner=await signedReadAccess(()=>client.rpc('upt_current_is_owner'),request.signal)
    if(owner==='unavailable')return studioResponse({error:SIGNED_ACCESS_UNAVAILABLE},503)
    if (owner !== 'active') return studioResponse({ error: 'Alleen de maker kan rolvoorbeelden openen.' }, 403)

    const stored=await confirmedMakerPreviewRole(request.signal,signal=>client
      .rpc('upt_set_admin_role_mode',{p_role:body.role}).retry(false).abortSignal(signal))
    if(stored!==body.role)return studioResponse({error:GOD_PREVIEW_UNCONFIRMED},503)

    return studioResponse({ ok: true, role: body.role })
  } catch (error) {
    if (error instanceof z.ZodError) return studioResponse({ error: 'Ongeldige voorbeeldrol.' }, 400)
    return studioFailure(error)
  }
}
