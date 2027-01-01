// 설정을 대시보드가 실제로 받는 것에 맞춘다(콘텐츠 기둥·레퍼런싱 포인트·다섯 칸 채점). 사이트에는 아무것도 쓰지 않는다.
//   node scripts/sync-dashboard.mjs --file <json>           맞추고 설정에 적는다
//   node scripts/sync-dashboard.mjs --file <json> --check   달라질 것만 보여 준다
// <json> 모양: {"kit": <GET /api/state 의 kit>, "card": <GET /api/discoveries?sc=<이미 있는 카드> 의 답>}   카드가 하나도 없으면 "card": null
// 대시보드를 새 판으로 올려도 리서처 설정이 옛 값이면 기둥과 채점이 조용히 빠진다. 그래서 설치·업데이트 뒤와 회차마다 돌린다.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateConfig,cardLabels,isStandardKit} from './validate-config.mjs';
import {isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// 대시보드가 그 칸을 받기 시작한 판
export const SINCE=Object.freeze({pillar:'0.25.0',point:'0.25.0',grades:'0.30.0'});
const NAMES={pillar:'콘텐츠 기둥',point:'레퍼런싱 포인트',grades:'다섯 칸 채점(레퍼런싱 요소)'};
const SEMVER=/^\d+\.\d+\.\d+$/;
const atLeast=(v,min)=>{const a=v.split('.').map(Number),b=min.split('.').map(Number);for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];return true};

export function syncDashboard(config,probe,{now=new Date().toISOString()}={}){
 if(!isStandardKit(config))throw Error('통합판 대시보드가 아니라 맞추지 않음 — docs/대시보드_연결.md 대로 직접 확인한다');
 const kit=probe?.kit??{}, card=probe?.card??null, version=SEMVER.test(kit.version??'')?kit.version:'';
 if(card!==null&&(typeof card!=='object'||Array.isArray(card)||!('hidden' in card)||!('status' in card)))throw Error('card 에는 GET /api/discoveries?sc=<영상ID> 의 답을 그대로 넣는다(목록의 카드에는 채점 칸이 없다)');
 if(card===null&&!version)throw Error('카드도 대시보드 판(kit.version)도 없어 무엇을 받는지 알 수 없음');
 const takes=k=>card?k in card:atLeast(version,SINCE[k]);
 const before=Array.isArray(config.dashboard?.cardLabels)?config.dashboard.cardLabels:null;
 const pillarsOn=kit.modules?.pillars===undefined?cardLabels(config).includes('pillar'):kit.modules.pillars===true;
 const after=Object.keys(SINCE).filter(k=>takes(k)&&(k!=='pillar'||pillarsOn));
 const c=JSON.parse(JSON.stringify(config)), reg=c.dashboard.registration;
 const own=new Set([...Object.keys(SINCE),'factors','run']);
 reg.requiredFields=[...(Array.isArray(reg.requiredFields)?reg.requiredFields:[]).filter(x=>!own.has(x?.field)),...after.map(k=>({field:k,source:'candidate.'+k})),{field:'run',source:'runId'}];
 // 등록 방법 문장도 지금 모양으로 — 옛 문장에는 채점과 회차 이름이 빠져 있다
 reg.target='POST /api/ref-add {action:"add", url, origin:"keyword", note, region, '+[...after,'run'].join(', ')+'}';
 c.dashboard.cardLabels=after;
 c.dashboard.labelsCheckedAt=now;
 const off=[];
 for(const k of Object.keys(SINCE))if(!after.includes(k))off.push(NAMES[k]+(takes(k)?' — 대시보드에서 꺼져 있음. 쓰려면 운영자에게 켜 달라고 한다':' — 대시보드를 '+SINCE[k]+' 이상으로 올려야 저장됨'));
 return {config:c,before,after,changed:JSON.stringify(before)!==JSON.stringify(after)||JSON.stringify(config.dashboard.registration?.requiredFields)!==JSON.stringify(reg.requiredFields),dashboardVersion:version,notSaved:off};
}

if(isMain(import.meta.url)){
 try{
  const args=process.argv.slice(2), i=args.indexOf('--file');
  if(i<0||!args[i+1])throw Error('--file 경로 필요');
  const file=path.join(root,'config/account.json');
  const raw=await fs.readFile(file,'utf8');
  const probe=JSON.parse((await fs.readFile(path.resolve(root,args[i+1]),'utf8')).replace(/^\uFEFF/,''));
  const r=syncDashboard(JSON.parse(raw.replace(/^\uFEFF/,'')),probe);
  const errors=validateConfig(r.config,{allowWaitingGuides:true});
  if(!args.includes('--check')){
   if(r.changed){await fs.mkdir(path.join(root,'backups'),{recursive:true});await fs.writeFile(path.join(root,'backups',`account-before-dashboard-${Date.now()}.json`),raw,{flag:'wx'})}
   await fs.writeFile(file,JSON.stringify(r.config,null,2)+'\n');
  }
  console.log(JSON.stringify({checked:true,written:!args.includes('--check'),changed:r.changed,before:r.before,after:r.after,dashboardVersion:r.dashboardVersion,notSaved:r.notSaved,configErrors:errors},null,2));
 }catch(e){console.error(e.message);process.exitCode=1}
}
