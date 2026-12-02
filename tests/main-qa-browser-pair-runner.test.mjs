import test from 'node:test'
import assert from 'node:assert/strict'
import {chmodSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

test('all browser stages overlap and preserve distinct outcome statuses',()=>{
 const dir=mkdtempSync(join(tmpdir(),'qa-browser-pair-'))
 try{
  const npm=join(dir,'npm')
  writeFileSync(npm,`#!/usr/bin/env bash
set -euo pipefail
case "$4" in
 login:visual-parity) own=login; result=$LOGIN_EXIT ;;
 browser:qa) own=role; result=$ROLE_EXIT ;;
 browser:deep-qa) own=deep; result=$DEEP_EXIT ;;
 *) exit 99 ;;
esac
touch "$TEST_DIR/$own"
for i in {1..100}; do
 if [[ -e "$TEST_DIR/login" && -e "$TEST_DIR/role" && -e "$TEST_DIR/deep" ]]; then exit "$result"; fi
 sleep 0.02
done
exit 98
`)
  chmodSync(npm,0o700)
  for(const [login,role,deep] of [[0,0,0],[1,0,0],[0,2,0],[0,0,3],[3,4,5]]){
   for(const name of ['login','role','deep','output'])rmSync(join(dir,name),{force:true})
   const result=spawnSync('bash',['scripts/run-main-qa-browser-pair.sh'],{
    env:{...process.env,PATH:dir+':'+process.env.PATH,GITHUB_OUTPUT:join(dir,'output'),TEST_DIR:dir,LOGIN_EXIT:String(login),ROLE_EXIT:String(role),DEEP_EXIT:String(deep)},
    encoding:'utf8',timeout:6000
   })
   assert.equal(result.status,login,result.stderr||result.stdout)
   assert.equal(readFileSync(join(dir,'output'),'utf8'),'roles_exit='+role+'\ndeep_exit='+deep+'\n')
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
})
