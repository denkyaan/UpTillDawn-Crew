"use client"

import { useEffect } from "react"
import type { ExtendedUiLocale } from "@/lib/ui-translation-extensions"
import { translateRuntimeUi } from "@/lib/ui-translation-runtime"
import {
  LANGUAGE_APPLIED_EVENT,
  LANGUAGE_CHANGE_EVENT,
  deviceUiLocale,
  initialUiLocale,
  initialUiLocaleSource,
  parseUiLocale,
  persistUiLocale,
  storedUiLocaleSource,
  type LocaleSource,
} from "@/lib/locale-preferences"
const originalText = new WeakMap<Text, string>()
const renderedText = new WeakMap<Text, string>()
const originalAttributes = new WeakMap<Element, Map<string, string>>()
const renderedAttributes = new WeakMap<Element, Map<string, string>>()
const attributes = ["placeholder", "aria-label", "aria-description", "title", "alt"] as const

function isExcluded(node: Node) {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement
  return Boolean(element?.closest("[data-no-translate]"))
}

function translateTextNode(node: Text, locale: ExtendedUiLocale) {
  if (isExcluded(node)) return
  const current = node.nodeValue || ""
  if (!current.trim()) return
  const previousRendered = renderedText.get(node)
  if (!originalText.has(node) || (previousRendered !== undefined && current !== previousRendered)) originalText.set(node, current)
  const original = originalText.get(node) || current
  const leading = original.match(/^\s*/)?.[0] || ""
  const trailing = original.match(/\s*$/)?.[0] || ""
  const next = `${leading}${translateRuntimeUi(original.trim(), locale)}${trailing}`
  renderedText.set(node, next)
  if (node.nodeValue !== next) node.nodeValue = next
}

function translateElementAttributes(element: Element, locale: ExtendedUiLocale) {
  if (element.closest("[data-no-translate]")) return
  let originals = originalAttributes.get(element)
  if (!originals) { originals = new Map<string, string>(); originalAttributes.set(element, originals) }
  let rendered = renderedAttributes.get(element)
  if (!rendered) { rendered = new Map<string, string>(); renderedAttributes.set(element, rendered) }
  for (const attribute of attributes) {
    if (!element.hasAttribute(attribute)) continue
    const current = element.getAttribute(attribute) || ""
    const previousRendered = rendered.get(attribute)
    if (!originals.has(attribute) || (previousRendered !== undefined && current !== previousRendered)) originals.set(attribute, current)
    const original = originals.get(attribute) || current
    const translated = translateRuntimeUi(original, locale)
    rendered.set(attribute, translated)
    if (current !== translated) element.setAttribute(attribute, translated)
  }
}

function translateNode(root: Node, locale: ExtendedUiLocale) {
  if (isExcluded(root)) return
  if (root.nodeType === Node.TEXT_NODE) { translateTextNode(root as Text, locale); return }
  if (!(root instanceof Element) && root !== document.body) return
  if (root instanceof Element) translateElementAttributes(root, locale)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) { translateTextNode(node as Text, locale); node = walker.nextNode() }
  if (root instanceof Element) root.querySelectorAll("*").forEach(element => translateElementAttributes(element, locale))
}

export function LocaleSync({clientRendered=false}:{clientRendered?:boolean}={}) {
  useEffect(() => {
    let locale = initialUiLocale() as ExtendedUiLocale
    // The SSR locale can be stale after an auth redirect or streaming render.
    // Update only the document language immediately (html suppresses hydration
    // warnings); defer mutating React-owned text until hydration has settled.
    document.documentElement.lang = locale
    // Next.js can restore a stale server-rendered <html lang> during a
    // navigation. Keep the active device/manual session choice authoritative
    // without translating React-owned text ahead of hydration.
    const documentLanguageObserver = new MutationObserver(() => {
      if (document.documentElement.lang !== locale) {
        document.documentElement.lang = locale
      }
    })
    documentLanguageObserver.observe(document.documentElement, {
      attributes: true, attributeFilter: ["lang"],
    })
    let applying = false
    let localeSource=initialUiLocaleSource()
    const applyLocale = (nextLocale: ExtendedUiLocale, source: LocaleSource) => {
      locale = nextLocale
      localeSource = source
      document.documentElement.lang = locale
      persistUiLocale(locale, source)
      applying = true
      translateNode(document.body, locale)
      const path = window.location.pathname.replace(/\/+$/,'')
      const portal = path === "/login/administration"
        ? (locale === "fr" ? "Connexion administration" : locale === "en" ? "Administration login" : locale === "de" ? "Verwaltung anmelden" : "Inloggen bij Administratie")
        : path === "/login/admin"
          ? (locale === "fr" ? "Connexion administrateur" : locale === "en" ? "Administrator login" : locale === "de" ? "Administrator-Anmeldung" : "Beheerder inloggen")
          : path === "/login/responsible"
            ? (locale === "fr" ? "Connexion responsable" : locale === "en" ? "Responsible login" : locale === "de" ? "Verantwortlichen-Anmeldung" : "Verantwoordelijke inloggen")
            : path === "/login/promotion"
              ? (locale === "fr" ? "Connexion promotion" : locale === "en" ? "Promotion login" : locale === "de" ? "Promotion-Anmeldung" : "Inloggen bij Promotie")
              : path.startsWith("/login")
                ? (locale === "fr" ? "Connexion personnel" : locale === "en" ? "Staff login" : locale === "de" ? "Personal-Anmeldung" : "Personeel inloggen")
                : (locale === "fr" ? "UP TILL DAWN Personnel" : locale === "en" ? "UP TILL DAWN Staff" : locale === "de" ? "UP TILL DAWN Personal" : "UP TILL DAWN Personeel")
      document.title = path.startsWith("/login") ? `${portal} | UP TILL DAWN Crew` : portal
      const description = locale === "fr"
        ? "Gestion des équipes et du personnel pour les événements Up Till Dawn."
        : locale === "en"
          ? "Crew and staff management for Up Till Dawn events."
          : locale === "de"
            ? "Crew- und Personalverwaltung für Up Till Dawn Veranstaltungen."
            : "Crew- en personeelsbeheer voor Up Till Dawn-evenementen."
      document.querySelectorAll('meta[name="description"],meta[property="og:description"]').forEach(meta=>meta.setAttribute("content",description))
      window.dispatchEvent(new CustomEvent(LANGUAGE_APPLIED_EVENT,{detail:locale}))
      applying = false
    }
    const observer = new MutationObserver(mutations => {
      if (applying) return
      applying = true
      for (const mutation of mutations) {
        if (mutation.type === "characterData") translateNode(mutation.target, locale)
        else if (mutation.type === "attributes") translateElementAttributes(mutation.target as Element, locale)
        else mutation.addedNodes.forEach(node => translateNode(node, locale))
      }
      applying = false
    })

    // LocaleSync is mounted after the app children. Never mutate React-owned
    // server HTML until that subtree has committed hydration, the load event
    // has fired, a hydration grace period has elapsed, and two paint frames
    // have yielded. Mutating earlier can turn translated text into React #418
    // hydration mismatches on slower streamed/mobile renders. A createRoot
    // client-only screen has no server HTML to hydrate: observe its newly
    // opened menus immediately after commit, without the SSR grace period.
    let initialPass:number|undefined
    let observing=false
    const startRuntimeTranslation=()=>{
      if(observing||initialPass!==undefined)return
      initialPass=window.setTimeout(()=>{
        const first=requestAnimationFrame(()=>{
          requestAnimationFrame(()=>{
            initialPass=undefined
            // Do not overwrite a language selection made during the SSR grace period.
            applyLocale(locale,localeSource)
            observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...attributes] })
            observing=true
          })
        })
        void first
      },clientRendered?0:1200)
    }
    if(document.readyState==='complete')startRuntimeTranslation()
    else window.addEventListener('load',startRuntimeTranslation,{once:true})
    const onLanguageChange = (event: Event) => {
      const next=parseUiLocale((event as CustomEvent<string>).detail) || 'nl'
      applyLocale(next as ExtendedUiLocale,'manual')
    }
    const onDeviceLanguageChange = () => {
      applyLocale(deviceUiLocale() as ExtendedUiLocale,'device')
    }
    const onStorage = (event: StorageEvent) => {
      if(event.key!=='uptilldawn-language'||!event.newValue)return
      const next=parseUiLocale(event.newValue)
      if(!next)return
      applyLocale(next as ExtendedUiLocale,storedUiLocaleSource()==='manual'?'manual':'device')
    }
    window.addEventListener(LANGUAGE_CHANGE_EVENT, onLanguageChange)
    window.addEventListener("languagechange", onDeviceLanguageChange)
    window.addEventListener("storage", onStorage)
    return () => {
      if(initialPass!==undefined)window.clearTimeout(initialPass)
      window.removeEventListener('load',startRuntimeTranslation)
      documentLanguageObserver.disconnect()
      observer.disconnect()
      window.removeEventListener(LANGUAGE_CHANGE_EVENT, onLanguageChange)
      window.removeEventListener("languagechange", onDeviceLanguageChange)
      window.removeEventListener("storage", onStorage)
    }
  }, [clientRendered])
  return null
}
