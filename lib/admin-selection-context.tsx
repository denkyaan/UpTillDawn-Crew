"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"

import {EMPTY_ADMIN_SELECTION as EMPTY,mergeAdminSelection,restoreAdminSelection,type AdminSelection,type AdminSelectionPatch as Patch} from './admin-selection'
export type {AdminSelection} from './admin-selection'

type Value={
  selection:AdminSelection
  setSelection:(patch:Patch)=>void
  clearSelection:()=>void
  href:(base:string,patch?:Patch)=>string
}
const KEY="uptilldawn-admin-selection-v1"
const Context=createContext<Value|null>(null)

function selectionFromUrl():AdminSelection{
  const {pathname,search}=window.location
  const params=new URLSearchParams(search)
  const commandEvent=pathname.match(/^\/(?:portals\/administration\/modules\/)?events\/([0-9a-f-]{36})\/command\/?$/i)?.[1]??null
  return {
    eventId:commandEvent??params.get("event"),workplaceId:params.get("workplace"),
    userId:params.get("user"),shiftId:params.get("shift"),focus:params.get("focus"),
  }
}

function encodeHref(base:string,selection:AdminSelection){
  const [path,hashPart]=base.split("#",2)
  const [pathname,queryPart]=path.split("?",2)
  const params=new URLSearchParams(queryPart||"")
  const pairs:[keyof AdminSelection,string][]=[
    ["eventId","event"],["workplaceId","workplace"],["userId","user"],["shiftId","shift"],["focus","focus"],
  ]
  for(const [key,param] of pairs){
    const value=selection[key]
    if(value)params.set(param,value)
    else params.delete(param)
  }
  const query=params.toString()
  return pathname+(query?"?"+query:"")+(hashPart?"#"+hashPart:"")
}

export function AdminSelectionProvider({children}:{children:React.ReactNode}){
  // Keep SSR and the first browser render identical. Browser-persisted
  // selection is restored after mount, then all generated links update normally.
  const [selection,setState]=useState<AdminSelection>(EMPTY)

  useEffect(()=>{
    queueMicrotask(()=>{
      const fromUrl=selectionFromUrl()
      let saved:unknown
      try{saved=JSON.parse(window.localStorage.getItem(KEY)||'null')}catch{}
      setState(restoreAdminSelection(saved,Object.fromEntries(Object.entries(fromUrl).filter(([,value])=>value!==null))))
    })
  },[])

  const setSelection=useCallback((patch:Patch)=>{
    setState(current=>{
      const next=mergeAdminSelection(current,patch)
      try{window.localStorage.setItem(KEY,JSON.stringify({...next,scoped:1}))}catch{}
      return next
    })
  },[])

  useEffect(()=>{
    const onHistory=()=>{
      const next=selectionFromUrl()
      // Only a history entry with explicit context replaces the current selection.
      if(Object.values(next).some(value=>value!==null))setSelection(next)
    }
    window.addEventListener("popstate",onHistory)
    return()=>window.removeEventListener("popstate",onHistory)
  },[setSelection])

  const clearSelection=useCallback(()=>{
    setState(EMPTY)
    try{window.localStorage.removeItem(KEY)}catch{}
  },[])

  const href=useCallback((base:string,patch:Patch={})=>encodeHref(base,mergeAdminSelection(selection,patch)),[selection])
  const value=useMemo(()=>({selection,setSelection,clearSelection,href}),[selection,setSelection,clearSelection,href])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useAdminSelection(){
  const value=useContext(Context)
  if(!value)throw new Error("useAdminSelection must be used inside AdminSelectionProvider")
  return value
}
