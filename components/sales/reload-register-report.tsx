'use client'

/** Force a new snapshot, not just scrolling to the existing report anchor. */
export function ReloadRegisterReport({label}:{label:string}){
 return <button type="button" className="underline" onClick={()=>window.location.reload()}>{label}</button>
}
