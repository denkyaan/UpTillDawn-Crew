const supportedYear=(date:Date)=>date.getUTCFullYear()>=1&&date.getUTCFullYear()<=9999

/** Convert stored UTC instants to a datetime-local value with an explicit offset. */
export function localDateInputValue(iso:string,offsetMinutes:number):string{
 if(!iso||!Number.isFinite(offsetMinutes))return ''
 const date=new Date(iso)
 if(!supportedYear(date))return ''
 const local=new Date(date.getTime()-offsetMinutes*60_000)
 return supportedYear(local)?local.toISOString().slice(0,16):''
}

export function localDateInputLabel(name:string):string{
 if(name.includes('deadline'))return 'Aanmelddeadline'
 return name.includes('end')?'Einde':'Begin'
}

/** Reject wall times the device would silently move across a clock change. */
export function enteredLocalDateIso(value:string):string{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return ''
 const date=new Date(value)
 if(!supportedYear(date))return ''
 const iso=date.toISOString()
 return localDateInputValue(iso,date.getTimezoneOffset())===value?iso:''
}

/** Find the second instant only when the clock repeats the exact wall time. */
export function repeatedLocalDateIso(value:string,first:string):string{
 if(!first)return ''
 const earlier=new Date(first)
 if(!supportedYear(earlier))return ''
 const after=new Date(earlier.getTime()+86_400_000)
 const minutes=after.getTimezoneOffset()-earlier.getTimezoneOffset()
 if(minutes<=0)return ''
 const later=new Date(earlier.getTime()+minutes*60_000)
 if(!supportedYear(later))return ''
 const iso=later.toISOString()
 return localDateInputValue(iso,later.getTimezoneOffset())===value?iso:''
}

export function localDateInputMessages(language:string):readonly [string,string,string,string]{
 switch(language.toLowerCase().split('-')[0]){
  case 'fr':return ["Cette heure n’existe pas à cette date dans le fuseau horaire de votre appareil. Choisissez une autre heure.","Cette heure se répète. Choisissez laquelle.","Première fois","Deuxième fois"]
  case 'en':return ["This time does not exist on that date in your device’s time zone. Choose another time.","This time occurs twice. Choose which one.","First occurrence","Second occurrence"]
  case 'de':return ["Diese Uhrzeit gibt es an diesem Datum in der Zeitzone deines Geräts nicht. Wähle eine andere Uhrzeit.","Diese Uhrzeit kommt zweimal vor. Bitte auswählen.","Erstes Vorkommen","Zweites Vorkommen"]
  default:return ["Dit tijdstip bestaat op die datum niet in de tijdzone van je toestel. Kies een ander tijdstip.","Dit tijdstip komt twee keer voor. Kies welk van de twee.","Eerste keer","Tweede keer"]
 }
}
