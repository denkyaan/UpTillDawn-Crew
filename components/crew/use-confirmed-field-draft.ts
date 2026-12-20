"use client"

import {useState} from 'react'

/** An unedited field follows confirmed updates; a local draft survives them. */
export function useConfirmedFieldDraft(saved:string){
  const [field,setField]=useState<{saved:string;draft:string|null}>({saved,draft:null})
  const confirmedChanged=field.saved!==saved
  const draft=confirmedChanged&&field.draft?.trim()===saved?null:field.draft
  if(field.saved!==saved)setField({saved,draft})
  return {value:draft??saved,setValue:(value:string)=>setField({saved,draft:value===saved?null:value})}
}
