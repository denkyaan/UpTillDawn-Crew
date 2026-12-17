"use client"

import {createContext} from "react"

export const helpDestinations=["events","briefings","operations","settings"] as const
export type HelpDestination=(typeof helpDestinations)[number]
export const HelpDestinationAvailability=createContext<Readonly<Partial<Record<HelpDestination,boolean>>>>({})
