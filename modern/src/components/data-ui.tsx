import type {ReactNode} from "react"
import {useLocale} from "../lib/use-locale"

const readCopy={
 nl:{loading:"Gegevens worden opgehaald…",failure:"Gegevens tijdelijk onbereikbaar.",empty:"Geen gegevens beschikbaar voor je huidige toegang."},
 fr:{loading:"Chargement des données…",failure:"Données temporairement indisponibles.",empty:"Aucune donnée disponible pour votre niveau d’accès."},
 en:{loading:"Loading data…",failure:"Data temporarily unavailable.",empty:"No data available for your current access."},
 de:{loading:"Daten werden geladen…",failure:"Daten vorübergehend nicht verfügbar.",empty:"Für deinen aktuellen Zugriff sind keine Daten verfügbar."},
} as const

export function WhenLoading({loading,error,children,loadingLabel,failureLabel}:{loading:boolean;error:string|null;children:ReactNode;loadingLabel?:string;failureLabel?:string}){
 const text=readCopy[useLocale().locale]
 if(loading)return <p role="status" className="notice">{loadingLabel??text.loading}</p>
 if(error)return <p role="alert" className="error">{failureLabel??text.failure}</p>
 return <>{children}</>
}
export function DataList({children,empty,emptyLabel}:{children:ReactNode;empty:boolean;emptyLabel?:string}){
 const text=readCopy[useLocale().locale]
 return empty?<p className="muted">{emptyLabel??text.empty}</p>:<ul className="list">{children}</ul>
}
export function Refresh({onClick,label}:{onClick:()=>void;label?:string}){
 const {t}=useLocale()
 return <button type="button" className="primary" onClick={onClick}>{label??t.refresh}</button>
}
export function Timestamp({value,locale}:{value:string|null|undefined;locale?:string}){
 const settings=useLocale()
 if(!value)return <span className="muted">—</span>
 const time=Date.parse(value)
 return <time dateTime={value}>{Number.isFinite(time)?new Intl.DateTimeFormat(locale??settings.locale,{dateStyle:"medium",timeStyle:"short"}).format(new Date(time)):"—"}</time>
}
export function LocalMoney({amount,currency="EUR"}:{amount:number;currency?:string}){
 if(!Number.isFinite(amount))return <>—</>
 const safeCurrency=/^[A-Z]{3}$/.test(currency)?currency:"EUR"
 try{return <>{new Intl.NumberFormat(undefined,{style:"currency",currency:safeCurrency}).format(amount)}</>}
 catch{return <>—</>}
}
