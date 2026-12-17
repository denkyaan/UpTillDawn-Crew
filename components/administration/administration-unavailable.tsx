const text={
 nl:['Administratie tijdelijk niet beschikbaar','Je blijft in Administratie. Vernieuw de pagina om opnieuw te proberen.','Opnieuw proberen'],
 fr:['Administration temporairement indisponible','Vous restez dans Administration. Actualisez la page pour réessayer.','Réessayer'],
 en:['Administration temporarily unavailable','You are still in Administration. Refresh the page to try again.','Try again'],
 de:['Verwaltung vorübergehend nicht verfügbar','Du bleibst in der Verwaltung. Lade die Seite erneut.','Erneut versuchen'],
} as const

/** Keep an already-selected workspace on a transient signed-read failure.
 * Do not mount children or perform an unauthorized read when access is unknown. */
export function AdministrationUnavailable({locale,inAdmin=false}:{locale:keyof typeof text;inAdmin?:boolean}){
 const adminDetail={
  nl:'Je blijft bij dit evenement in Admin. Vernieuw de pagina om opnieuw te proberen.',
  fr:'Vous restez sur cet événement dans Admin. Actualisez la page pour réessayer.',
  en:'You are still in this event in Admin. Refresh the page to try again.',
  de:'Du bleibst bei dieser Veranstaltung in Admin. Lade die Seite erneut.',
 } as const
 const [title,detail,retry]=text[locale]
 return <main className="mx-auto max-w-3xl p-4" data-no-translate>
  <div role="alert" className="space-y-2 rounded-xl border p-4">
   <h1 className="font-bold">{title}</h1>
   <p className="text-sm text-muted-foreground">{inAdmin?adminDetail[locale]:detail}</p>
   <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{retry}</a>
  </div>
 </main>
}
