import {redirect} from 'next/navigation'
import {getCurrentUser} from '@/lib/actions/auth'
import {requestUiLocale} from '@/lib/server-locale'
import {VerifiedXlsxDownload} from '@/components/administration/verified-xlsx-download'

const copy={
 nl:['Urenexport alleen voor beheerders.','XLSX downloaden'],
 fr:['Export des heures réservé aux administrateurs.','Télécharger le XLSX'],
 en:['Only administrators can export work hours.','Download XLSX'],
 de:['Nur Administratoren können Arbeitsstunden exportieren.','XLSX herunterladen'],
} as const

export default async function Page(){
 if(!(await getCurrentUser())?.isAdmin) redirect('/')
 const locale=await requestUiLocale()
 return <main className="p-6"><h1 className="text-3xl font-bold">Excel</h1>
   <p className="my-4 text-muted-foreground">{copy[locale][0]}</p>
   <VerifiedXlsxDownload href="/api/uptilldawn/export" filename="uptilldawn-uren.xlsx" locale={locale}
    className="rounded-xl border px-4 py-3">{copy[locale][1]}</VerifiedXlsxDownload></main>
}
