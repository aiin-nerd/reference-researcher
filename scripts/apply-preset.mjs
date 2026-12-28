// config/preset.json 의 권장값을 config/account.json 에 넣는다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/apply-preset.mjs
// 기둥(account.pillars)을 정한 뒤에 실행한다. 바꾸기 전 설정은 backups/ 에 남긴다.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isMain} from './platform.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// 권장값 때문에 달라진 칸: [{field, from, to}] — 사용자가 따로 정했던 값이 바뀌었는지 보여 주려고
export function presetChanges(before,after){
 const out=[];
 const walk=(a,b,at)=>{for(const k of Object.keys(b)){const x=a?.[k],y=b[k],p=at+k;if(y&&typeof y==='object'&&!Array.isArray(y))walk(x,y,p+'.');else if(JSON.stringify(x)!==JSON.stringify(y))out.push({field:p,from:x===undefined?null:x,to:y})}};
 for(const k of ['discovery','selection','limits'])walk(before[k],after[k],k+'.');
 return out;
}
export function applyPreset(config,preset){
 const c=JSON.parse(JSON.stringify(config));
 const pillars=(c.account?.pillars??[]).filter(p=>String(p?.name??'').trim());
 if(!pillars.length)throw Error('콘텐츠 기둥을 먼저 정해야 함');
 const {feedPolicy,...discovery}=preset.discovery;
 Object.assign(c.discovery,discovery);Object.assign(c.discovery.feedPolicy,feedPolicy);
 Object.assign(c.selection,preset.selection);Object.assign(c.limits,preset.limits);
 c.selection.goalMin=Math.min(c.selection.maxPerRun,c.selection.perPillarMin*pillars.length);
 return c;
}
if(isMain(import.meta.url)){
 try{
  const file=path.join(root,'config/account.json');
  const raw=await fs.readFile(file,'utf8');
  const now=JSON.parse(raw.replace(/^\uFEFF/,''));
  const next=applyPreset(now,JSON.parse(await fs.readFile(path.join(root,'config/preset.json'),'utf8')));
  await fs.mkdir(path.join(root,'backups'),{recursive:true});
  await fs.writeFile(path.join(root,'backups',`account-before-preset-${Date.now()}.json`),raw,{flag:'wx'});
  await fs.writeFile(file,JSON.stringify(next,null,2)+'\n');
  console.log(JSON.stringify({applied:true,goalMin:next.selection.goalMin,maxMinutes:next.limits.maxMinutes,changed:presetChanges(now,next)},null,2));
 }catch(e){console.error(e.message);process.exitCode=1}
}
