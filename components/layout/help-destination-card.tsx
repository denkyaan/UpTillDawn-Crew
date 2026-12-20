"use client"

import {useContext} from "react"
import Link from "next/link"
import {HelpDestinationAvailability,type HelpDestination} from "./help-destination-availability"

export function HelpDestinationCard({destination,title,description}:{
 destination:HelpDestination
 title:string
 description:string
}){
 const availability=useContext(HelpDestinationAvailability)
 const content=<><h2 className="font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{description}</p></>
 return availability[destination]
  ? <Link className="rounded-xl border p-4 hover:bg-muted" href={"/"+destination}>{content}</Link>
  : <article className="rounded-xl border p-4">{content}<p className="mt-2 text-sm text-muted-foreground">Deze functie is verborgen voor jouw rol of huidige context.</p></article>
}
