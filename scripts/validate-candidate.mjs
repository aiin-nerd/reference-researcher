// 후보 파일(candidates/<영상ID>.json)이 승인 계획·원본 관찰·별도 검토와 맞물리는지 본다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/validate-candidate.mjs --file candidates/<영상ID>.json --digest   검토 전에 후보 내용의 해시를 출력
//   node scripts/validate-candidate.mjs --file candidates/<영상ID>.json            등록 전 검사
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateConfig,cardLabels,ELEMENTS,GRADES,guidesOf,guideOf} from './validate-config.mjs';
import {digest,text,iso,contains,normalize,validateEvidence} from './validate-evidence.mjs';
import {HANDLE,parsePostUrl,isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// 검토(review)를 뺀 후보 내용 전체의 해시. 검토 뒤에 후보가 바뀌면 값이 달라진다.
export function candidateDigest(c){const {review,...subject}=c;return digest(subject)}

// 조회수 기준: 조회수 ≥ minViews 또는 그 크리에이터 최근 약 12개 중앙값 × minVsMedian 이상 (둘 중 하나면 통과)
export function viewsVerdict(c,q){
 const counted=Number.isInteger(c?.views)&&c.views>=0;
 const byViews=counted&&c.views>=q.minViews;
 const ratio=counted&&Number.isFinite(c?.medianViews)&&c.medianViews>0?c.views/c.medianViews:null;
 const byMedian=ratio!==null&&ratio>=q.minVsMedian;
 const pass=q.viewsRule==='either'?(byViews||byMedian):(byViews&&byMedian);
 return {byViews,byMedian,ratio,pass,viralScore:(byViews?1:0)+(byMedian?1:0)};
}
const BREAKDOWN={channelFit:3,reproducible:2,viral:2,format:2,pillarGap:1};
// 의미 적합 설명이 "적합함" 한마디나 계획 문구 복사가 아닌지
function nonTrivial(s,plan,pillar){
 if(!text(s))return false;
 const n=normalize(s);
 if([...n].length<30)return false;
 return ![plan.topic,plan.query,plan.direction,plan.audienceProblem,plan.positiveExample,pillar].some(x=>text(x)&&normalize(x)===n);
}

// 카드에 함께 저장하는 레퍼런싱 포인트와 다섯 칸 채점의 꼴. 새 후보와 이미 담긴 카드 채우기(fill-cards.mjs)가 같이 쓴다
export function labelErrors({point,grades},{needPoint=false,needGrades=false}={}){
 const errors=[], need=(ok,msg)=>{if(!ok)errors.push(msg)};
 const lines=text(point)?point.split('\n').map(x=>x.trim()).filter(Boolean):[];
 if(needPoint||point!==undefined)need(lines.length>=2&&lines.length<=7&&point.length<=1000,'레퍼런싱 포인트(point)는 줄바꿈으로 나눈 2~7줄, 1000자 이하');
 if(needGrades||grades!==undefined&&grades!==null){
  const keys=Object.keys(ELEMENTS), ok=!!grades&&typeof grades==='object'&&Object.keys(grades).length===keys.length&&keys.every(k=>GRADES.includes(grades[k]));
  need(ok,'다섯 칸 채점(grades)은 '+keys.join('·')+' 를 모두 상·중·하로 적기');
  if(ok&&lines.length)need(keys.filter(k=>grades[k]==='상').every(k=>lines.some(t=>t.startsWith(ELEMENTS[k]+':'))),'레퍼런싱 포인트에 상인 칸마다 "칸 이름: "으로 시작하는 줄이 하나씩 있어야 함');
  if(ok&&lines.length)need(lines.some(t=>t.startsWith('내 계정에서는:')),'레퍼런싱 포인트에 "내 계정에서는: " 줄이 있어야 함');
  if(ok&&lines.length)need(keys.some(k=>grades[k]==='상')||lines.some(t=>t.startsWith('가져올 점:')),'상이 하나도 없으면 레퍼런싱 포인트를 "가져올 점: " 줄로 시작하기');
  const line=k=>lines.find(t=>t.startsWith(ELEMENTS[k]+':'))??'';
  if(ok&&grades.line==='상'&&line('line'))need(/^멘트 후킹:\s*“[^”]+”\s*→\s*“[^”]*\[[^\]]+\][^”]*”\s*\S/.test(line('line')),'멘트 후킹 줄은 "멘트 후킹: “한글 문장” → “빈칸 템플릿” 까닭" 꼴로 적기(템플릿에는 [ ] 빈칸이 있어야 하고, 따옴표는 둥근 “ ” 를 쓴다)');
  if(ok&&grades.visual==='상'&&line('visual'))need(/^시각 후킹:\s*[^.]{2,24}\.\s+[^.]+\.\s+\S/.test(line('visual')),'시각 후킹 줄은 "시각 후킹: 장치 이름. 왜 멈추나. 이렇게 써요" 세 문장으로 적기(장치 이름은 2~24자, 문장 안에는 마침표도 소수점도 넣지 않는다. 대시보드가 마침표로 줄을 나눈다. 2.5초는 2초 반처럼 쓴다)');
  if(ok&&grades.format==='상'&&line('format'))need(/^형식:\s*[^.→]{2,20}\.\s+[^.→]+(→[^.→]+){2,4}\.\s+\S/.test(line('format')),'형식 줄은 "형식: 포맷 이름. 순서 → 순서 → 순서. 까닭" 꼴로 적기(포맷 이름은 2~20자, 순서는 3~5칸, 이름과 순서에는 마침표도 소수점도 넣지 않는다)');
 }
 return errors;
}
export function validateCandidate(c,config) {
 const errors=validateConfig(config);
 if(errors.length)return errors;
 const need=(ok,msg)=>{if(!ok)errors.push(msg)};
 const platform=config.platform, q=config.selection, feedPolicy=config.discovery.feedPolicy;
 const f=c?.fit;
 if(!f||typeof f!=='object')return ['후보 적합성 근거 누락'];
 need(c.platform===platform,'후보의 플랫폼이 설정과 다름');
 need(['feed','search'].includes(c.source),'발견 경로(source)는 feed 또는 search');
 if(c.source==='feed')need(config.discovery.feedEnabled===true,'피드 탐색이 꺼져 있는데 피드 후보임');
 if(c.region!==undefined)need(config.discovery.searchRegions.includes(c.region),'후보의 지역(region)이 확정한 탐색 지역에 없음');
 if(f.decision!=='accept'||f.exclusionsClear!==true)errors.push('보류/탈락/제외 기준 미확인 후보 등록 금지');
 if(f.strategyRevision!==config.account.strategy.revision)errors.push('확정 방향 버전 불일치');
 for(const k of ['topic','audience','direction','adaptation'])if(!text(f[k]))errors.push(k+' 구체적 적합 근거 필요');
 if(!config.account.pillars.some(p=>p.name===f.pillar)||c.pillar!==f.pillar)errors.push('확정 콘텐츠 기둥 불일치');

 // 기둥별 예시와 견주기
 const guide=guideOf(config,f.pillar);
 if(guide?.status==='confirmed'){
  const near=guide.examples.find(x=>x.url===f.closestExample?.url), why=f.closestExample?.sameReason;
  need(near,'가장 닮은 예시(fit.closestExample.url)는 같은 기둥의 예시 가운데 하나여야 함');
  need(text(why)&&[...normalize(why)].length>=15&&![near?.why,near?.topic,guide.common].some(x=>text(x)&&normalize(x)===normalize(why)),'그 예시와 사람들이 보는 이유가 왜 같은지(fit.closestExample.sameReason, 15자 이상·예시 문구 복사 금지) 필요');
 }
 need(!guidesOf(config).some(g=>(g.examples??[]).some(x=>parsePostUrl(platform,x?.url??'')?.id===c.videoId)),'사용자가 준 예시 영상은 새 후보가 아님');

 // 원본 주소와 영상 ID
 const parsed=parsePostUrl(platform,c.url||'');
 need(text(c.videoId)&&parsed&&parsed.kind==='video'&&parsed.id===c.videoId&&(platform!=='instagram'||/\/reel\//.test(c.url)),'후보 원본 주소/영상 ID 불일치 (인스타그램은 /reel/<ID>/, 틱톡은 /@아이디/video/<숫자>)');
 need(text(c.account)&&HANDLE.test(c.account)&&(!parsed?.handle||parsed.handle.toLowerCase()===c.account.toLowerCase()),'후보 계정 누락 또는 주소의 계정과 다름');
 const lower=x=>String(x).replace(/^@/,'').toLowerCase();
 need(text(c.account)&&lower(c.account)!==lower(config.account.targetHandle)&&lower(c.account)!==lower(config.research.accountId)&&!config.discovery.sourceHandlesToExclude.some(x=>lower(x)===lower(c.account)),'내 계정/탐색 계정/제외 소스 계정의 영상은 등록 금지');

 // 숫자 기준
 const count=x=>Number.isInteger(x)&&x>=0;
 need(count(c.likes)&&count(c.comments)&&(c.likes>=q.firstCutMinLikes||c.comments>=q.firstCutMinComments),'관찰 좋아요/댓글 형식 또는 1차 기준 미달');
 if(c.source==='feed')need(count(c.likes)&&c.likes>=feedPolicy.openMinLikes,'피드 후보는 좋아요가 피드 열람 기준(openMinLikes) 이상이어야 함');
 const v=viewsVerdict(c,q);
 let viral=v.viralScore;
 if(c.views===null){need(count(c.likes)&&c.likes>=q.missingViewsMinLikes&&text(c.viewsUnverifiedReason),'조회수 미확인 예외의 근거/좋아요 기준 필요');viral=0}
 else{
  need(count(c.views),'조회수는 직접 확인한 0 이상 정수');
  need(c.medianViews===null?text(c.medianUnverifiedReason):Number.isFinite(c.medianViews)&&c.medianViews>0,'최근 약 12개 조회수 중앙값(없으면 못 잰 이유) 필요');
  need(v.pass,'조회수 기준 미달: 조회수 '+q.minViews+' 이상 또는 중앙값의 '+q.minVsMedian+'배 이상 중 하나는 충족해야 함');
 }

 // 점수
 const sb=c.scoreBreakdown;
 const okBreakdown=sb&&typeof sb==='object'&&Object.entries(BREAKDOWN).every(([k,max])=>Number.isInteger(sb[k])&&sb[k]>=0&&sb[k]<=max);
 need(okBreakdown,'점수 내역(channelFit 0~3, reproducible 0~2, viral 0~2, format 0~2, pillarGap 0~1) 필요');
 if(okBreakdown){
  need(Object.keys(BREAKDOWN).reduce((n,k)=>n+sb[k],0)===c.score,'점수 합계가 내역과 다름');
  if(q.minChannelFit!==undefined)need(sb.channelFit>=q.minChannelFit,'계정 적합도 미달: channelFit '+sb.channelFit+'점, 최저 '+q.minChannelFit+'점. 다른 점수가 높아도 등록하지 않는다');
  need(sb.viral===viral,'바이럴 점수는 조회수 기준에서 계산한 값이어야 함 (한 가지 충족 1점, 두 가지 모두 충족 2점, 조회수 미확인 0점)');
 }
 if(!Number.isFinite(c.score)||c.score<q.minScore||c.score>10)errors.push('선별 점수 미달/형식 오류');
 for(const k of ['opening','middle','ending','ctaDestination'])need(text(c.qc?.[k]),'영상 확인 '+k+' 관찰 필요');
 if(c.dashboardNote!==undefined)need(text(c.dashboardNote)&&c.dashboardNote.length<=300,'대시보드 메모는 300자 이하');

 // 기둥별 최소 수를 쓰는 설치: 크리에이터 나라, 그리고 대시보드가 받으면 카드에 함께 저장할 레퍼런싱 포인트
 if(q.perPillarMin!==undefined){
  errors.push(...labelErrors(c,{needPoint:cardLabels(config).includes('point'),needGrades:cardLabels(config).includes('grades')}));
  need(c.country==='unknown'||/^[A-Z]{2}$/.test(c.country??''),'크리에이터 나라(country)는 두 글자(예: US, KR) 또는 unknown');
 }

 // 승인 계획 연결
 need(f.planSHA256===config.discovery.planSHA256,'후보 검토 당시의 승인 검색 계획과 불일치');
 const plan=config.discovery.searchPlan.find(p=>p.id===f.queryId);
 if(!plan){errors.push('승인 검색 계획 ID 없음 (피드 후보도 가장 가까운 계획 줄에 연결해야 함)');return errors}
 need(f.pillar===plan.pillar&&f.topic===plan.topic,'후보 주제/기둥이 승인 계획과 불일치');

 // 원본 관찰
 const ev=c.evidence, observations=Array.isArray(ev?.observations)?ev.observations:[];
 need(ev?.sourceUrl===c.url,'영상 관찰 원본 불일치');
 need(observations.length>=3&&observations.every(o=>o&&text(o.id)&&text(o.locator)&&text(o.text)),'원본 관찰 ID/시간 위치/내용 필요');
 const ids=observations.map(o=>o?.id);
 need(new Set(ids).size===ids.length&&['opening','middle','ending'].every(s=>observations.some(o=>o?.section===s)),'시작/중간/끝 고유 관찰 필요');
 const body=observations.map(o=>o?.text??'').join('\n');
 // 검색 후보는 승인 주제 낱말이 원본 관찰에 있어야 한다. 피드 후보는 낱말 대신 의미 적합 설명(review.semanticFit)으로 본다.
 // discovery.searchSemanticFit 이 켜져 있으면 낱말이 없는 검색 후보도 의미 적합 설명으로 볼 수 있다(다른 분야·다른 언어 영상).
 const anchored=plan.anchorTerms.some(t=>contains(body,t)), bySense=c.source==='feed'||c.source==='search'&&!anchored&&config.discovery.searchSemanticFit===true;
 if(c.source==='search'&&!bySense)need(anchored,'원본 관찰에 승인 주제 앵커 없음; 보류 후 의미 검토');
 need(!plan.excludedTerms.some(t=>contains(body,t)),'원본 관찰에 제외 단어; 자동 등록 금지');

 // 별도 반대 검토
 const r=c.review;
 if(!r||typeof r!=='object'){errors.push('별도 반대 검토 누락');return errors}
 need(['separate-context','separate-pass'].includes(r.mode)&&r.verdict==='accept','별도 검토 통과 필요');
 need(r.subjectSHA256===candidateDigest(c),'후보 내용이 검토 이후 변경됨/검토 해시 누락');
 need(iso(r.checkedAt),'검토 시각 필요');
 need(r.actualTopic===plan.topic,'검토된 실제 주제와 승인 주제 불일치');
 for(const k of ['audienceProblem','directionReason','counterargument','resolution'])need(text(r[k]),'검토 '+k+' 근거 필요');
 const refsOk=Array.isArray(r.evidenceRefs)&&r.evidenceRefs.length>=3&&new Set(r.evidenceRefs).size===r.evidenceRefs.length&&r.evidenceRefs.every(id=>ids.includes(id))&&['opening','middle','ending'].every(s=>observations.some(o=>o?.section===s&&r.evidenceRefs.includes(o.id)));
 need(refsOk,'검토가 원본 시작/중간/끝 관찰을 참조해야 함');
 if(bySense){
  need(nonTrivial(r.semanticFit,plan,f.pillar),(c.source==='feed'?'피드 후보는':'승인 낱말이 없는 검색 후보는')+' 원본 영상 관찰에 근거한 의미 적합 설명(review.semanticFit, 30자 이상·계획 문구 복사 금지) 필요');
  need(Array.isArray(r.semanticFitRefs)&&r.semanticFitRefs.length>0&&r.semanticFitRefs.every(id=>ids.includes(id)),'의미 적합 설명이 가리키는 원본 관찰 ID(review.semanticFitRefs) 필요');
 }
 const rules=[...new Set([...config.account.avoid,...config.account.strategy.doNotPursue,...config.selection.exclusionRules,...plan.excludedTerms])];
 const checks=Array.isArray(r.exclusionChecks)?r.exclusionChecks:[];
 need(Array.isArray(r.exclusionChecks)&&checks.length===rules.length&&new Set(checks.map(x=>x?.rule)).size===checks.length&&rules.every(rule=>checks.some(x=>x?.rule===rule&&x.verdict==='clear'&&text(x.evidence))),'모든 제외 기준별 근거와 clear 판정 필요');
 return errors;
}

if(isMain(import.meta.url)){
 try{
 const i=process.argv.indexOf('--file');
 if(i<0||!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('--file 후보 JSON 경로 필요');
 const read=async p=>JSON.parse((await fs.readFile(p,'utf8')).replace(/^﻿/,''));
 const c=await read(path.resolve(root,process.argv[i+1]));
 if(process.argv.includes('--digest')){console.log(candidateDigest(c));}
 else{
 const config=await read(path.join(root,'config/account.json'));
 const errors=[...validateCandidate(c,config),...await validateEvidence(config,root)];
 if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
 else console.log('승인 계획/원본 근거/별도 검토 연결 검사 통과. 의미 판단이 맞는지, 영상 내용, 실시간 중복은 직접 확인해야 합니다.');
 }
 }catch(e){console.error(e.message);process.exitCode=1}
}
