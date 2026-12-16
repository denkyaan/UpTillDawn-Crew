import { z } from 'zod'
import type { Json } from '@/types/crew-database'
import {withRequestDeadline} from '@/lib/request-deadline'
import { authorizeStudio, StudioError, studioBody, studioFailure, studioResponse } from '@/lib/god-studio-server'

export async function GET(request: Request) {
  try {
    const {client,token,signal} = await authorizeStudio(request)
    const params = new URL(request.url).searchParams
    const table = params.get('table')
    const offset=z.coerce.number().int().min(0).max(100000).safeParse(params.get('offset') || 0)
    if(table&&!offset.success)return studioResponse({error:'Ongeldige gegevens.'},400)
    const result=await withRequestDeadline(4500,abortSignal=>{
      const query=table&&offset.success
        ?client.rpc('upt_god_data_rows',{p_token:token,p_table:table,p_offset:offset.data})
        :client.rpc('upt_god_data_catalog',{p_token:token})
      return query.retry(false).abortSignal(abortSignal)
    },signal).catch(()=>null)
    if(!result||result.error||!Array.isArray(result.data))return studioResponse({error:'Gegevens konden niet worden geladen.'},503)
    return studioResponse({data:result.data})
  } catch (error) { return studioFailure(error) }
}

export async function POST(request: Request) {
  try {
    const {client,token,signal} = await authorizeStudio(request)
    const input = z.object({
      table: z.string().min(1).max(100), operation: z.enum(['insert','update','delete']),
      key: z.record(z.string(),z.unknown()), before: z.record(z.string(),z.unknown()).nullable(), values: z.record(z.string(),z.unknown()),
    }).strict().parse(await studioBody(request))
    const result=await withRequestDeadline(8500,abortSignal=>client.rpc('upt_god_data_mutate', {
      p_token: token, p_table: input.table, p_operation: input.operation,
      p_key: input.key as Json, p_before: input.before as Json, p_values: input.values as Json,
    }).retry(false).abortSignal(abortSignal),signal).catch(()=>null)
    const {data,error}=result??{}
    if(error?.code==='P0001'&&error.message==='Row changed; reload before saving'){
      throw new StudioError('Deze rij is intussen gewijzigd. Laad de gegevens opnieuw.',409)
    }
    if(error&&(/^(22|23)[0-9A-Z]{3}$/.test(error.code)||
      error.code==='P0001'&&/^(Unknown table|Invalid operation|Row too large|Primary key and original row required|Invalid primary key|Values required|Expected exactly one row|Unknown or generated column: .+)$/.test(error.message))){
      throw new StudioError('Wijziging geweigerd: controleer verplichte velden, gegevenstypes en gekoppelde records.',400)
    }
    if(error||!data||typeof data!=='object'||Array.isArray(data)||data.ok!==true||
      (input.operation==='delete'?data.row!==null:!data.row||typeof data.row!=='object'||Array.isArray(data.row)||!Object.keys(data.row).length)){
      return studioResponse({error:'Wijziging niet bevestigd. Controleer de tabel voordat je opnieuw opslaat.'},503)
    }
    return studioResponse(data)
  } catch (error) {
    if (error instanceof z.ZodError) return studioResponse({error: 'Ongeldige gegevens.'}, 400)
    return studioFailure(error)
  }
}
