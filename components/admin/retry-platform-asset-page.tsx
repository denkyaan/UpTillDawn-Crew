'use client'

export function RetryPlatformAssetPage({label}:{label:string}){
 return <button type="button" className="rounded-lg border px-3 py-2" onClick={()=>window.location.reload()}>{label}</button>
}
