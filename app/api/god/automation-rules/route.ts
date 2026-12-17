import {SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from '@/lib/god-session-check'
import { godAutomationRuleArgs, godAutomationRuleFields, parseGodAutomationRuleUpdate } from '@/lib/god-automation-rule-update'
import { authorizeStudio, studioBody, studioFailure, studioResponse, StudioError } from '@/lib/god-studio-server'

export async function GET(request: Request) {
  try {
    const { client } = await authorizeStudio(request)
    const owner=await signedReadAccess(()=>client.rpc('upt_current_is_owner'),request.signal)
    if(owner==='unavailable')return studioResponse({error:SIGNED_ACCESS_UNAVAILABLE},503)
    if (owner !== 'active') return studioResponse({ error: 'Alleen de maker kan automatiseringen beheren.' }, 403)

    const { data, error } = await client.from('automation_rules')
      .select('automation_key,label,description,enabled,trigger_key,action_key,delay_minutes,reminder_minutes,escalation_minutes,audience,channels,auto_action,audit_enabled,cooldown_minutes,max_retries,last_run_at,settings')
      .order('automation_key')
    if (error) throw error
    if (!Array.isArray(data)) throw new StudioError('De automatiseringsinstellingen zijn tijdelijk niet controleerbaar.', 503)
    return studioResponse({ rules: data })
  } catch (error) {
    return studioFailure(error)
  }
}


export async function POST(request: Request) {
  try {
    const { client } = await authorizeStudio(request)
    const { data: isOwner, error: ownerError } = await client.rpc('upt_current_is_owner')
    if (ownerError || isOwner !== true) return studioResponse({ error: 'Alleen de maker kan automatiseringen beheren.' }, 403)
    const body = parseGodAutomationRuleUpdate(await studioBody(request))
    if (!body) return studioResponse({ error: 'Ongeldige automatiseringsinstelling.' }, 400)
    const { data: current, error: currentError } = await client.from('automation_rules')
      .select(godAutomationRuleFields)
      .eq('automation_key', body.automation_key).single()
    if (currentError) throw currentError
    const args = godAutomationRuleArgs(body, current)
    if (!args) throw new StudioError('De automatiseringsinstellingen zijn tijdelijk niet controleerbaar.', 503)
    // The generated RPC signature omits SQL's nullable timer arguments.
    const saveRule = client.rpc.bind(client) as unknown as (name: 'upt_save_automation_rule', values: NonNullable<ReturnType<typeof godAutomationRuleArgs>>) => Promise<{error: unknown}>
    const { error } = await saveRule('upt_save_automation_rule', args)
    if (error) throw error
    return studioResponse({ ok: true })
  } catch (error) {
    return studioFailure(error)
  }
}
