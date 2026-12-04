import {expectedTenderTotal} from './paper-register.ts'

export const merchMenus=['t-shirts','hoodies','accessories'] as const
export type MerchMenu=typeof merchMenus[number]
export type MerchTender='cash'|'paypal_qr'
export const merchLabels={
 nl:['T-shirts','Hoodies','Accessoires','Betaalmethode','Merch'],
 en:['T-shirts','Hoodies','Accessories','Payment method','Merch'],
 fr:['T-shirts','Sweats à capuche','Accessoires','Mode de paiement','Merch'],
 de:['T-Shirts','Hoodies','Accessoires','Zahlungsart','Merch'],
} as const
export const merchTenderLabels={cash:'Cash',paypal_qr:'PayPal-QR'}
export function registerDisplayedTotal(gross:number,mode:'bar'|'merch',tender:MerchTender|null){
 return mode==='merch'&&tender?expectedTenderTotal(gross,tender):gross
}
