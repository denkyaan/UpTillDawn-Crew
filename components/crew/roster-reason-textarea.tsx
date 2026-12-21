'use client'

import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {rosterReasonLength} from '@/lib/crew/roster-form-control'

export function RosterReasonTextarea({locale,max,placeholder,className}:{
 locale:SupportedUiLocale
 max:500|1000
 placeholder:string
 className:string
}){
 const limit=max.toLocaleString(locale)
 const message={
  nl:`Gebruik tussen 3 en ${limit} tekens voor de reden.`,
  fr:`Utilisez entre 3 et ${limit} caractères pour le motif.`,
  en:`Use between 3 and ${limit} characters for the reason.`,
  de:`Gib für die Begründung 3 bis ${limit} Zeichen ein.`,
 }[locale]
 return <textarea name="reason" required placeholder={placeholder} className={className} onInput={({currentTarget})=>{
  const length=rosterReasonLength(currentTarget.value)
  currentTarget.setCustomValidity(length<3||length>max?message:'')
 }}/>
}
