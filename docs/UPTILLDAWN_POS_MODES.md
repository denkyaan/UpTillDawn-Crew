# Two possible POS modes per event

This is a proposal, not an enabled payment method. No EventPay software or
design is copied, no live balances are created, and no direct card data is kept.

| Choice | Source of sales and balances | Devices |
| --- | --- | --- |
| EventPay | EventPay for wallet balance and all EventPay sale/top-up/refund records. UpTillDawn mirrors confirmed activity. | Existing EventPay terminals; live events, recovery and permitted operations depend on EventPay access. |
| UpTillDawn POS | UpTillDawn owns the order, inventory and shift ledger. Cash is cashier-confirmed; only verified per-order PayPal captures are recorded as paid. No stored-value balance in the first version. | Existing phones/tablets as browser POS; external payment hardware is optional only if its provider supports the integration. No promise of EventPay-terminal compatibility. |

Select one mode before sales open; do not hot-switch with open orders,
unsettled payments or outstanding balances. Preserve previous events and
financial references. Staff use their existing assigned workplace; there is
one order flow and no duplicated navigation or inventory decrement.
Weeztix stays authoritative for access tickets regardless of POS mode.

## Confirmed workflow for the own mode
- Tokens sells **paper vouchers** for cash or PayPal QR. Confirm the cash
  or PayPal receipt once before logging the number of slips released.
  Visitors hand slips over at the bar; the slips do not have to be scanned.
- The bar has exactly three groups: **Softs**, **Strongs**, and **Food**.
  Products are linked to the existing inventory item and priced in whole
  vouchers. The bar records the number physically collected, and confirms
  the order once. Issuance and order consumption are separate movements.
- Merch accepts **cash or PayPal QR only**, not bar vouchers. Weeztix
  remains authoritative at the entrance.
- The dashboards distinguish paper remaining at Tokens, issued/outstanding,
  collected at the bar, and lost/void adjustments with a reason. Beverage
  stock is tracked per item/workplace. One confirmed bar order books voucher
  collection and stock reduction together. A lost connection must not show
  a false successful booking or trigger an automatic duplicate attempt.
- One active mode per event. No use of EventPay balances or terminal IDs in
  the own mode. No live activity is enabled by this document.

## Suggested minimum playable rollout

1. Reuse workplace authorization, product/variant catalog and existing stock
   rather than duplicating them. Add confirmed cash sales and order-scoped
   PayPal QR in an isolated test environment; verify event, till, amount and EUR currency (reject wrong currency). Identify the order
   independently of the visitor's QR. Verify confirmed capture or trusted
   provider callback, never a screenshot, redirect, or unverified link.
2. Keep one stable order ID; replay must not charge or decrement stock twice.
   If a payment cannot be confirmed, mark it pending and reconcile it; do not
   silently switch provider or tender. Record cash movement and refund audit
   with separate permissions. Test duplicate, offline, cancellation,
   partial refund, and receipt/stock agreement. Do not rely on the possibility
   of reusing EventPay readers or their existing QR/RFID wallet cards.
3. Only consider an event-limited, nontransferable prepaid QR balance later.
   First confirm the organizer's Belgian consumer disclosures, treatment of
   unused balances and refunds, and applicable payment-services/limited-network
   rules with the organizer's qualified adviser. Test refund and recovery
   with synthetic money before any activation.

Sources: [Belgian FOD Economy on festival payments](https://news.economie.fgov.be/238479-betalen-op-festivals-ja-maar-niet-tegen-elke-prijs/),
[NBB circular on the limited-network exclusion](https://www.nbb.be/en/financial-supervision/news/circulaire-nbb202218-orientations-de-labe-sur-lexclusion-relative-aux-reseaux-limites-au-titre-de-la),
[PayPal sandbox accounts](https://developer.paypal.com/sandbox-testing/accounts),
[PayPal Orders API](https://developer.paypal.com/api/orders/v2).
