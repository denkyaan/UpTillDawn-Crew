'use client'

import type {ReactNode} from 'react'
import {VerifiedFileDownload} from './verified-csv-download'

const copy={
 nl:{unavailable:'Excel-bestand niet beschikbaar. Probeer opnieuw.',loading:'Excel-bestand voorbereiden…'},
 fr:{unavailable:'Fichier Excel indisponible. Réessayez.',loading:'Préparation du fichier Excel…'},
 en:{unavailable:'Excel file unavailable. Try again.',loading:'Preparing Excel file…'},
 de:{unavailable:'Excel-Datei nicht verfügbar. Versuche es erneut.',loading:'Excel-Datei wird vorbereitet…'},
} as const

export function VerifiedXlsxDownload({href,filename,locale,className,describedBy,salesExport,children}:{
 href:string;filename:string;locale:keyof typeof copy;className:string;describedBy?:string;salesExport?:boolean;children:ReactNode
}){
 return <VerifiedFileDownload key={href+':'+filename} href={href} filename={filename} format="xlsx" timeoutMs={20_000}
   className={className} copy={copy[locale]} describedBy={describedBy} salesExport={salesExport}>{children}</VerifiedFileDownload>
}
