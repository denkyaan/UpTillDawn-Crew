const copy={
 nl:['Promotie tijdelijk niet beschikbaar','Je blijft in Promotie. Probeer de toegangscontrole opnieuw.','Opnieuw proberen'],
 fr:['Promotion temporairement indisponible','Vous restez dans Promotion. Relancez le contrôle d’accès.','Réessayer'],
 en:['Promotion temporarily unavailable','You are still in Promotion. Retry the access check.','Try again'],
 de:['Promotion vorübergehend nicht verfügbar','Du bleibst in der Promotion. Versuche die Zugriffsprüfung erneut.','Erneut versuchen'],
} as const

export function PromotionUnavailable({locale}:{locale:keyof typeof copy}){
 const [title,detail,retry]=copy[locale]
 return <section role="alert" data-no-translate className="mx-auto max-w-3xl space-y-3 p-4">
  <h1 className="font-bold">{title}</h1>
  <p className="text-sm text-muted-foreground">{detail}</p>
  <a href="" className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{retry}</a>
 </section>
}
