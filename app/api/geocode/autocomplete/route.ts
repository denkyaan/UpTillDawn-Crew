import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/crew-server"
import { autocompleteGeoapify } from "@/lib/geoapify"

import {addressLookupDeadlineMs,readAddressLookup} from "@/lib/address-lookup-deadline"
import {withRequestDeadline} from "@/lib/request-deadline"

export const dynamic="force-dynamic"

type RateLimitResult={allowed?:unknown;retry_after?:unknown}
const unavailable=()=>NextResponse.json(
  {error:"Locatiezoeker tijdelijk niet beschikbaar."},
  {status:503,headers:{"Cache-Control":"no-store"}},
)

export async function GET(request:NextRequest){
  try{return await withRequestDeadline(addressLookupDeadlineMs,signal=>lookup(request,signal),request.signal)}
  catch{return unavailable()}
}

async function lookup(request:NextRequest,signal:AbortSignal){
  const s=await createClient()
  signal.throwIfAborted()
  const {data:{user}}=await withRequestDeadline(2_000,()=>s.auth.getUser(),signal)
  if(!user)return NextResponse.json({error:"Aanmelden vereist."},{status:401,headers:{"Cache-Control":"no-store"}})

  const {data:isApproved,error:approvalError}=await readAddressLookup(signal,attempt=>s.rpc("upt_is_approved").retry(false).abortSignal(attempt))
  // Address autocomplete is part of each approved user's own profile flow.
  // Role authorization belongs to profile mutation RPCs, not this read-only
  // suggestion endpoint; Staff and Responsible must be able to complete it.
  if(approvalError||(isApproved!==false&&isApproved!==true))return unavailable()
  if(isApproved===false){
    return NextResponse.json({error:"Geen toegang."},{status:403,headers:{"Cache-Control":"no-store"}})
  }

  const query=(request.nextUrl.searchParams.get("q")||"").trim()
  const lang=(request.nextUrl.searchParams.get("lang")||"nl").slice(0,2).toLowerCase()
  if(query.length<2)return NextResponse.json({results:[]},{headers:{"Cache-Control":"no-store"}})
  if(query.length>200)return NextResponse.json({error:"Zoekopdracht is te lang."},{status:400,headers:{"Cache-Control":"no-store"}})

  // The RPC is introduced by the migration in this branch. Keep the runtime
  // function name while allowing CI to typecheck against the generated schema
  // until database types are regenerated after the migration is deployed.
  const {data:rateData,error:rateError}=await readAddressLookup(signal,attempt=>s.rpc("upt_geoapify_rate_limit" as "upt_is_approved").retry(false).abortSignal(attempt))
  const rate=rateData as unknown as RateLimitResult|null
  if(rateError||(rate?.allowed!==true&&rate?.allowed!==false))return unavailable()
  if(rate.allowed===false){
    const seconds=rate.retry_after
    const retryAfter=typeof seconds==="number"&&Number.isSafeInteger(seconds)&&seconds>0?seconds:60
    return NextResponse.json(
      {error:"Te veel locatiezoekopdrachten. Probeer over enkele seconden opnieuw."},
      {status:429,headers:{"Retry-After":String(retryAfter),"Cache-Control":"no-store"}},
    )
  }


  try{
    const results=await autocompleteGeoapify(query,lang,6,signal)
    return NextResponse.json({results},{headers:{"Cache-Control":"no-store"}})
  }catch(error){
    const message=error instanceof Error?error.message:"Locaties konden niet worden opgezocht."
    const unavailable=message==="Locatiezoeker is nog niet geconfigureerd."
    return NextResponse.json({error:message,...(unavailable?{code:"lookup_unconfigured"}:{})},
      {status:unavailable?503:502,headers:{"Cache-Control":"no-store"}})
  }
}
