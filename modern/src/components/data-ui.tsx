import type {ReactNode} from "react"

export function WhenLoading({loading,error,children,loadingLabel="Gegevens worden opgehaald…",failureLabel="Gegevens tijdelijk onbereikbaar. Er zijn geen wijzigingen uitgevoerd."}:{loading:boolean;error:string|null;children:ReactNode;loadingLabel?:string;failureLabel?:string}){
 if(loading)return <p role="status" className="notice">{loadingLabel}</p>
 if(error)return <p role="alert" className="error">{failureLabel}</p>
 return <>{children}</>
}
export function DataList({children,empty,emptyLabel="Geen gegevens beschikbaar voor je huidige toegang."}:{children:ReactNode;empty:boolean;emptyLabel?:string}){
 return empty?<p className="muted">{emptyLabel}</p>:<ul className="list">{children}</ul>
}
export function Refresh({onClick,label="Vernieuwen"}:{onClick:()=>void;label?:string}){
 return <button type="button" className="primary" onClick={onClick}>{label}</button>
}
export function Timestamp({value,locale}:{value:string|null|undefined;locale?:string}){
 if(!value)return <span className="muted">—</span>
 const time=Date.parse(value)
 return <time dateTime={value}>{Number.isFinite(time)?new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short"}).format(new Date(time)):"—"}</time>
}
export function LocalMoney({amount,currency="EUR"}:{amount:number;currency?:string}){
 if(!Number.isFinite(amount))return <>—</>
 const safeCurrency=/^[A-Z]{3}$/.test(currency)?currency:"EUR"
 try{return <>{new Intl.NumberFormat(undefined,{style:"currency",currency:safeCurrency}).format(amount)}</>}
 catch{return <>—</>}
}
