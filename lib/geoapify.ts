import "server-only"

import {withRequestDeadline} from "./request-deadline.ts"
import {readBoundedUpstreamJson} from "./bounded-upstream-json.ts"
import type {AddressSuggestion} from './address-suggestions.ts'
import {parseGeoapifySuggestions,unavailableGeoapifySuggestions} from './geoapify-suggestions.ts'
import {parseDriverRouteEstimate} from './operations/driver-route-estimate.ts'

export type GeoapifyLocation = AddressSuggestion

function apiKey(){
  const key=process.env.GEOAPIFY_API_KEY?.trim()
  if(!key) throw new Error("Locatiezoeker is nog niet geconfigureerd.")
  return key
}

async function request(path:"autocomplete"|"search",text:string,lang:string,limit:number,parent?:AbortSignal){
  const params=new URLSearchParams({
    text,
    format:"json",
    limit:String(limit),
    lang:["nl","fr","en","de"].includes(lang)?lang:"nl",
    apiKey:apiKey(),
  })
  return withRequestDeadline(5_000,async signal=>{
    const response=await fetch(`https://api.geoapify.com/v1/geocode/${path}?${params.toString()}`,{
      headers:{Accept:"application/json"},cache:"no-store",redirect:"manual",signal,
    })
    if(!response.ok)throw new Error(unavailableGeoapifySuggestions)
    const payload=await readBoundedUpstreamJson(response,256*1024,signal)
    const results=parseGeoapifySuggestions(payload,limit)
    if(results===null)throw new Error(unavailableGeoapifySuggestions)
    return results
  },parent).catch(()=>{throw new Error(unavailableGeoapifySuggestions)})
}

export async function autocompleteGeoapify(text:string,lang="nl",limit=6,signal?:AbortSignal){
  const query=text.trim()
  if(query.length<2)return []
  if(query.length>200)throw new Error("Zoekopdracht is te lang.")
  return request("autocomplete",query,lang,Math.min(Math.max(limit,1),10),signal)
}

export async function geocodeGeoapify(text:string,lang="nl"){
  const query=text.trim()
  if(!query)return null
  const results=await request("search",query,lang,1)
  return results[0]||null
}


export async function drivingRouteGeoapify(
  from:{latitude:number;longitude:number},
  to:{latitude:number;longitude:number},
){
  const params=new URLSearchParams({
    waypoints:`${from.latitude},${from.longitude}|${to.latitude},${to.longitude}`,
    mode:"drive",
    apiKey:apiKey(),
  })
  return withRequestDeadline(8_000,async signal=>{
    const response=await fetch(`https://api.geoapify.com/v1/routing?${params.toString()}`,{
      headers:{Accept:"application/json"},cache:"no-store",redirect:"manual",signal,
    })
    if(!response.ok)throw new Error("Autoroute kon niet worden berekend.")
    const payload=await readBoundedUpstreamJson(response,1024*1024,signal) as
      {features?:Array<{properties?:unknown}>}|null
    const estimate=parseDriverRouteEstimate(payload?.features?.[0]?.properties)
    if(!estimate)throw new Error("Autorijtijd kon niet worden berekend.")
    return estimate
  })
}
export async function drivingMinutesGeoapify(from:{latitude:number;longitude:number},to:{latitude:number;longitude:number}){
  return (await drivingRouteGeoapify(from,to)).minutes
}
