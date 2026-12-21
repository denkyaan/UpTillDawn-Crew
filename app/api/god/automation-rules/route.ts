import {confirmedGodAutomationRules} from '@/lib/god-automation-rule-observation'
import {SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from '@/lib/god-session-check'
import { automationReadUnavailable, automationSaveUnconfirmed, godAutomationRequest, godAutomationRuleArgs, godAutomationRuleFields, parseGodAutomationRuleUpdate, observedGodAutomationSave } from '@/lib/god-automation-rule-update'
import { authorizeStudio, studioBody, studioFailure, studioResponse, StudioError } from '@/lib/god-studio-server'

export async function GET(request: Request) {
  try {
    const { client } = await authorizeStudio(request)
    const owner=await signedReadAccess(()=>client.rpc('upt_current_is_owner'),request.signal)
    if(owner==='unavailable')return studioResponse({error:SIGNED_ACCESS_UNAVAILABLE},503)
    if (owner !== 'active') return studioResponse({ error: 'Alleen de maker kan automatiseringen beheren.' }, 403)

    const result = await godAutomationRequest(()=>client.from('automation_rules')
      .select('automation_key,label,description,enabled,trigger_key,action_key,delay_minutes,reminder_minutes,escalation_minutes,audience,channels,auto_action,audit_enabled,cooldown_minutes,max_retries,last_run_at,settings')
      .order('automation_key'),request.signal)
    if (!result || result.error!==null || !confirmedGodAutomationRules(result.data)) throw new StudioError(automationReadUnavailable, 503)
    return studioResponse({ rules: result.data })
  } catch (error) {
    return studioFailure(error)
  }
}


export async function POST(request: Request) {
  try {
    const { client } = await authorizeStudio(request)
    const owner=await signedReadAccess(()=>client.rpc('upt_current_is_owner'),request.signal)
    if(owner==='unavailable')return studioResponse({error:SIGNED_ACCESS_UNAVAILABLE},503)
    if (owner !== 'active') return studioResponse({ error: 'Alleen de maker kan automatiseringen beheren.' }, 403)
    const body = parseGodAutomationRuleUpdate(await studioBody(request))
    if (!body) return studioResponse({ error: 'Ongeldige automatiseringsinstelling.' }, 400)
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(7_500)])
    const readRule=()=>godAutomationRequest(()=>client.from('automation_rules')
      .select(godAutomationRuleFields)
      .eq('automation_key', body.automation_key).single(),signal)
    const current = await readRule()
    const args = !current || current.error ? null : godAutomationRuleArgs(body, current.data)
    if (!args) throw new StudioError(automationReadUnavailable, 503)
    // The generated RPC signature omits SQL's nullable timer arguments.
    const saveRule = client.rpc.bind(client) as unknown as (name: 'upt_save_automation_rule', values: NonNullable<ReturnType<typeof godAutomationRuleArgs>>) => ReturnType<typeof client.rpc>
    const saved = await godAutomationRequest(()=>saveRule('upt_save_automation_rule', args),signal)
    if (!saved) throw new StudioError(automationSaveUnconfirmed, 503)
    if (saved.error) throw saved.error
    const observed=await readRule()
    if(!observed||observed.error||!observedGodAutomationSave(args,observed.data))
      throw new StudioError(automationSaveUnconfirmed,503)
    return studioResponse({ ok: true })
  } catch (error) {
    return studioFailure(error)
  }
}
