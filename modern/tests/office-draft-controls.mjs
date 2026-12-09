// Fixed selectors for the actual new Office draft form, not its existing-draft editors.
const draft='#administration-event-draft'
const form=draft+' > form'
export const officeDraftControls={
 details:draft,
 summary:draft+' > [data-qa-control="office-draft-disclosure"]',
 form,
 name:form+' [data-qa-control="office-draft-name"]',
 venue:form+' [data-qa-control="event-place-venue"]',
 address:form+' [data-qa-control="event-place-address"]',
 latitude:form+' input[name="latitude"]',
 longitude:form+' input[name="longitude"]',
 starts:form+' label:has(input[name="start_at"]) input[type="datetime-local"]',
 ends:form+' label:has(input[name="end_at"]) input[type="datetime-local"]',
 save:form+' [data-qa-control="office-draft-save"]',
}
