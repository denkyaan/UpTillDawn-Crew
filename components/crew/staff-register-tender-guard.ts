'use client'

import {createContext,useContext,useLayoutEffect} from 'react'

export const StaffRegisterTenderGuard=createContext<((active:boolean)=>void)|null>(null)

/** A single mounted signed till owns the guard; a preview owns none. */
export function useStaffRegisterTenderGuard(active:boolean){
 const report=useContext(StaffRegisterTenderGuard)
 useLayoutEffect(()=>{
  if(!active||!report)return
  report(true)
  return ()=>report(false)
 },[active,report])
}
