import {z} from 'zod'

const uuid=z.string().uuid()

function oneText(fd:FormData,name:string):string|undefined{
 const values=fd.getAll(name)
 if(values.length===0)return undefined
 const [value]=values
 if(values.length!==1||typeof value!=='string')
  throw new Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
 return value.trim()
}

export function handoverSaveFields(fd:FormData){
 const incomingRaw=oneText(fd,'incoming_user_id')
 const incoming=incomingRaw?uuid.parse(incomingRaw):undefined
 const ready=oneText(fd,'mark_ready')
 const markReady=ready===undefined?false:z.enum(['true','false']).parse(ready)==='true'
 if(markReady&&!incoming)throw new Error('Selecteer eerst een inkomende verantwoordelijke.')
 return {
  p_event:uuid.parse(oneText(fd,'event_id')),
  p_workplace:uuid.parse(oneText(fd,'workplace_id')),
  p_incoming:incoming,
  p_equipment_notes:oneText(fd,'equipment_notes')?.slice(0,2000)||undefined,
  p_notes:oneText(fd,'notes')?.slice(0,4000)||undefined,
  p_mark_ready:markReady,
 }
}

export function handoverAcceptFields(fd:FormData){
 return {p_handover:uuid.parse(oneText(fd,'handover_id'))}
}
