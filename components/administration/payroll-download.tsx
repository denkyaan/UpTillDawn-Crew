"use client"

import type {ReactNode} from 'react'
import {VerifiedCsvDownload} from './verified-csv-download'

const messages={
 nl:{unavailable:'Loonexport tijdelijk niet beschikbaar.',empty:'Dit evenement heeft geen goedgekeurde uren om te exporteren.',loading:'Loonexport voorbereiden…'},
 fr:{unavailable:'Export de paie temporairement indisponible.',empty:'Aucune heure approuvée à exporter pour cet événement.',loading:'Préparation de l’export de paie…'},
 en:{unavailable:'Payroll export temporarily unavailable.',empty:'This event has no approved hours to export.',loading:'Preparing payroll export…'},
 de:{unavailable:'Lohnexport vorübergehend nicht verfügbar.',empty:'Für diese Veranstaltung gibt es keine genehmigten Stunden zum Exportieren.',loading:'Lohnexport wird vorbereitet…'},
} as const

export function PayrollDownload({event,locale,className,children}:{event:string;locale:keyof typeof messages;className:string;children:ReactNode}){
 const href='/api/administration/payroll/export?event='+encodeURIComponent(event)
 const filename='approved-payroll-'+event+'.csv'
 return <VerifiedCsvDownload href={href} filename={filename} emptyError="no_approved_timesheets"
   timeoutMs={8000} className={className} copy={messages[locale]}>{children}</VerifiedCsvDownload>
}
