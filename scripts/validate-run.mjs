// 회차 진행 파일(logs/run-<날짜>-workspace.json)을 본다. 최종 보고 전에 실행한다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/validate-run.mjs --file logs/run-<날짜>-workspace.json           진행 중 점검
//   node scripts/validate-run.mjs --file logs/run-<날짜>-workspace.json --final   최종 보고 전 점검
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateConfig,TRAINING_ACTIONS,feedQuota,searchAllowance,cardLabels,isStandardKit,ELEMENTS,GRADES,SCORE_MAX,minScoreOf} from './validate-config.mjs';
import {validateCandidate} from './validate-candidate.mjs';
import {text,iso} from './validate-evidence.mjs';
import {parsePostUrl,isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const RUN_STATUS={'in-progress':'진행 중',complete:'정상 완료',partial:'부분',blocked:'차단'};
// 피드 탐색을 끝낸 이유
export const FEED_STOP=['feed-share-met','max-cycles','time-limit','blocked'];
const count=x=>Number.isInteger(x)&&x>=0;
const lower=x=>String(x??'').replace(/^@/,'').toLowerCase();
const share=x=>x&&count(x.sampled)&&count(x.fit)&&x.fit<=x.sampled&&x.sampled>0;

// 목표와 기둥 수에 세는 카드: 분석과 재조회까지 끝났고, 뒤늦게 빼는 이유가 나오지 않은 것
export const counted=x=>x?.analyzed===true&&x?.verified===true&&!text(x?.excludedAfter);

// 등록된 것 중 피드:검색 실제 비율(%)
export function actualMix(w){
 const reg=Array.isArray(w?.registered)?w.registered:[];
 const feed=reg.filter(x=>x?.source==='feed').length, search=reg.filter(x=>x?.source==='search').length, total=feed+search;
 return {feed,search,feedPercent:total?Math.round(feed/total*100):0,searchPercent:total?Math.round(search/total*100):0};
}

// 원인 한 줄: 사용자가 읽고 무슨 일이 있었는지 아는 한국어 한 줄. 빈 칸, "실행 실패"처럼 상태만 적은 말, 로그 원문은 원인이 아니다.
const CAUSE_HEAD=/^\s*(?:실패\s*)?(?:원인|사유|이유)\s*[:：]\s*/;
// 낱말이 전부 아래 것뿐이면 상태만 적은 말이다: "실행 실패", "오류가 났어요", "목표 10개를 채우지 못했어요"
const STATUS_WORD=/^(?:(?:이번|회차|작업|실행|목표|원인|이유|오류|에러|문제|실패|차단|중단|부분|일부|완료|미완료|미실행|미달|미확인|없음|모름|불명|발생|\d+개)(?:으로|에서|[이가은는을를에로의도])?(?:했어요|했습니다|했다|했음|됐어요|되었어요|됐습니다|됐다|됐음|입니다|이에요|예요|이다|하지|되지|함|됨|임)?|끝까지|중|중에|도중|도중에|알|수|없는|없어요|몰라요|모르는|채우지|끝나지|끝내지|마치지|못|못함|못했어요|못했습니다|못했다|않았어요|않았습니다|났어요|났습니다|났다|났음|있었어요|있었습니다|생겼어요|생겼습니다|멈췄어요|멈췄습니다|멈췄다|멈춤)$/;
const statusOnly=t=>t.split(/[\s.,!·]+/).filter(Boolean).every(x=>STATUS_WORD.test(x));
// 서비스 이름은 영어여도 로그가 아니다
const SERVICE=/Node\.js|Instagram|TikTok|YouTube|Aside|ScrapeCreators|Gemini|Claude|ChatGPT|OpenAI|Supabase|Vercel/gi;
const looksLikeLog=x=>{const t=x.replace(SERVICE,''),ko=(t.match(/[가-힣]/g)||[]).length,en=(t.match(/[A-Za-z]/g)||[]).length;return ko<2||en>ko||/[{}<>|\\`]|=>|::|\w+\.(?:js|mjs|ts|py)\b|\d{4}-\d{2}-\d{2}T\d|\bE[A-Z]{5,}\b|\w+Error\b/.test(t)};
// 보고 첫머리에 넣지 않는 것: 카드 번호(R-…)·검색 계획 번호(Q…)·회차 번호·영상 ID, 설정 칸·코드 이름, "유효 0/10 … 미달 부족 10" 같은 기록용 문장
const INTERNAL=[/\b[RQ]-?\d+\b|R-번호|\d{4}-\d{2}-\d{2}-run|\d{12,}|https?:/i,/(?<![@\w])[a-z]{2,}[A-Z]\w*|(?<![@\w.])[a-z]+_\w+|\bHTTP\b/,/유효\s*\d+\s*\/\s*\d+|미달[\s,·]*부족/,new RegExp('\\b(?:'+[...FEED_STOP,...Object.keys(RUN_STATUS)].join('|')+')\\b')];
// 이 설정과 회차에 실제로 있는 번호. "AI" 같은 흔한 낱말이 걸리지 않게 영어가 든 번호 모양만 본다.
const knownIds=(w,config)=>new Set([w.runId,...config.discovery.searchPlan.map(p=>p.id),...(Array.isArray(w.registered)?w.registered:[]).flatMap(x=>[x?.cardNo,x?.videoId]),...(Array.isArray(w.seenVideoIds)?w.seenVideoIds:[])]
 .filter(x=>typeof x==='string'&&/[A-Za-z]/.test(x)&&(/[\d_-]/.test(x)||x.length>=8)).map(x=>x.toLowerCase()));
const plainLine=(t,ids=new Set())=>text(t)&&!/[\r\n]/.test(t)&&!looksLikeLog(t)&&!statusOnly(t)&&!INTERNAL.some(re=>re.test(t))&&!(t.toLowerCase().match(/[a-z0-9_-]+/g)??[]).some(x=>ids.has(x));
const causeText=x=>typeof x==='string'?x.replace(CAUSE_HEAD,'').trim():'';
const actionText=x=>typeof x==='string'?x.replace(/^\s*할 일\s*[:：]\s*/,'').trim():'';
export const plainCause=(x,ids)=>plainLine(causeText(x),ids);

// 요약 한 줄: 등록 수와 목표만으로 만든다. 회차마다 말이 달라지지 않게 손으로 쓰지 않는다.
export const summaryLine=(found,goal)=>found===0?`이번 회차에 쓸 만한 레퍼런스를 찾지 못했어요. 목표 ${goal}개 중 0개예요.`:found<goal?`이번 회차는 ${goal}개 중 ${found}개만 쓸 만했어요.`:`이번 회차에 쓸 만한 레퍼런스 ${found}개를 찾았어요. 목표는 ${goal}개예요.`;

// 최종 보고의 첫머리. 부분·차단이거나 목표에 못 미쳤으면 원인과 할 일이 늘 붙는다.
export function reportHead(w,config){
 const found=w.registered.filter(counted).length, goal=config.selection.goalMin, stopped=w.status!=='complete', short=found<goal;
 const head=['판정: '+RUN_STATUS[w.status],'요약: '+summaryLine(found,goal)];
 if(stopped||short)head.push('원인: '+causeText(stopped?w.cause:w.shortfallReason),'할 일: '+(actionText(w.nextActions[0])||'지금 하실 일은 없어요.'));
 return head;
}

// candidates: {영상ID: 후보 파일 내용 | null}. 주면 등록한 것마다 후보 파일을 다시 검사한다(명령줄에서는 늘 준다)
export function validateRun(w,config,{final=false,candidates}={}){
 const errors=validateConfig(config);
 if(errors.length)return errors;
 const need=(ok,msg)=>{if(!ok)errors.push(msg)};
 if(!w||typeof w!=='object')return ['회차 진행 파일은 JSON 객체여야 합니다'];
 const r=config.research, f=config.discovery.feedPolicy, q=config.selection, l=config.limits;
 const dedicated=r.dedicatedAccount===true, feedOn=config.discovery.feedEnabled===true;
 need(text(w.runId)&&/^\d{4}-\d{2}-\d{2}$/.test(w.date??'')&&iso(w.startedAt)&&iso(w.updatedAt),'runId/날짜/시작·갱신 시각 필요');
 need(w.platform===config.platform,'회차의 플랫폼이 설정과 다름');
 need(Object.keys(RUN_STATUS).includes(w.status),'status 는 in-progress|complete|partial|blocked');

 // 계정 확인 — 설정의 탐색(리서치용) 계정이 아니면 탐색·길들이기·등록 모두 없어야 한다
 const ac=w.accountCheck??{};
 need(text(ac.observed)&&lower(ac.expected)===lower(r.accountId)&&typeof ac.ok==='boolean'&&ac.ok===(lower(ac.observed)===lower(r.accountId)),'로그인 계정 확인 기록(accountCheck) 필요; 설정의 탐색 계정과 대조');
 const t=w.trainingActions??{}, used=TRAINING_ACTIONS.filter(k=>(t[k]??0)>0);
 need(TRAINING_ACTIONS.every(k=>count(t[k]??0))&&Object.keys(t).every(k=>TRAINING_ACTIONS.includes(k)),'길들이기 동작 기록은 like·watch-to-end·not-interested 횟수만');
 const re=w.reinforcement??{};
 need(count(re.watched??0)&&count(re.liked??0),'등록 뒤 보강 횟수 형식');
 const m=w.minutes??{};
 need(['training','feed','search'].every(k=>Number.isFinite(m[k])&&m[k]>=0),'분 기록(training/feed/search) 필요');
 const reg=Array.isArray(w.registered)?w.registered:[];
 need(Array.isArray(w.registered),'registered 배열 필요');
 const cycles=Array.isArray(w.cycles)?w.cycles:[];
 need(Array.isArray(w.cycles),'cycles 배열(바퀴별 기록) 필요');
 for(const k of ['held','planChangeProposals','failures','nextActions'])need(Array.isArray(w[k]),k+' 배열 필요');
 const nextActions=Array.isArray(w.nextActions)?w.nextActions:[], failures=Array.isArray(w.failures)?w.failures:[];
 if(ac.ok!==true){
  need(used.length===0&&(re.watched??0)===0&&(re.liked??0)===0&&reg.length===0&&cycles.length===0&&(w.feed?.seen??0)===0,'로그인 계정이 다르면 탐색·길들이기·등록을 하지 않고 멈춘다');
  if(final){
   need(w.status==='blocked','로그인 계정이 다르면 차단으로 보고');
   need(nextActions.some(x=>typeof x==='string'&&x.includes('로그인')),'로그인 계정이 다르면 "리서치용 계정으로 로그인해 주세요"를 다음 행동으로 요청');
  }
 }
 // 전용 계정 규칙
 if(!dedicated)need(used.length===0&&(re.watched??0)===0&&(re.liked??0)===0&&m.training===0,'탐색 전용 계정이 아니면 좋아요·끝까지 보기·관심 없음·등록 뒤 보강을 할 수 없음');
 else{
  need(used.every(k=>r.trainingActions.includes(k)),'설정에서 허용하지 않은 길들이기 동작');
  if(!r.reinforceAfterRegistration)need((re.watched??0)===0&&(re.liked??0)===0,'설정에서 등록 뒤 보강을 켜지 않았음');
  need((re.watched??0)<=reg.length&&(re.liked??0)<=reg.length,'등록 뒤 보강은 등록한 레퍼런스에만');
 }

 // 바퀴 기록: 한 바퀴 = (길들이기) + 피드 새로 받기 + 피드 탐색. 바퀴마다 피드 표본 적합 비율을 다시 잰다.
 need(cycles.length<=f.maxCycles,'바퀴 수가 설정(maxCycles)을 넘음');
 let trainSum=0, feedSum=0;
 cycles.forEach((c,i)=>{
  const tag=(i+1)+'바퀴: ';
  if(!c||typeof c!=='object'){errors.push(tag+'바퀴 기록 객체 필요');return}
  need(c.n===i+1,tag+'바퀴 번호(n)는 1부터 차례로');
  need(share(c.fitBefore),tag+'피드 표본 적합 비율(fitBefore) 필요');
  need(typeof c.trained==='boolean',tag+'길들이기 실행 여부 필요');
  need(Number.isFinite(c.trainingMinutes)&&c.trainingMinutes>=0&&c.trainingMinutes<=f.trainingMinutes+1,tag+'길들이기 시간이 설정을 넘음');
  need(Number.isFinite(c.feedMinutes)&&c.feedMinutes>=0&&c.feedMinutes<=f.feedMinutesMax+1,tag+'피드 탐색 시간이 최대(feedMinutesMax)를 넘음');
  need(count(c.seen)&&count(c.opened)&&count(c.feedPassed)&&c.opened<=c.seen&&c.feedPassed<=c.opened,tag+'본 수 ≥ 열어 본 수 ≥ 통과 수');
  if(c.trained){need(dedicated,tag+'전용 계정이 아닌데 길들이기를 했다고 기록됨');need(share(c.fitAfter),tag+'길들이기 뒤 피드 표본 적합 비율(fitAfter) 필요');need(c.trainingMinutes>0,tag+'길들이기 시간 기록 필요')}
  else{need(text(c.trainingSkippedReason),tag+'길들이기를 하지 않은 이유 필요');need(c.trainingMinutes===0,tag+'길들이기를 안 했으면 시간은 0')}
  if(i>0){
   need(c.refreshed===true,tag+'두 번째 바퀴부터는 피드를 새로 받은 뒤(refreshed) 탐색');
   if(dedicated)need(c.trained===true,tag+'두 번째 바퀴부터는 다시 길들인 뒤 탐색 (전용 계정)');
  }
  trainSum+=Number.isFinite(c.trainingMinutes)?c.trainingMinutes:0;feedSum+=Number.isFinite(c.feedMinutes)?c.feedMinutes:0;
 });
 if(cycles.length){
  need(Math.abs(trainSum-m.training)<=2&&Math.abs(feedSum-m.feed)<=2,'분 기록(training/feed)이 바퀴별 기록의 합과 다름');
  need(count(w.feed?.seen??0)&&w.feed.seen===cycles.reduce((n,c)=>n+(count(c?.seen)?c.seen:0),0),'피드에서 본 수가 바퀴별 기록의 합과 다름');
 }else need(m.training===0&&m.feed===0,'바퀴 기록 없이 길들이기·피드 시간이 있음');
 need(m.training+m.feed+m.search+(Number.isFinite(m.other)?m.other:0)<=l.maxMinutes+2,'회차 전체 시간이 한도(maxMinutes)를 넘음');
 need(count(w.feed?.seen??0)&&count(w.feed?.opened??0)&&count(w.search?.seen??0)&&Array.isArray(w.search?.queriesRun??[]),'피드/검색 본 수 형식');
 const planQueries=config.discovery.searchPlan.map(p=>p.id), labels=cardLabels(config);
 need((w.search?.queriesRun??[]).every(id=>planQueries.includes(id)),'승인 계획에 없는 검색을 실행함');
 const extra=w.search?.extraQueries??[];
 need(Array.isArray(extra)&&(extra.length===0||config.discovery.allowExtraQueries===true)&&extra.every(x=>text(x?.query)&&config.account.pillars.some(p=>p.name===x?.pillar)),'새로 만든 검색어(extraQueries)는 설정에서 허용한 때만, 기둥 이름과 검색어를 함께 적는다');
 const fn=w.funnel??{};
 need(count(fn.collected)&&count(fn.firstCut)&&count(fn.qcPass)&&fn.firstCut<=fn.collected&&fn.qcPass<=fn.firstCut&&reg.length<=fn.qcPass,'수집 ≥ 1차 통과 ≥ 확인 통과 ≥ 등록 순서가 맞아야 함');
 need(fn.collected<=l.maxUniqueVideos,'수집 수가 한도를 넘음');

 // 등록 목록
 need(reg.length<=q.maxPerRun,'등록 수가 회차 상한을 넘음');
 need(reg.filter(x=>x?.source==='search').length<=q.searchRegistrationMax,'검색 경로 등록이 상한을 넘음');
 const ids=new Set(), creators=new Set();
 for(const x of reg){
  if(!x||typeof x!=='object'){errors.push('등록 항목 객체 필요');continue}
  const p=parsePostUrl(config.platform,x.url||'');
  need(text(x.videoId)&&p&&p.id===x.videoId&&!ids.has(x.videoId),'등록 항목의 원본 주소/영상 ID 오류 또는 중복');ids.add(x.videoId);
  need(text(x.account)&&!creators.has(lower(x.account)),'같은 회차에 같은 크리에이터 두 번 등록 금지');creators.add(lower(x.account));
  need(['feed','search'].includes(x.source)&&planQueries.includes(x.queryId),'등록 항목의 발견 경로/승인 계획 연결 필요');
  need(config.account.pillars.some(pl=>pl.name===x.pillar),'등록 항목의 기둥이 확정 기둥이 아님');
  need(Number.isFinite(x.score)&&x.score>=minScoreOf(q)&&x.score<=SCORE_MAX,'등록 항목 점수 미달/형식 오류');
  need(x.ratio===null||Number.isFinite(x.ratio)&&x.ratio>=0,'등록 항목 배율(조회수÷중앙값, 못 쟀으면 null)');
  need(text(x.reason),'등록 항목 한 줄 이유 필요');
  need(typeof x.analyzed==='boolean'&&typeof x.verified==='boolean','등록 항목의 분석/재조회 확인 여부 필요');
  need(count(x.analyzeAttempts)&&x.analyzeAttempts<=l.maxAnalyzeAttemptsPerVideo,'같은 영상에 분석을 '+l.maxAnalyzeAttemptsPerVideo+'번 넘게 걸지 않는다 (analyzeAttempts)');
  if(x.analyzed)need(x.analyzeAttempts>=1,'분석이 끝났으면 분석 시도 횟수는 1 이상');
  if(q.perPillarMin!==undefined){
   need(x.country==='unknown'||/^[A-Z]{2}$/.test(x.country??''),'등록 항목의 크리에이터 나라(country) 필요');
   if(x.verified&&labels.length)need(x.labeled===true,'카드에 '+labels.map(k=>({pillar:'콘텐츠 기둥',point:'레퍼런싱 포인트',grades:'다섯 칸 채점'})[k]).join('·')+' 저장을 재조회로 확인(labeled) 필요');
  }
  if(x.verified)need(x.analyzed===true&&text(x.cardNo),'재조회 확인 완료는 분석 완료와 카드 번호가 있어야 함');
 }
 need((w.paidCalls??0)>=reg.reduce((n,x)=>n+(count(x?.analyzeAttempts)?x.analyzeAttempts:0),0),'돈이 드는 호출 수(paidCalls)는 분석을 건 횟수(다시 시도 포함)의 합 이상이어야 함');
 need(count(w.paidCalls??0)&&(w.paidCalls??0)<=l.maxPaidAnalyses,'돈이 드는 호출 수가 한도(maxPaidAnalyses)를 넘음 — 넘기려 하면 멈추고 보고');

 // 피드 70 : 검색 30
 const mix=actualMix(w), total=mix.feed+mix.search;
 const quota=feedQuota(q.goalMin,f), allowed=searchAllowance(total,f);
 const stop=w.feedStop??{};
 const cyclesUsedUp=cycles.length>=f.maxCycles;
 // 다음 바퀴를 돌 시간이 정말 없었는지: 지금까지 쓴 길들이기+피드 시간 + 다음 바퀴 기본 시간 + 남겨 둘 시간 > 한도
 const noTimeLeft=m.training+m.feed+(dedicated?f.trainingMinutes:0)+f.feedMinutes+l.reserveMinutes>l.maxMinutes;
 if(feedOn&&ac.ok===true&&(cycles.length>0||final)){
  need(FEED_STOP.includes(stop.reason),'피드 탐색을 끝낸 이유(feedStop.reason: feed-share-met|max-cycles|time-limit|blocked) 필요');
  const passedSum=cycles.reduce((n,c)=>n+(count(c?.feedPassed)?c.feedPassed:0),0);
  if(stop.reason==='feed-share-met')need(mix.feed>=quota||passedSum>=quota||reg.length>=q.maxPerRun&&mix.search<=allowed,'피드 몫('+quota+'개)을 채우지 못했는데 "피드 몫 충족"으로 끝냄 — 다시 길들이고 피드를 새로 받아 더 돌아야 함');
  if(stop.reason==='max-cycles')need(cyclesUsedUp,'바퀴를 다 쓰지 않았는데 "바퀴 소진"으로 끝냄');
  if(stop.reason==='time-limit')need(noTimeLeft,'다음 바퀴를 돌 시간이 남았는데 "시간 한도"로 끝냄');
  if(stop.reason==='blocked')need(w.status!=='complete'&&failures.length>0,'접속 차단으로 피드를 끝냈으면 정상 완료가 아니고 실패 기록이 있어야 함');
  const exhausted=stop.reason==='max-cycles'&&cyclesUsedUp||stop.reason==='time-limit'&&noTimeLeft||stop.reason==='blocked'&&w.status!=='complete';
  if(mix.search>allowed){
   need(exhausted,'피드 몫이 모자란데 바퀴를 다 쓰지 않고 검색으로 메움 — 검색은 전체의 '+f.searchSharePercent+'%('+allowed+'개)까지, 그 이상은 바퀴를 다 쓴 뒤에만');
   need(text(w.ratioShortfallReason),'비율 미달 이유(ratioShortfallReason) 필요');
  }
  if(final){
   need(w.mix&&w.mix.feed===mix.feed&&w.mix.search===mix.search,'실제 피드:검색 등록 수(mix.feed / mix.search)를 등록 목록과 같게 기록해야 함');
   need(w.cyclesRun===cycles.length,'돈 바퀴 수(cyclesRun)를 바퀴 기록과 같게 적어야 함');
   if(w.status==='complete')need(cycles.length>0,'정상 완료는 피드 바퀴 기록이 있어야 함');
   if(mix.feed<quota&&stop.reason!=='feed-share-met')need(text(w.ratioShortfallReason),'피드 몫 미달 이유(ratioShortfallReason) 필요');
  }
 }
 if(final&&q.perPillarMin!==undefined&&reg.length>0){
  const kit=isStandardKit(config);
  // 대시보드가 받는 것에 맞추지 않은 회차는 기둥·채점이 빈 채로 담긴다
  if(kit)need(iso(config.dashboard.labelsCheckedAt)&&Date.parse(config.dashboard.labelsCheckedAt)>=Date.parse(w.startedAt),'이번 회차에 대시보드와 맞추지 않음 — node scripts/sync-dashboard.mjs 를 돌리고(0절 5번), 기둥·포인트·채점이 빠진 카드가 있으면 label 로 채운다');
  for(const x of reg){
   if(!x||typeof x!=='object')continue;
   const tag='등록 '+(x.cardNo||x.videoId)+': ';
   if(text(x.excludedAfter))need([...x.excludedAfter.trim()].length>=5,tag+'뒤늦게 뺀 이유(excludedAfter)를 구체적으로');
   if(labels.includes('grades'))need(x.grades&&Object.keys(ELEMENTS).every(k=>GRADES.includes(x.grades[k])),tag+'카드에 보낸 다섯 칸 채점(grades) 기록 필요');
   if(kit&&x.verified){
    need(x.isNew===true||text(x.isNew),tag+'목록에서 NEW(latest)가 붙었는지 확인해 isNew 에 true, 안 붙었으면 까닭을 적기');
    if(x.grades?.visual==='상')need(text(x.shots),tag+'시각 후킹이 상이면 첫 3초 네 컷 결과(shots: "ok" 또는 안 된 까닭) 필요');
   }
   if(candidates!==undefined){
    const c=candidates[x.videoId];
    if(!c){errors.push(tag+'후보 파일(candidates/'+x.videoId+'.json)이 없음 — 후보 검사를 거치지 않은 등록');continue}
    for(const e of validateCandidate(c,config))errors.push(tag+'후보 검사 '+e);
    need(c.score===x.score&&c.pillar===x.pillar,tag+'점수·기둥이 후보 파일과 다름');
    if(labels.includes('grades'))need(Object.keys(ELEMENTS).every(k=>c.grades?.[k]===x.grades?.[k]),tag+'채점이 후보 파일과 다름');
   }
  }
 }
 const found=reg.filter(counted).length;
 if(final){
  const ids=knownIds(w,config);
  need(w.status!=='in-progress','최종 보고에는 정상 완료/부분/차단 중 하나');
  if(!dedicated)need(text(w.viewOnlyNotice),'보기 전용 설치는 "전용 계정을 쓰지 않아 추천 피드를 길들이지 못한다"는 안내(viewOnlyNotice)를 보고에 남겨야 함');
  if(found<q.goalMin)need(w.status==='complete'?plainCause(w.shortfallReason,ids):text(w.shortfallReason),'목표('+q.goalMin+'개)에 못 미친 이유 필요 — 한국어 한 줄로, "목표 미달"처럼 상태만 적거나 내부 번호·코드 이름을 넣지 않는다. 기준을 낮춰 채우지 않는다');
  if(q.koreanMaxSharePercent!==undefined&&reg.length>0){
   // 0 이면 한 개도 담지 않는다. 0 이 아니면 등록이 적은 날에도 한 개는 담을 수 있다
   const kr=reg.filter(x=>x?.country==='KR').length, max=q.koreanMaxSharePercent===0?0:Math.max(1,Math.floor(reg.length*q.koreanMaxSharePercent/100));
   need(kr<=max,'한국 계정 등록 수('+kr+'개)가 회차 등록의 '+q.koreanMaxSharePercent+'%('+max+'개)를 넘음');
  }
  if(q.perPillarMin!==undefined&&ac.ok===true){
   const short=config.account.pillars.map(p=>p.name).filter(n=>reg.filter(x=>x?.pillar===n&&counted(x)).length<q.perPillarMin);
   if(short.length){
    for(const n of short)need(text(w.pillarShortfall?.[n]),'기둥 "'+n+'"을 '+q.perPillarMin+'개 채우지 못한 이유(pillarShortfall) 필요 — 분석과 재조회까지 끝난 카드만 센다');
    const used=Math.max(m.training+m.feed+m.search+(Number.isFinite(m.other)?m.other:0),(Date.parse(w.updatedAt)-Date.parse(w.startedAt))/60000);
    need(used>=l.maxMinutes-l.reserveMinutes||reg.length>=q.maxPerRun||fn.collected>=l.maxUniqueVideos-50||(w.paidCalls??0)>=l.maxPaidAnalyses||w.status!=='complete'&&failures.some(x=>x&&x.blocking===true),'모자란 기둥('+short.join(', ')+')이 있는데 시간이 남음 — 키워드 검색을 더 한다. 막혀서 멈췄으면 failures 에 blocking: true 로 적는다');
   }
  }
  if(reg.length>0)need(text(w.lookFirst)&&reg.some(x=>x.cardNo===w.lookFirst||x.videoId===w.lookFirst),'먼저 볼 1개(등록 목록의 카드 번호 또는 영상 ID) 필요');
  if(w.status==='complete'){
   need(ac.ok===true&&(reg.length>0||q.perPillarMin!==undefined)&&reg.every(x=>x.analyzed&&x.verified),'정상 완료는 등록한 모든 레퍼런스가 분석·재조회 확인까지 끝나야 함');
   need(failures.length===0||failures.every(x=>x&&x.blocking!==true),'회차를 멈춘 실패가 있으면 정상 완료가 아님');
  }
  if(w.status==='blocked')need(failures.length>0&&nextActions.length>0,'차단은 막힌 이유와 다음 행동 필요');
  if(w.status==='partial')need(nextActions.length>0,'부분 완료는 남은 일 필요');
  if(w.status==='partial'||w.status==='blocked'){
   need(plainCause(w.cause,ids),'부분·차단 보고는 원인(cause) 한 줄 필요 — 무슨 일이 왜 있었는지 한국어로. "실행 실패" 같은 상태, 로그 원문, 내부 번호·코드 이름은 안 됨');
  }
  // 첫 할 일은 보고 첫머리에 그대로 나간다
  if(w.status==='partial'||w.status==='blocked'||found<q.goalMin&&nextActions.length>0)need(plainLine(actionText(nextActions[0]),ids),'첫 할 일(nextActions[0])은 사용자가 할 일 하나를 한국어 한 줄로(없으면 "지금 하실 일은 없어요.") — 내부 번호·코드 이름·로그는 둘째 항목부터');
 }
 return errors;
}

if(isMain(import.meta.url)){
 try{
  const i=process.argv.indexOf('--file');
  if(i<0||!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('--file 회차 진행 파일 경로 필요');
  const read=async p=>JSON.parse((await fs.readFile(p,'utf8')).replace(/^﻿/,''));
  const w=await read(path.resolve(root,process.argv[i+1]));
  const config=await read(path.join(root,'config/account.json'));
  const final=process.argv.includes('--final');
  const candidates={};
  if(final)for(const x of Array.isArray(w.registered)?w.registered:[])if(/^[A-Za-z0-9_-]+$/.test(x?.videoId??''))candidates[x.videoId]=await read(path.join(root,'candidates',x.videoId+'.json')).catch(()=>null);
  const errors=validateRun(w,config,{final,...(final?{candidates}:{})});
  if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
  else console.log(JSON.stringify({valid:true,final,status:RUN_STATUS[w.status],mix:actualMix(w),cyclesRun:Array.isArray(w.cycles)?w.cycles.length:0,...(final?{reportHead:reportHead(w,config)}:{}),note:'기록의 앞뒤가 맞는지만 봄. 기록이 사실인지는 직접 확인해야 함'},null,2));
 }catch(e){console.error(e.message);process.exitCode=1}
}
