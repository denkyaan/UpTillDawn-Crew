import {withRequestDeadline} from './request-deadline.ts'

export const makerPreviewRoles=['staff','responsible_lead','admin'] as const
export type MakerPreviewRole=(typeof makerPreviewRoles)[number]
export const isMakerPreviewRole=(value:unknown):value is MakerPreviewRole=>
 value==='staff'||value==='responsible_lead'||value==='admin'
export const GOD_PREVIEW_UNCONFIRMED='Laad de actieve voorbeeldrol opnieuw voordat je wisselt.'

export async function confirmedMakerPreviewRole(
 parent:AbortSignal,read:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
){
 return withRequestDeadline(4500,async signal=>{
  const {data,error}=await read(signal)
  return !error&&isMakerPreviewRole(data)?data:null
 },parent).catch(()=>null)
}
