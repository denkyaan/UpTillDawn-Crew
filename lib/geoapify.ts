import "server-only"

import type {AddressSuggestion} from './address-suggestions.ts'
import {parseGeoapifySuggestions,unavailableGeoapifySuggestions} from './geoapify-suggestions.ts'

export type GeoapifyLocation = AddressSuggestion

function apiKey(){
  const key=process.env.GEOAPIFY_API_KEY?.trim()
  if(!key) throw new Error("Locatiezoeker is nog niet geconfigureerd.")
  return key
}

async function request(path:"autocomplete"|"search",text:string,lang:string,limit:number){
  const params=new URLSearchParams({
    text,
    format:"json",
    limit:String(limit),
    lang:["nl","fr","en","de"].includes(lang)?lang:"nl",
    apiKey:apiKey(),
  })
  const response=await fetch(`https://api.geoapify.com/v1/geocode/${path}?${params.toString()}`,{
    headers:{Accept:"application/json"},
    cache:"no-store",
    signal:AbortSignal.timeout(8_000),
  })
  if(!response.ok)throw new Error(unavailableGeoapifySuggestions)
  const payload:unknown=await response.json().catch(()=>null)
  const results=parseGeoapifySuggestions(payload,limit)
  if(results===null)throw new Error(unavailableGeoapifySuggestions)
  return results
}

export async function autocompleteGeoapify(text:string,lang="nl",limit=6){
  const query=text.trim()
  if(query.length<2)return []
  if(query.length>200)throw new Error("Zoekopdracht is te lang.")
  return request("autocomplete",query,lang,Math.min(Math.max(limit,1),10))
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
  const response=await fetch(`https://api.geoapify.com/v1/routing?${params.toString()}`,{
    headers:{Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(8_000),
  })
  if(!response.ok)throw new Error("Autoroute kon niet worden berekend.")
  const payload=await response.json() as {features?:Array<{properties?:{time?:number;distance?:number}}>}
  const properties=payload.features?.[0]?.properties
  if(typeof properties?.time!=="number"||!Number.isFinite(properties.time)||properties.time<0)throw new Error("Autorijtijd kon niet worden berekend.")
  const distance=typeof properties.distance==="number"&&Number.isFinite(properties.distance)?properties.distance:0
  return {minutes:Math.max(1,Math.ceil(properties.time/60)),kilometers:Math.max(0,Math.round(distance/10)/100)}
}
export async function drivingMinutesGeoapify(from:{latitude:number;longitude:number},to:{latitude:number;longitude:number}){
  return (await drivingRouteGeoapify(from,to)).minutes
}
