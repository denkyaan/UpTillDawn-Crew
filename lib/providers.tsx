"use client"

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import type { Session, User } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/crew-client"
import { clearOfflineIdentity } from "@/lib/crew-offline-snapshot"
import { withRequestDeadline } from "./request-deadline.ts"

export type UiRole = "employee" | "responsible_lead" | "admin"

interface UserProfile {
  id: string
  full_name: string
  profile_photo_url: string | null
  approved: boolean
  role: "staff" | "responsible_lead" | "admin"
  account_blocked?: boolean
}

interface AuthContextType {
  user: User | null
  session: Session | null
  profile: UserProfile | null
  profileUnavailable: boolean
  roles: UiRole[]
  isAdmin: boolean
  realIsAdmin: boolean
  isOwner: boolean
  roleMode: UiRole | null
  loading: boolean
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextType>({user:null,session:null,profile:null,profileUnavailable:false,roles:[],isAdmin:false,realIsAdmin:false,isOwner:false,roleMode:null,loading:true,refreshProfile:async()=>{}})

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const supabase=useMemo(()=>createClient(),[])
  const [user,setUser]=useState<User|null>(null)
  const [session,setSession]=useState<Session|null>(null)
  const [profile,setProfile]=useState<UserProfile|null>(null)
  const [profileUnavailable,setProfileUnavailable]=useState(false)
  const [roles,setRoles]=useState<UiRole[]>([])
  const [roleMode,setRoleModeState]=useState<UiRole|null>(null)
  const [isOwner,setIsOwner]=useState(false)
  const [loading,setLoading]=useState(true)
  const userRef=useRef<User|null>(null)
  const profileRequestRef=useRef<{userId:string;controller:AbortController;promise:Promise<void>}|null>(null)
  const lastProfileLoadRef=useRef(0)

  const clearProfile=useCallback(()=>{
    setProfile(null);setRoles([]);setRoleModeState(null);setIsOwner(false)
  },[])

  const applySession=useCallback((nextSession:Session|null)=>{
    const nextUser=nextSession?.user??null
    if(userRef.current?.id!==nextUser?.id){
      profileRequestRef.current?.controller.abort()
      profileRequestRef.current=null
      lastProfileLoadRef.current=0
      clearProfile()
      setProfileUnavailable(false)
      if(nextUser)setLoading(true)
    }
    userRef.current=nextUser
    setSession(nextSession);setUser(nextUser)
    return nextUser
  },[clearProfile])

  const loadProfile=useCallback(async(userId:string,force=false)=>{
    if(userRef.current?.id!==userId)return
    if(!force&&Date.now()-lastProfileLoadRef.current<15_000)return
    const inFlight=profileRequestRef.current
    if(inFlight?.userId===userId)return inFlight.promise
    const controller=new AbortController()

    const promise=Promise.resolve().then(async()=>{
      // One PostgREST-verified, self-scoped JWT context replaces three
      // independent profile/Owner/role RPCs on login, focus and role changes.
      // This function is SECURITY INVOKER, is not callable by anon, and
      // derives owner and role only from the live database.
      type SessionContext={id:string;full_name:string|null;profile_photo_url:string|null;
        approved:boolean;role:string;account_blocked:boolean;is_owner:boolean;
        effective_role:string|null}
      if(controller.signal.aborted)return
      type ProfileReply={data:SessionContext[]|null;error:unknown}
      const readContext=supabase.rpc.bind(supabase) as unknown as
        (name:'upt_current_session_context')=>{abortSignal(signal:AbortSignal):PromiseLike<ProfileReply>}
      let result:ProfileReply|null
      try{
        result=await withRequestDeadline(7500,
          signal=>readContext('upt_current_session_context').abortSignal(signal),controller.signal)
      }
      catch{result=null}
      if(profileRequestRef.current?.controller!==controller||userRef.current?.id!==userId)return
      const data=Array.isArray(result?.data)&&result.data.length===1?result.data[0]:null
      lastProfileLoadRef.current=Date.now()
      if(!result||result.error){
        clearProfile();setProfileUnavailable(true);return
      }
      setProfileUnavailable(false)
      const role=data?.role
      if(!data||data.id!==userId||(role!=="staff"&&role!=="responsible_lead"&&role!=="admin")){
        clearProfile();return
      }
      const owner=data.is_owner===true
      if((data.account_blocked&&!owner)||(!data.approved&&!owner)){
        clearProfile();return
      }
      setIsOwner(owner)
      setProfile({id:data.id,full_name:data.full_name??"",profile_photo_url:data.profile_photo_url,approved:data.approved||owner,role})
      const baseUiRole:UiRole=role==="staff"?"employee":role
      const effectiveRole=(role==="admin"||owner)?data.effective_role:role
      const resolved:UiRole=effectiveRole==="responsible_lead"?"responsible_lead":
        (effectiveRole==="staff"||effectiveRole==="employee")?"employee":
        effectiveRole==="admin"?"admin":baseUiRole
      setRoles([resolved])
      setRoleModeState(resolved)
    }).finally(()=>{if(profileRequestRef.current?.controller===controller)profileRequestRef.current=null})

    profileRequestRef.current={userId,controller,promise}
    return promise
  },[clearProfile,supabase])

  useEffect(()=>{
    let alive=true,sawAuthEvent=false,sessionReadNeedsRetry=false
    const refreshAuth=async()=>{
      sessionReadNeedsRetry=false
      const result=await withRequestDeadline(8_000,()=>supabase.auth.getSession()).catch(()=>null)
      if(!alive||sawAuthEvent)return
      if(!result?.data||result.error){
        sessionReadNeedsRetry=true
        setProfileUnavailable(true);setLoading(false);return
      }
      const currentUser=applySession(result.data.session)
      if(currentUser)await loadProfile(currentUser.id,true)
      else{setProfileUnavailable(false);await clearOfflineIdentity().catch(()=>{})}
      if(alive&&!sawAuthEvent)setLoading(false)
    }
    void refreshAuth()

    // Refresh authorization state on meaningful user activity instead of
    // polling Supabase every 30 seconds in every open tab. This keeps role
    // revocation responsive when a user returns to the app while eliminating
    // continuous background profile/RPC traffic.
    const focus=()=>{
      const currentUser=userRef.current
      if(currentUser)void loadProfile(currentUser.id)
    }
    const visibility=()=>{
      const currentUser=userRef.current
      if(currentUser&&document.visibilityState==="visible")void loadProfile(currentUser.id)
    }
    const online=()=>{
      const currentUser=userRef.current
      if(currentUser)void loadProfile(currentUser.id,true)
      // Re-read an unavailable startup session once the connection returns.
      // A newer auth event (including sign-out) always takes precedence.
      else if(sessionReadNeedsRetry&&!sawAuthEvent)void refreshAuth()
    }
    window.addEventListener("focus",focus)
    window.addEventListener("online",online)
    document.addEventListener("visibilitychange",visibility)

    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,currentSession)=>{
      // The SDK also emits a null INITIAL_SESSION after a failed read.
      // Only a confirmed getSession result or a later auth event can sign out.
      if(event==="INITIAL_SESSION"&&(!currentSession||sawAuthEvent))return
      const firstEvent=!sawAuthEvent
      sawAuthEvent=true
      const previousId=userRef.current?.id
      const nextUser=applySession(currentSession)
      if(nextUser){
        if(firstEvent||nextUser.id!==previousId||event==="SIGNED_IN")setTimeout(async()=>{
          if(!alive||userRef.current?.id!==nextUser.id)return
          await loadProfile(nextUser.id,true)
          if(alive&&userRef.current?.id===nextUser.id)setLoading(false)
        },0)
      }else{
        setProfileUnavailable(false);setLoading(false);void clearOfflineIdentity().catch(()=>{})
      }
    })

    return()=>{
      alive=false
      profileRequestRef.current?.controller.abort()
      profileRequestRef.current=null
      window.removeEventListener("focus",focus)
      window.removeEventListener("online",online)
      document.removeEventListener("visibilitychange",visibility)
      subscription.unsubscribe()
    }
  },[applySession,loadProfile,supabase])

  const realIsAdmin = profile?.role === "admin" || isOwner
  const effectiveRoles:UiRole[]=roles
  const effectiveIsAdmin=effectiveRoles.includes("admin")

  return <AuthContext.Provider value={{user,session,profile,profileUnavailable,roles:effectiveRoles,isAdmin:effectiveIsAdmin,realIsAdmin:Boolean(realIsAdmin),isOwner,roleMode,loading,refreshProfile:async()=>{if(user)await loadProfile(user.id,true)}}}>{children}</AuthContext.Provider>
}

export function useAuth(){return useContext(AuthContext)}
export function useDisplayName(fallback="Personeel"):string{const{profile,user}=useAuth();if(profile?.full_name)return profile.full_name;if(user?.email)return user.email.split("@")[0];return fallback}
