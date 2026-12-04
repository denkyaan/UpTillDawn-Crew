import assert from "node:assert/strict"
import {test} from "node:test"
import {CONTRACT_ARCHIVE_BUCKET,contractArchivePath,isContractArchivePath} from "../lib/administration/contract-archive.ts"
import {buildContractDocument} from "../lib/administration/contract-document.ts"
import {contractSha256,canonicalContractBytes} from "../lib/administration/contract-integrity.ts"
import {renderContractPrintHtml} from "../lib/administration/contract-print.ts"

// Archive
{
const documentId="123e4567-e89b-42d3-a456-426614174000"
const sha256="a".repeat(64)
test("contract archives are private, versioned, and content-addressed",()=>{
 assert.equal(CONTRACT_ARCHIVE_BUCKET,"administration-contracts")
 for(const kind of ["draft","signed","evidence"]){
  const path=contractArchivePath({documentType:"staff",documentId,version:3,kind,sha256})
  assert.ok(isContractArchivePath(path))
  assert.match(path,/^staff\/123e4567.*\/v3\//)
 }
})
test("contract archive paths reject traversal, invalid hashes and versions",()=>{
 assert.throws(()=>contractArchivePath({documentType:"artist",documentId:"../secret",version:1,kind:"signed",sha256}))
 assert.throws(()=>contractArchivePath({documentType:"artist",documentId,version:0,kind:"signed",sha256}))
 assert.throws(()=>contractArchivePath({documentType:"artist",documentId,version:1,kind:"signed",sha256:"not-a-hash"}))
 assert.equal(isContractArchivePath("staff/../../private/file.pdf"),false)
})
}

// Document
{
const example={
 documentId:"123e4567-e89b-42d3-a456-426614174000",
 documentType:"artist",
 version:1,
 eventName:"Up Till Dawn",
 eventDate:"2026-11-15T22:00:00Z",
 issuer:{name:"Up Till Dawn",email:"contracts@example.com"},
 recipient:{name:"Guest Artist",email:"artist@example.com"},
 terms:{payment:"Payment due on agreed date",cancellation:"Cancellation requires notice"},
 approvedAt:"2026-10-26T16:00:00Z"
}
test("contract payload preserves approved immutable details",()=>{
 const result=buildContractDocument(example)
 assert.equal(result.reference,"artist-"+example.documentId+"-v1")
 assert.equal(result.clauses.length,2)
 assert.equal(result.status,"draft_for_signature")
 assert.equal(result.parties.recipient.email,example.recipient.email)
})
test("staff contracts use the same document model",()=>{
 assert.equal(buildContractDocument({...example,documentType:"staff"}).title,"Staff engagement agreement")
})
test("empty contract terms cannot generate a document",()=>{
 assert.throws(()=>buildContractDocument({...example,terms:{}}))
})
}

// Integrity
{
const input={
 documentId:"123e4567-e89b-42d3-a456-426614174000",
 documentType:"artist",
 version:1,
 eventName:"Up Till Dawn",
 eventDate:"2026-11-15T22:00:00Z",
 issuer:{name:"Up Till Dawn",email:"contracts@example.com"},
 recipient:{name:"Artist",email:"artist@example.com"},
 terms:{payment:"€1000",cancellation:"Written notice"},
 approvedAt:"2026-10-26T16:00:00Z"
}
test("approved contract fingerprint is stable and content sensitive",async()=>{
 const doc=buildContractDocument(input)
 const first=await contractSha256(doc)
 assert.match(first,/^[a-f0-9]{64}$/)
 assert.equal(first,await contractSha256(doc))
 assert.ok(canonicalContractBytes(doc).length>0)
 assert.notEqual(first,await contractSha256(buildContractDocument({...input,terms:{...input.terms,payment:"€1200"}})))
})
}

// Print
{
const input={
 documentId:"123e4567-e89b-42d3-a456-426614174000",
 documentType:"staff",
 version:2,
 eventName:"Up Till Dawn",
 eventDate:"2026-11-15T22:00:00Z",
 issuer:{name:"Up Till Dawn",email:"team@example.com"},
 recipient:{name:"Alex <script>alert(1)</script>",email:"alex@example.com"},
 terms:{duties:"Staff duties & responsibilities"},
 approvedAt:"2026-10-26T16:00:00Z"
}
test("printable contract uses A4 and escapes untrusted input",()=>{
 const html=renderContractPrintHtml(buildContractDocument(input))
 assert.match(html,/@page\{size:A4/)
 assert.match(html,/Alex &lt;script&gt;/)
 assert.doesNotMatch(html,/<script>/)
 assert.match(html,/Staff duties &amp; responsibilities/)
 assert.match(html,/Not yet signed/)
})
}
