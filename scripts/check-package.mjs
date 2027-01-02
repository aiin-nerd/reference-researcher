#!/usr/bin/env node
// 받은 파일이 다 있는지, 개인 값이나 키로 보이는 글자가 없는지 본다.
//   node scripts/check-package.mjs [--distribution]   --distribution 은 목록에 없는 파일도 잡는다(내보낼 때)
import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
import {isMain,readJson} from './validate-config.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const required=['.gitignore','CHANGELOG.md','README.md','START_PROMPT.md','VERSION','package.json','설치.md','새소식.json','config/account.example.json','docs/조작메모.md','docs/오류와_복구.md','helpers/researcher.js','logs/README.md','prompts/RESEARCH_ROUTINE.md','scripts/after-update.mjs','scripts/check-package.mjs','scripts/migrate-config.mjs','scripts/validate-config.mjs','skills/reference-researcher/SKILL.md','templates/aside-routine.md','tests/config.test.mjs','tests/fixtures.mjs','tests/helper.test.mjs','tests/package.test.mjs','tests/update.test.mjs','tools/release.mjs'];
// 글자를 이어 붙여 만든다. 이 파일 자신이 걸리지 않게
const forbidden=[['개인 키','-----BEGIN '+'[A-Z ]*PRIVATE KEY-----'],['키로 보이는 값','(?:sk-|ghp_|gho_|AIza)'+'[A-Za-z0-9_-]{28,}'],['토큰으로 보이는 값','eyJ'+'[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.'],['개인 폴더 경로','[A-Za-z]:[\\\\/]Users[\\\\/][^\\s"<>]+'],['맥 개인 폴더 경로','/Users/'+'[A-Za-z0-9._-]+/'],['메일 주소','[\\w.+-]+@'+'[\\w-]+\\.[A-Za-z]{2,}'],['대시보드 실제 주소','[a-z0-9-]+\\.vercel'+'\\.app']].map(([n,r])=>[n,new RegExp(r)]);
if(isMain(import.meta.url)){
 const errors=[], read=f=>fs.readFileSync(path.join(root,f),'utf8');
 for(const f of required)try{const t=read(f);if(!t.trim())errors.push(f+' 비어 있음');for(const [n,re] of forbidden)if(re.test(t))errors.push(f+' — '+n+' 의심')}catch{errors.push(f+' 누락')}
 try{
  const v=read('VERSION').trim(), c=readJson(path.join(root,'config/account.example.json'));
  if(!/^\d+\.\d+\.\d+$/.test(v)||!read('CHANGELOG.md').includes('## '+v)||readJson(path.join(root,'package.json')).version!==v)errors.push('VERSION·CHANGELOG.md·package.json 의 판이 다름');
  if(c.account.handle||c.account.about||c.research.account||c.dashboard.url||c.pillars.length||c.exclude!==null||c.operation.packageRoot||c.operation.routineId)errors.push('설정 견본에 개인 값이 있음');
 }catch(e){errors.push(e.message)}
 if(process.argv.includes('--distribution')){const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>['.git','node_modules','.DS_Store'].includes(x.name)?[]:x.isDirectory()?walk(path.join(d,x.name)):[path.relative(root,path.join(d,x.name)).replaceAll('\\','/').normalize('NFC')]);for(const f of walk(root))if(!required.includes(f))errors.push('목록에 없는 파일: '+f)}
 if(errors.length){console.error(errors.join('\n'));process.exitCode=1}else console.log(JSON.stringify({valid:true,files:required.length}));
}
