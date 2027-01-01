// 배포 파일이 다 있는지, 개인 값·키로 보이는 글자가 없는지 본다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/check-package.mjs                 설치된 폴더 점검
//   node scripts/check-package.mjs --distribution  배포 원본 점검 (목록에 없는 파일이 있으면 실패)
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateConfig} from './validate-config.mjs';
import {isMain} from './platform.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const required=[".gitignore","CHANGELOG.md","CHECK_WINDOWS.cmd","README.md","START_PROMPT.md","VERSION","package.json","설치.md","새소식.json",
 "config/account.example.json","config/preset.json",
 "docs/검증_결과.md","docs/실전도구.md","docs/검증체크리스트.md","docs/계정분석과_방향설정.md","docs/대시보드_연결.md","docs/대시보드_연결_통합판.md","docs/연동_사전점검.md","docs/오류와_복구.md","docs/주제적합성_검증.md","docs/출처와_지원범위.md","docs/탐색과_길들이기.md",
 "logs/README.md","prompts/RESEARCH_ROUTINE.md",
 "scripts/after-update.mjs","scripts/apply-preset.mjs","scripts/check-package.mjs","scripts/fill-cards.mjs","scripts/platform.mjs","scripts/seal-analysis.mjs","scripts/sync-dashboard.mjs","scripts/sync-pillars.mjs","scripts/validate-candidate.mjs","scripts/validate-config.mjs","scripts/validate-evidence.mjs","scripts/validate-run.mjs",
 "skills/reference-researcher/SKILL.md",
 "templates/account-observations.example.json","templates/aside-routine.md","templates/candidate.example.json","templates/final-report.md","templates/run-log.md","templates/run-workspace.example.json","templates/search-plan.example.json",
 "tests/after-update.test.mjs","tests/candidate.test.mjs","tests/config.test.mjs","tests/dashboard-sync.test.mjs","tests/evidence.test.mjs","tests/helpers.mjs","tests/package.test.mjs","tests/run.test.mjs","tests/pillar-rules.test.mjs",
 "tools/release.mjs"];
if(isMain(import.meta.url)){
const errors=[];
// 글자를 이어 붙여 만든다 — 이 파일 자신이 검사에 걸리지 않게
const forbidden=[
 ['개인 키',new RegExp('-----BEGIN '+'[A-Z ]*PRIVATE KEY-----')],
 ['키로 보이는 값',new RegExp('(?:sk-|ghp_|gho_|AIza)'+'[A-Za-z0-9_-]{28,}')],
 ['토큰으로 보이는 값',new RegExp('eyJ'+'[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]+')],
 ['개인 폴더 경로',new RegExp('[A-Z]:[\\\\/]Users[\\\\/][^\\s"<>]+','i')],
 ['맥 개인 폴더 경로',new RegExp('/Users/'+'[A-Za-z0-9._-]+/')],
 ['메일 주소',new RegExp('[\\w.+-]+@'+'[\\w.-]+\\.[A-Za-z]{2,}')],
 ['대시보드 실제 주소',new RegExp('[a-z0-9-]+\\.vercel'+'\\.app','i')]
];
for(const rel of required){
 try{
  const text=await fs.readFile(path.join(root,rel),'utf8');
  if(!text.trim())errors.push(rel+' 비어 있음');
  for(const [name,re] of forbidden)if(re.test(text))errors.push(rel+' — '+name+' 의심');
 }catch{errors.push(rel+' 누락')}
}
try{
 const c=JSON.parse(await fs.readFile(path.join(root,'config/account.example.json'),'utf8'));
 errors.push(...validateConfig(c,{allowIncomplete:true}));
 if(c.platform||c.dashboard.url||c.dashboard.preset||c.account.targetHandle||c.research.accountId||c.research.dedicatedAccount||c.research.viewOnly.declined||c.research.trainingActions.length||c.operation.routineId||c.operation.packageRoot||c.operation.deviceLabel||c.schedule.time||c.account.profileConfirmed||c.schedule.enabledAfterTest||c.discovery.searchPlan.length||c.discovery.pillarGuides?.length!==0||c.discovery.searchRegions.length||c.selection.confirmedAt||c.account.accountAnalysis.observedPostUrls.length)errors.push('배포 견본에 개인 값/완료 표시 금지');
 for(const name of ['account-observations','candidate','run-workspace','search-plan'])JSON.parse(await fs.readFile(path.join(root,'templates',name+'.example.json'),'utf8'));
 const version=(await fs.readFile(path.join(root,'VERSION'),'utf8')).trim();
 if(!/^\d+\.\d+\.\d+$/.test(version))errors.push('VERSION 이 1.2.3 꼴이 아님');
 if(!(await fs.readFile(path.join(root,'CHANGELOG.md'),'utf8')).includes(version))errors.push('CHANGELOG.md 에 '+version+' 줄이 없음');
 if(JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).version!==version)errors.push('package.json 의 version 이 VERSION 과 다름');
}catch(e){errors.push('배포 데이터 검사: '+e.message)}
if(process.argv.includes('--distribution')){
 const skip=new Set(['.git','node_modules']);
 async function walk(dir){let out=[];for(const ent of await fs.readdir(dir,{withFileTypes:true})){if(skip.has(ent.name)||ent.name==='.DS_Store')continue;const p=path.join(dir,ent.name);if(ent.isSymbolicLink())errors.push('배포 폴더에 바로가기(심볼릭 링크) 금지: '+ent.name);else if(ent.isDirectory())out.push(...await walk(p));else out.push(path.relative(root,p).replaceAll('\\','/').normalize('NFC'))}return out}
 for(const rel of await walk(root))if(!required.includes(rel))errors.push('목록에 없는 배포 파일: '+rel);
}
if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
else console.log(JSON.stringify({valid:true,filesChecked:required.length,note:'파일 점검만 통과. 실제 의미 판단·대시보드 연결·등록·예약의 증명이 아님'},null,2));
}
