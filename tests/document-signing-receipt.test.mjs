import test from 'node:test'
import assert from 'node:assert/strict'
import {readDocumentSigningReceipt} from '../lib/document-signing-receipt.ts'

test('only an error-free signed URL makes a document available',()=>{
 const signedUrl='https://storage.example.invalid/signed-fixture'
 assert.deepEqual(readDocumentSigningReceipt({data:{signedUrl},error:null}),{url:signedUrl,retry:false})
 assert.deepEqual(readDocumentSigningReceipt({data:{signedUrl},error:{status:503}}),{retry:true})
 for(const reply of [undefined,null,{}, {data:{signedUrl:' '},error:null}]){
  assert.deepEqual(readDocumentSigningReceipt(reply),{retry:true})
 }
})

test('only a confirmed Storage refusal keeps the usual restricted state',()=>{
 for(const error of [{status:403},{status:401},{status:404},...[401,403,404,'AccessDenied','NoSuchKey'].map(code=>({status:400,statusCode:String(code)}))]){
  assert.deepEqual(readDocumentSigningReceipt({data:null,error}),{retry:false})
 }
 for(const status of [undefined,400,408,429,500,502,503,504]){
  assert.deepEqual(readDocumentSigningReceipt({error:{status}}),{retry:true})
 }
})
