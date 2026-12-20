import { z } from "zod"
import { authorizeStudio, studioFailure, studioResponse } from "@/lib/god-studio-server"
import {GOD_ROLE_SAVE_UNCONFIRMED,findConfirmedGodRoleRules,normalizeGodRoleRules,readGodRoleRules} from "@/lib/god-role-rule-receipt"
import {withRequestDeadline} from "@/lib/request-deadline"
import {godRequestJsonFailure,readGodRequestJson} from "@/lib/god-request-json"
import type { Json } from "@/types/crew-database"

const role=z.enum(["staff","responsible_lead","admin"])
const condition=z.enum(["always","assigned_event","assigned_workplace_role","event_active","shift_active","never"])
const rule=z.object({
  role,
  feature_key:z.string().min(1).max(100),
  label:z.string().max(80),
  group_key:z.string().max(100),
  visible:z.boolean(),
  enabled:z.boolean(),
  condition_key:condition,
  sort_order:z.number().int(),
  settings:z.custom<Json>().optional(),
})


export async function GET(request:Request){
  try{
    const {client,token,signal}=await authorizeStudio(request)
    const requested=role.safeParse(new URL(request.url).searchParams.get("role"))
    if(!requested.success)return studioResponse({error:"Ongeldige rol."},400)
    const rules=await withRequestDeadline(4500,async abortSignal=>{
      const {data,error}=await client.rpc("upt_god_role_rules",{p_token:token,p_role:requested.data}).retry(false).abortSignal(abortSignal)
      return error===null?readGodRoleRules(data,requested.data):null
    },signal).catch(()=>null)
    if(!rules)return studioResponse({error:"Rolregels konden niet worden geladen."},503)
    return studioResponse({rules})
  }catch(error){return studioFailure(error)}
}

export async function POST(request:Request){
  try{
    const {client,token,signal}=await authorizeStudio(request)
    let payload:unknown
    try{payload=await readGodRequestJson(request,96_000)}
    catch(error){
      const failure=godRequestJsonFailure(error)
      return studioResponse({error:failure.status===400?"Ongeldige editorgegevens.":failure.copy},failure.status)
    }
    const body=z.object({role,rules:z.array(rule).max(60)}).safeParse(payload)
    const normalized=body.success?normalizeGodRoleRules(body.data.rules,body.data.role):null
    if(!body.success||!normalized)return studioResponse({error:"Ongeldige editorgegevens."},400)
    if(!normalized.length)return studioResponse({ok:true,rules:[]})
    const wanted=body.data.role
    const confirmed=await withRequestDeadline(8500,async abortSignal=>{
      const result=await client.rpc("upt_god_save_role_rules",{
        p_token:token,p_role:wanted,p_rules:normalized,
      }).retry(false).abortSignal(abortSignal)
      if(result.data!==null||result.error!==null||abortSignal.aborted)return null
      const current=await client.rpc("upt_god_role_rules",{p_token:token,p_role:wanted}).retry(false).abortSignal(abortSignal)
      return current.error?null:findConfirmedGodRoleRules(current.data,wanted,normalized)
    },signal).catch(()=>null)
    if(!confirmed)return studioResponse({error:GOD_ROLE_SAVE_UNCONFIRMED},503)
    return studioResponse({ok:true,rules:confirmed})
  }catch(error){return studioFailure(error)}
}
