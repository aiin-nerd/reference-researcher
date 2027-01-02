import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url'; import {spawnSync} from 'node:child_process'; import {required} from '../scripts/check-package.mjs'; import {N_RULES} from '../scripts/validate-config.mjs';
const KIT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), read=f=>fs.readFileSync(path.join(KIT,f),'utf8');
test('배포 파일 점검이 통과한다',()=>{const r=spawnSync(process.execPath,[path.join(KIT,'scripts/check-package.mjs')],{encoding:'utf8'});assert.equal(r.status,0,r.stderr)});
test('문서가 부르는 도우미와 파일이 실제로 있다',()=>{
 const js=read('helpers/researcher.js');
 for(const f of required.filter(f=>/\.(md)$/.test(f)&&f!=='CHANGELOG.md')){const t=read(f);
  for(const m of t.matchAll(/RO\.([a-zA-Z]+)\b/g))if(!['M','S'].includes(m[1]))assert.ok(js.includes('RO.'+m[1]+' ='),f+': RO.'+m[1]);
  for(const m of t.matchAll(/(?:^|[`\s(])((?:docs|scripts|prompts|templates|helpers)\/[^\s`*)]+?\.(?:md|mjs|js))/g))if(!/탐색과_길들이기|주제적합성/.test(m[1]))assert.ok(required.includes(m[1]),f+': '+m[1])}
});
test('뺄 것의 번호가 지시문과 설치 안내에 모두 있다',()=>{for(const n of N_RULES)for(const f of ['prompts/RESEARCH_ROUTINE.md','설치.md'])assert.ok(read(f).includes('- '+n+' '),f+' '+n)});
