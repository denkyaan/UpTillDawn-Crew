'use client'

import type {ReactNode} from 'react'
import {VerifiedCsvDownload} from './verified-csv-download'

const copy={
 nl:{unavailable:'Financieel CSV-overzicht tijdelijk niet beschikbaar.',loading:'Financieel CSV-overzicht voorbereiden…',tooLarge:'Dit overzicht bevat te veel records voor één export.'},
 fr:{unavailable:'Le rapport financier CSV est temporairement indisponible.',loading:'Préparation du rapport financier CSV…',tooLarge:'Ce rapport contient trop de données pour un seul export.'},
 en:{unavailable:'The finance CSV report is temporarily unavailable.',loading:'Preparing the finance CSV report…',tooLarge:'This report contains too many records for one export.'},
 de:{unavailable:'Der Finanzbericht als CSV ist vorübergehend nicht verfügbar.',loading:'Finanzbericht als CSV wird vorbereitet…',tooLarge:'Dieser Bericht enthält zu viele Datensätze für einen einzigen Export.'},
} as const

export function FinanceCsvDownload({locale,className,children}:{locale:keyof typeof copy;className:string;children:ReactNode}){
 return <VerifiedCsvDownload href="/api/administration/finance/export" filename="administration-finance.csv"
   timeoutMs={30000} className={className} copy={copy[locale]}>{children}</VerifiedCsvDownload>
}
