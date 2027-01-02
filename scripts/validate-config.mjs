#!/usr/bin/env node
// 설정 검사. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/validate-config.mjs [--ready]     --ready 는 매일 회차가 시작할 때 쓴다(옛 예약 지시문도 이 명령을 부른다)
import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const N_RULES=['N1','N2','N3','N4','N5','N6','N7'];
export const HANDLE=/^[a-z0-9._]{1,30}$/i, CODE=/^[\w-]{5,40}$/;
const text=x=>typeof x==='string'&&x.trim().length>0, list=x=>Array.isArray(x)&&x.every(text);
export const isMain=(url)=>{if(!process.argv[1])return false;const self=fileURLToPath(url),arg=path.resolve(process.argv[1]);if(arg===self)return true;try{return fs.realpathSync(arg)===fs.realpathSync(self)}catch{return false}};
export const readJson=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));

export function validateConfig(c){
 const e=[],w=[];
 if(c?.schemaVersion!==7)return {errors:[c?.schemaVersion===6?'설정이 6판이다. node scripts/after-update.mjs 를 한 번 돌리면 답을 그대로 옮긴다':'schemaVersion 이 7이 아니다'],warnings:w};
 if(c.platform!=='instagram')e.push('이 판은 인스타그램 전용이다. 틱톡은 v6 줄기를 쓴다');
 if(!HANDLE.test(c.account?.handle??''))e.push('account.handle: 내 계정 아이디를 @ 없이');
 if(!text(c.account?.about))e.push('account.about: 누구에게 무엇을 보여 주는 계정인지 한 줄');
 if(!HANDLE.test(c.research?.account??''))e.push('research.account: 영상을 둘러볼 계정 아이디를 @ 없이');
 if(!/^https:\/\/[^\s/]+/.test(c.dashboard?.url??''))e.push('dashboard.url: https 주소');
 if(!Number.isInteger(c.goalPerPillar)||c.goalPerPillar<1)e.push('goalPerPillar: 기둥마다 하루 몇 개');
 for(const k of ['languages','seedHandles','excludeHandles','excludeMore'])if(!list(c[k]??[]))e.push(k+': 글자 목록');
 if(c.exclude===null)w.push('뺄 것(N1~N7)을 아직 고르지 않았다. 설치.md 4절대로 사용자에게 고르게 한다. 그때까지는 빼지 않는다');
 else if(!Array.isArray(c.exclude)||c.exclude.some(x=>!N_RULES.includes(x)))e.push('exclude: N1~N7 가운데 고른 것');
 const ps=Array.isArray(c.pillars)?c.pillars:[];
 if(!ps.length)e.push('pillars: 콘텐츠 기둥이 없다');
 if(new Set(ps.map(p=>p?.name)).size!==ps.length)e.push('pillars: 이름이 겹친다');
 const seen=new Map();
 for(const p of ps){
  const n='기둥 "'+(p?.name??'')+'"';
  if(!text(p?.name)){e.push('pillars: 이름이 빈 기둥');continue}
  if(!text(p.why))e.push(n+' why: 사람들이 보는 이유');
  if(!list(p.find)||!p.find.length)e.push(n+' find: 찾을 것');
  if(!list(p.avoid??[]))e.push(n+' avoid: 글자 목록');
  if(!list(p.queries)||!p.queries.length)e.push(n+' queries: 검색어가 없다');
  else if(p.queries.length<6)w.push(n+' 검색어가 '+p.queries.length+'개뿐이다. 있는 것은 두고, 찾을 것(find)에서 뽑아 6~9개로 늘린다. 한두 낱말로 짧게, 한국어와 다른 나라 말을 섞는다');
  const ex=p.examples??[];
  if(!Array.isArray(ex)||ex.some(x=>!CODE.test(x?.code??'')||!text(x?.what)))e.push(n+' examples: { code, handle, what }');
  else if(!ex.length&&!p.declined)w.push(n+' 예시 영상이 없다. 설치.md 3절대로 3~5개를 부탁한다. 그때까지는 설명만 보고 찾는다');
  for(const x of Array.isArray(ex)?ex:[]){if(seen.has(x?.code))e.push(n+' 예시 '+x.code+' 가 "'+seen.get(x.code)+'" 에도 있다');seen.set(x?.code,p.name)}
 }
 return {errors:e,warnings:w};
}
if(isMain(import.meta.url)){
 try{const r=validateConfig(readJson(path.join(root,'config/account.json')));if(r.errors.length){console.error(r.errors.join('\n'));process.exitCode=1}else console.log(JSON.stringify({valid:true,warnings:r.warnings}))}
 catch(x){console.error(x.code==='ENOENT'?'config/account.json 이 없다. 설치.md 를 따른다':x.message);process.exitCode=1}
}
