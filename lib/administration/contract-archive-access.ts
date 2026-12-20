import "server-only"
import {createClient} from "@/lib/supabase/crew-server"
import {getCurrentUser} from "@/lib/actions/auth"
import {canOpenPortal,type PortalAssignment} from "@/lib/portal-access"
import type {ArchiveStorageClient} from "./contract-archive-server"

/**
 * Return a session-bound storage client only after checking administration access.
 * Storage RLS must independently permit the operation; this is not a privilege bypass.
 */
export async function authorizedContractStorage(signal?:AbortSignal):Promise<ArchiveStorageClient>{
 signal?.throwIfAborted()
 const user=await getCurrentUser()
 signal?.throwIfAborted()
 if(!user||(!user.approved&&!user.isOwner)||(user.account_blocked&&!user.isOwner))throw new Error("Contract archive access denied")
 const db=await createClient()
 signal?.throwIfAborted()
 if(!user.isAdmin&&!user.isOwner){
  const query=db.rpc("upt_my_portal_assignments")
  const {data,error}=await (signal?query.retry(false).abortSignal(signal):query)
  signal?.throwIfAborted()
  if(error||!canOpenPortal("administration",(data??[]) as PortalAssignment[],{
   approved:user.approved,blocked:Boolean(user.account_blocked)
  }))throw new Error("Contract archive access denied")
 }
 return db
}
