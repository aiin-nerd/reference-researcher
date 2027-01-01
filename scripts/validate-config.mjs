// 설정(config/account.json)의 모양과 규칙을 본다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/validate-config.mjs            내 설정 검사
//   node scripts/validate-config.mjs --ready    예약을 켜도 되는지까지 검사
//   node scripts/validate-config.mjs --example  배포 견본 검사
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validatePlan,validateEvidence,iso} from './validate-evidence.mjs';
import {PLATFORMS,HANDLE,profileUrlMatches,parsePostUrl,isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// 키트 공통 기준 — 설치 때 바꾸지 않는다. 바꾸려면 키트 판을 올린다.
export const STANDARD=Object.freeze({minViews:200000,minVsMedian:5,viewsRule:'either',maxPerRunCap:15,maxMinutesCap:360,feedExtendFactor:1.5,maxCyclesCap:3,maxPaidCap:40,maxAnalyzeAttemptsCap:3});
export const CARD_LABELS=['pillar','point','grades'];
// 6.3~6.4 에서 쓰던 factors 는 없어졌다. 남아 있어도 회차를 막지 않고 무시한다(scripts/sync-dashboard.mjs 가 grades 로 바꾼다)
export const cardLabels=c=>Array.isArray(c?.dashboard?.cardLabels)?c.dashboard.cardLabels.filter(x=>x!=='factors'):['pillar','point'];
export const isStandardKit=c=>c?.dashboard?.preset==='standard-kit'||/\/api\/ref-add\b/.test(c?.dashboard?.registration?.target??'');
// 다섯 칸 채점. 대시보드 레퍼런싱 요소의 칸 이름과 같다
export const ELEMENTS=Object.freeze({visual:'시각 후킹',line:'멘트 후킹',format:'형식',structure:'대본 구조',topic:'주제'});
export const GRADES=['상','중','하'];
// 점수는 8점 만점(6.12.0). scoreMax 가 없는 설정은 10점 만점이던 때의 기준이라, 빠진 2점을 덜어서 본다
export const SCORE_MAX=8;
export const minScoreOf=q=>q?.scoreMax===SCORE_MAX?q.minScore:Math.max(0,q.minScore-2);
// 피드 몫: 등록 n개 중 피드에서 나와야 하는 수(올림)와 검색으로 채울 수 있는 수(올림)
export const feedQuota=(n,feedPolicy)=>Math.ceil(n*feedPolicy.feedSharePercent/100);
export const searchAllowance=(n,feedPolicy)=>Math.ceil(n*feedPolicy.searchSharePercent/100);
// 전용 계정에서만 허용되는 길들이기 동작. 이 밖의 동작(팔로우·댓글·DM·저장·공유·게시)은 어떤 경우에도 금지.
// 기둥별 예시(discovery.pillarGuides): 사용자가 기둥마다 준 영상과 거기서 읽은 기준. confirmed 확인받음 / waiting 예시를 기다림 / declined 예시 없이 하기로 함
export const GUIDE_STATUS=Object.freeze(['confirmed','waiting','declined']);
export const guidesOf=c=>Array.isArray(c?.discovery?.pillarGuides)?c.discovery.pillarGuides:[];
export const guideOf=(c,pillar)=>guidesOf(c).find(g=>g?.pillar===pillar);
export const TRAINING_ACTIONS=Object.freeze(['like','watch-to-end','not-interested']);
export const MARKER='reference-research/v1';

const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const str=x=>typeof x==='string'&&x.trim().length>0;
const arr=x=>Array.isArray(x)&&x.every(str);
const num=(x,min,max=Infinity)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const integer=(x,min,max=Infinity)=>Number.isInteger(x)&&num(x,min,max);
function safeURL(x) {
  if(!str(x)) return false;
  try { const u=new URL(x);
    return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&
      !/(?:token|secret|password|api[-_]?key|authorization|signature|credential|session|access[-_]?key)\s*=/i.test(u.search+u.hash);
  } catch {return false}
}

export function validateConfig(c,{allowIncomplete=false,requireReady=false,allowWaitingGuides=false}={}) {
 const e=[];const need=(x,m)=>{if(!x)e.push(m)};
 if(!obj(c))return ['설정은 JSON 객체여야 합니다'];
 need(c.schemaVersion===6,'schemaVersion 6 필요; 옛 설정은 그대로 두고 새 칸을 실제 확인으로 채운다');
 need(c.installationMarker===MARKER,'설치 표지 오류 ('+MARKER+')');
 need(allowIncomplete&&c.platform===''||PLATFORMS.includes(c.platform),'platform 은 instagram 또는 tiktok');
 for(const k of ['account','research','discovery','selection','dashboard','schedule','operation','limits']) need(obj(c[k]),k+' 객체 필요');
 const s=obj(c.account)?c.account:{},r=obj(c.research)?c.research:{},d=obj(c.discovery)?c.discovery:{},q=obj(c.selection)?c.selection:{},b=obj(c.dashboard)?c.dashboard:{},t=obj(c.schedule)?c.schedule:{},o=obj(c.operation)?c.operation:{},l=obj(c.limits)?c.limits:{};
 const filled=(x,test,msg)=>need(allowIncomplete&&(x===''||x===undefined)||test(x),msg);
 const platform=PLATFORMS.includes(c.platform)?c.platform:null;

 // ── 내 계정
 filled(s.targetHandle,x=>str(x)&&HANDLE.test(x),'내 계정 아이디 형식');
 filled(s.channelBrief,str,'채널 설명 필요');filled(s.audience,str,'대상 시청자 필요');
 need(arr(s.topics)&&(allowIncomplete||s.topics.length>0),'주제 문자열 배열 필요');
 need(arr(s.avoid),'제외 주제 문자열 배열 필요');
 need(typeof s.profileConfirmed==='boolean'&&(allowIncomplete||s.profileConfirmed),'사용자의 채널 기준 확인 필요');
 const strategy=obj(s.strategy)?s.strategy:{}, analysis=obj(s.accountAnalysis)?s.accountAnalysis:{};
 need(obj(s.strategy)&&obj(s.accountAnalysis),'내 계정 분석과 방향 설정 객체 필요');
 need(['pending','complete','limited'].includes(analysis.status),'계정 분석 상태 오류');
 need(arr(analysis.observedPostUrls)&&integer(analysis.sampleSize,0),'계정 분석 표본 형식');
 need(arr(analysis.limitations),'계정 분석 한계 배열');
 for(const k of ['keep','change','doNotPursue','successSignals'])need(arr(strategy[k]),'전략 '+k+' 문자열 배열 필요');
 if(!allowIncomplete&&platform) {
   need(str(strategy.goal)&&str(strategy.desiredDirection)&&str(strategy.revision)&&iso(strategy.confirmedAt),'사용자가 확인한 목표·앞으로의 방향·버전·시각 필요');
   need(strategy.successSignals?.length>0,'방향 달성 판단 지표 필요');
   need(['complete','limited'].includes(analysis.status),'내 계정 분석 미완료');
   need(typeof analysis.accountHandle==='string'&&analysis.accountHandle.toLowerCase()===s.targetHandle?.toLowerCase(),'분석 계정과 내 계정 불일치');
   need(profileUrlMatches(platform,analysis.profileUrl,s.targetHandle),'내 프로필 주소 불일치');
   need(iso(analysis.checkedAt)&&analysis.reportPath==='analysis/account-profile.md','계정 분석 시각/보고서 경로 필요');
   need(Array.isArray(analysis.observedPostUrls)&&analysis.sampleSize===analysis.observedPostUrls.length&&new Set(analysis.observedPostUrls).size===analysis.sampleSize,'관찰 주소 수·표본 수 불일치/중복');
   need(Array.isArray(analysis.observedPostUrls)&&analysis.observedPostUrls.every(u=>parsePostUrl(platform,u)),'실제 관찰 게시물 원본 주소 필요');
   if(analysis.status==='complete')need(analysis.sampleSize===30,'완료 분석은 최근 게시물 30개 필요; 적으면 제한 분석');
   if(analysis.status==='limited')need(analysis.limitations?.length>0,'제한 분석의 한계 명시 필요');
 }
 need(Array.isArray(s.pillars)&&s.pillars.length>0&&s.pillars.every(p=>obj(p)&&(allowIncomplete&&p.name===''||str(p.name))&&num(p.targetPercent,0,100)),'기둥 이름/비율 형식');
 if(!allowIncomplete&&Array.isArray(s.pillars))need(Math.abs(s.pillars.reduce((n,p)=>n+(num(p?.targetPercent,0,100)?p.targetPercent:0),0)-100)<.01,'기둥 비율 합계 100');

 // ── 탐색 계정과 길들이기
 need(typeof r.dedicatedAccount==='boolean','research.dedicatedAccount 불리언 필요');
 need(Array.isArray(r.trainingActions)&&r.trainingActions.every(x=>TRAINING_ACTIONS.includes(x))&&new Set(r.trainingActions).size===r.trainingActions.length,'길들이기 동작은 like·watch-to-end·not-interested 만 허용 (팔로우·댓글·DM·저장·공유·게시 금지)');
 need(typeof r.reinforceAfterRegistration==='boolean','research.reinforceAfterRegistration 불리언 필요');
 // 이 규칙은 견본·미완성 설정에도 그대로 적용한다
 if(r.dedicatedAccount!==true)need(Array.isArray(r.trainingActions)&&r.trainingActions.length===0&&r.reinforceAfterRegistration!==true,'탐색 전용 계정을 확인하지 않았으면 길들이기(좋아요·끝까지 보기·관심 없음·등록 뒤 보강)를 켤 수 없음');
 filled(r.accountId,x=>str(x)&&HANDLE.test(x),'탐색에 쓰는 로그인 계정 아이디 형식');
 const vo=obj(r.viewOnly)?r.viewOnly:{};
 need(obj(r.viewOnly)&&typeof vo.declined==='boolean'&&typeof vo.declinedAt==='string'&&typeof vo.ratioWarningShown==='boolean','research.viewOnly 칸(전용 계정을 거절했는지 기록) 필요');
 if(r.dedicatedAccount===true)need(vo.declined===false,'전용 계정을 쓰면서 거절 표시가 함께 있을 수 없음');
 // 전용 계정이 없으면 "보기만"으로 넘어가지 않는다. 사용자가 끝내 거절한 경우에만 그 선택과 안내 사실을 남기고 보기 전용으로 둔다.
 if(!allowIncomplete&&r.dedicatedAccount!==true)need(vo.declined===true&&iso(vo.declinedAt)&&vo.ratioWarningShown===true,'탐색 전용 계정이 필요함. 사용자가 끝내 거절했을 때만 research.viewOnly 에 거절 시각과 "추천 피드를 길들이지 못한다"는 안내를 했다는 표시를 남기고 보기 전용으로 설치');
 if(r.dedicatedAccount===true){
   need(str(r.accountId)&&HANDLE.test(r.accountId)&&iso(r.confirmedAt),'전용 계정 아이디와 사용자 확인 시각 필요');
   need(!str(s.targetHandle)||!str(r.accountId)||r.accountId.toLowerCase()!==s.targetHandle.toLowerCase(),'전용 계정은 내 실제 계정과 달라야 함');
 }
 const rq=obj(r.requests)?r.requests:{};
 need(rq.parallel===false&&num(rq.minSpacingSeconds,1)&&num(rq.maxSpacingSeconds,rq.minSpacingSeconds??1),'요청은 한 번에 하나씩, 1초 이상 간격 (requests.parallel=false)');
 const m=obj(r.measured)?r.measured:{};
 need(obj(r.measured)&&['loginCheck','videoDetail','subtitles','profileGrid','notInterested','measuredAt'].every(k=>typeof m[k]==='string'),'research.measured 칸(이 PC에서 직접 잰 방법 기록) 필요');
 if(!allowIncomplete){
   need(str(m.loginCheck)&&str(m.videoDetail)&&str(m.profileGrid)&&iso(m.measuredAt),'로그인 확인·영상 정보·프로필 조회수 읽는 방법을 이 PC에서 직접 재서 기록해야 함');
   if(platform==='tiktok')need(str(m.subtitles),'틱톡 자막 읽는 방법을 이 PC에서 직접 재서 기록해야 함');
   if(r.trainingActions?.includes('not-interested'))need(str(m.notInterested),'"관심 없음" 누르는 방법을 이 PC에서 직접 재서 기록해야 함');
 }

 // ── 탐색
 for(const k of ['seedHandles','searchKeywords','sourceHandlesToExclude'])need(arr(d[k]),k+' 문자열 배열');
 need(typeof d.feedEnabled==='boolean'&&d.searchEnabled===true,'승인된 검색은 항상 켜 둔다 (searchEnabled=true), feedEnabled 는 불리언');
 need(allowIncomplete||(arr(d.searchKeywords)&&d.searchKeywords.length>0),'검색 키워드 필요');
 need(Array.isArray(d.searchRegions)&&d.searchRegions.every(x=>str(x)&&/^[A-Z]{2}$/.test(x))&&new Set(d.searchRegions).size===d.searchRegions.length&&(allowIncomplete||d.searchRegions.length>0),'탐색 지역(searchRegions)은 대문자 두 글자 목록 (예: KR, US), 하나 이상');
 need(integer(d.recentDaysPreferred,1),'최근일 정수');
 const f=obj(d.feedPolicy)?d.feedPolicy:{};
 need(obj(d.feedPolicy),'discovery.feedPolicy 객체 필요');
 need(integer(f.feedSharePercent,0,100)&&integer(f.searchSharePercent,0,100)&&f.feedSharePercent+f.searchSharePercent===100,'피드:검색 비율 합계 100');
 if(d.feedEnabled===false)need(f.feedSharePercent===0,'피드를 끄면 피드 비율은 0');
 need(integer(f.fitSampleSize,10,100),'피드 적합 표본 수 10~100');
 need(integer(f.fitThresholdPercent,1,100)&&integer(f.fitMinFirstCutCandidates,0),'피드 적합 기준: 비율(%) 1~100, 표본 안 1차 통과 적합 후보 최소 수 0 이상');
 need(integer(f.trainingMinutes,0,60),'길들이기 시간(분) 0~60');
 need(num(f.skipWithinSeconds,1,5),'안 맞는 영상 넘기는 시간(초) 1~5');
 need(integer(f.openMinLikes,0),'피드에서 열어 볼 최소 좋아요 0 이상 정수');
 need(integer(f.sampleTargetMin,1)&&integer(f.sampleTargetMax,f.sampleTargetMin??1),'피드 표본 목표 범위');
need(integer(f.maxCycles,1,STANDARD.maxCyclesCap),'피드 바퀴 수(maxCycles)는 1~'+STANDARD.maxCyclesCap);
 need(integer(f.feedMinutes,1)&&integer(f.feedMinutesMax,f.feedMinutes??1)&&f.feedMinutesMax<=Math.round(f.feedMinutes*STANDARD.feedExtendFactor),'피드 탐색 시간: 기본값 이상, 최대는 기본의 1.5배까지');

 // ── 기둥별 예시. 칸이 없는 옛 설정은 경고만 한다
 if(d.pillarGuides!==undefined){
  const gs=Array.isArray(d.pillarGuides)?d.pillarGuides:[], pillarNames=Array.isArray(s.pillars)?s.pillars.map(p=>p?.name):[];
  need(Array.isArray(d.pillarGuides)&&gs.every(g=>obj(g)&&GUIDE_STATUS.includes(g.status)&&pillarNames.includes(g.pillar))&&new Set(gs.map(g=>g?.pillar)).size===gs.length,'기둥별 예시(pillarGuides)는 설정에 있는 기둥마다 하나, 상태는 '+GUIDE_STATUS.join('·'));
  const seen=new Set(), installed=b.firstRun?.registeredByThisInstall===true;
  for(const n of allowIncomplete?[]:pillarNames){
   const g=gs.find(x=>x?.pillar===n), at='기둥 "'+n+'" 예시: ';
   if(!g||g.status==='waiting'&&!installed&&!allowWaitingGuides){e.push(at+'사용자에게 예시 영상 링크 3~5개를 요청해야 함 (설치.md 3단계)');continue}
   if(g.status==='declined')need(iso(g.declinedAt),at+'예시 없이 하기로 한 시각(declinedAt) 필요');
   if(g.status!=='confirmed')continue;
   const ex=Array.isArray(g.examples)?g.examples:[];
   need(ex.length>=1&&ex.length<=10,at+'영상 1~10개 필요');
   for(const x of ex){
    const post=platform&&parsePostUrl(platform,x?.url??'');
    need(post&&!seen.has(post.id),at+'영상 주소가 틀렸거나 다른 예시와 겹침 — '+(x?.url??''));
    if(post)seen.add(post.id);
    need(str(x?.account)&&HANDLE.test(x.account)&&str(x?.topic)&&str(x?.why)&&[...x.why.trim()].length>=10,at+'영상마다 계정(account)·주제(topic)·사람들이 보는 이유(why, 10자 이상) 필요');
   }
   need(str(g.common)&&arr(g.find)&&g.find.length>0&&arr(g.avoid)&&iso(g.confirmedAt),at+'공통점(common)·찾을 것(find)·담지 않을 것(avoid)·사용자 확인 시각(confirmedAt) 필요');
  }
 }

 // ── 선별 기준
 for(const k of ['firstCutMinLikes','firstCutMinComments','missingViewsMinLikes'])need(integer(q[k],0),k+' 0 이상 정수');
 need(q.minViews===STANDARD.minViews&&q.minVsMedian===STANDARD.minVsMedian&&q.viewsRule===STANDARD.viewsRule,'조회수 기준은 키트 공통값: 조회수 200000 이상 또는 최근 약 12개 중앙값의 5배 이상 (viewsRule=either)');
 need(q.scoreMax===undefined||q.scoreMax===SCORE_MAX,'점수 만점(selection.scoreMax)은 '+SCORE_MAX);
 need(num(q.minScore,0,q.scoreMax===SCORE_MAX?SCORE_MAX:10),'최소 점수(selection.minScore)는 0~'+SCORE_MAX);
 need(integer(q.maxPerRun,1,STANDARD.maxPerRunCap),'회차 등록 상한은 1~'+STANDARD.maxPerRunCap);
 need(integer(q.goalMin,1)&&q.goalMin<=q.maxPerRun,'회차 목표는 1 이상, 등록 상한 이하');
 need(integer(q.searchRegistrationMax,0)&&q.searchRegistrationMax<=q.maxPerRun,'검색 경로 등록 상한은 회차 상한 이하');
 // 선택 칸: 기둥별 최소 등록 수, 한국 계정 등록 비율 상한
 if(q.perPillarMin!==undefined)need(integer(q.perPillarMin,1,5)&&Array.isArray(s.pillars)&&q.goalMin<=q.maxPerRun&&q.goalMin>=Math.min(q.maxPerRun,q.perPillarMin*s.pillars.length),'기둥별 최소 수(perPillarMin)는 1~5, 회차 목표는 기둥 수 × 기둥별 최소 수 이상');
 if(q.minChannelFit!==undefined)need(integer(q.minChannelFit,0,3),'계정 적합도 최저점(minChannelFit)은 0~3');
 if(q.koreanMaxSharePercent!==undefined)need(integer(q.koreanMaxSharePercent,0,100),'한국 계정 등록 비율 상한 0~100');
 need(q.onePerCreatorPerRun===true&&q.verifyFullVideoAndFinalCTA===true,'크리에이터당 1개/영상 끝까지 확인 필수');
 need(arr(q.exclusionRules),'제외 규칙 문자열 배열');
 filled(q.confirmedAt,iso,'선별 기준을 사용자가 확인한 시각 필요');

 // ── 한도
 need(integer(l.maxMinutes,1,STANDARD.maxMinutesCap),'회차 시간 상한은 1~'+STANDARD.maxMinutesCap+'분');
 for(const k of ['maxUniqueVideos','maxRounds','maxConsecutiveNoNew'])need(integer(l[k],1),k+' 양의 정수');
 need(integer(l.maxPaidAnalyses,0,STANDARD.maxPaidCap),'돈이 드는 호출 상한은 0~'+STANDARD.maxPaidCap+' (0 이면 등록·분석을 하지 않음)');
 need(integer(l.maxAnalyzeAttemptsPerVideo,1,STANDARD.maxAnalyzeAttemptsCap),'같은 영상에 거는 분석 횟수 상한은 1~'+STANDARD.maxAnalyzeAttemptsCap);
 need(integer(l.reserveMinutes,0,120),'검색·등록용으로 남겨 둘 시간(reserveMinutes) 0~120분');
 need(l.maxUniqueVideos>=f.sampleTargetMax*(integer(f.maxCycles,1)?f.maxCycles:1),'수집 상한(maxUniqueVideos)은 피드 표본 목표 × 바퀴 수 이상');
 need((d.feedEnabled===false?0:f.feedMinutesMax)+(r.dedicatedAccount===true?f.trainingMinutes:0)+(integer(l.reserveMinutes,0)?l.reserveMinutes:0)<=l.maxMinutes,'한 바퀴(길들이기 + 피드 최대 시간) + 남겨 둘 시간이 회차 시간 상한을 넘음');

 // ── 대시보드
 for(const k of ['fieldMap','duplicateCheck','registration','analysis','verification','firstRun'])need(obj(b[k]),'dashboard.'+k+' 객체 필요');
 need(['unverified','verified-existing'].includes(b.kind),'대시보드 연결 유형');
 need(['','standard-kit'].includes(b.preset),'dashboard.preset 은 빈 값 또는 standard-kit');
 // 대시보드가 카드에 저장하는 것: 콘텐츠 기둥(pillar), 레퍼런싱 포인트(point), 다섯 칸 채점(grades, 0.30.0 부터). 칸이 없으면 기둥과 포인트를 저장하는 것으로 본다
 if(b.cardLabels!==undefined)need(Array.isArray(b.cardLabels)&&new Set(b.cardLabels).size===b.cardLabels.length&&cardLabels(c).every(x=>CARD_LABELS.includes(x)),'dashboard.cardLabels 는 대시보드가 카드에 저장하는 것만(pillar, point, grades)');
 need(typeof b.ownerConfirmed==='boolean'&&typeof b.loginConfirmed==='boolean'&&typeof b.writeAdapterConfirmed==='boolean','대시보드 확인 표시 형식');
 filled(b.url,safeURL,'대시보드 주소 필요/인증정보 포함 금지');
 if(!allowIncomplete) {
   need(b.kind==='verified-existing'&&b.ownerConfirmed&&b.loginConfirmed&&b.writeAdapterConfirmed,'내 대시보드를 실제 사이트에서 확인해야 함 (연결 틀을 써도 마찬가지)');
   need(str(b.destinationMenu)&&str(b.destinationArea),'저장 메뉴/영역 확인 필요');
   need(str(b.fieldMap?.sourceUrl)&&str(b.fieldMap?.analysisResult),'원본/분석 결과 필드 필요');
   const dc=b.duplicateCheck;
   need(['ui-search','api-read','file-read'].includes(dc?.method)&&str(dc?.lookup)&&str(dc?.keyField)&&dc?.scopeConfirmed===true,'중복 조회 전체 범위 확인');
   const reg=b.registration;
   need(['ui-form','verified-api','local-file'].includes(reg?.method)&&str(reg?.target)&&reg?.mappingConfirmed===true,'쓰기 방식/매핑 확인');
   need(Array.isArray(reg?.requiredFields)&&reg.requiredFields.length>0&&reg.requiredFields.every(x=>obj(x)&&str(x.field)&&str(x.source)),'필수 필드 매핑 배열');
   need(Array.isArray(reg?.requiredFields)&&reg.requiredFields.some(x=>x?.field===b.fieldMap?.sourceUrl&&x?.source==='candidate.url'),'원본 주소 매핑 필요');
   need(['ui-action','verified-api','local-command','manual-input'].includes(b.analysis?.method)&&str(b.analysis?.target),'분석 방식 확인');
   need(['ui-card','api-read','file-read'].includes(b.verification?.method)&&str(b.verification?.target)&&b.verification?.duplicateExpected===1,'저장 후 재조회/유일 1건 확인');
   need(iso(b.checkedAt),'연결 확인 시각은 시간대 있는 ISO 날짜');
 }

 // ── 예약·운영
 filled(t.time,x=>typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x),'실행 시각 HH:MM');
 need(str(t.timeZone),'시간대 필요');
 try{new Intl.DateTimeFormat('en-US',{timeZone:t.timeZone}).format(new Date())}catch{e.push('IANA 시간대 오류')}
 need(typeof t.enabledAfterTest==='boolean','enabledAfterTest 불리언 필요');
 filled(o.packageRoot,x=>str(x)&&(path.isAbsolute(x)||path.win32.isAbsolute(x)),'패키지 폴더의 절대 경로 필요');
 filled(o.deviceLabel,str,'실행 기기 이름 필요');
 need(typeof o.nodeCommand==='string','operation.nodeCommand 문자열 필요 (이 PC에서 통한 node 실행 방법)');
 need(o.reportHubEnabled===false,'이 키트는 별도 결과 허브 전송을 하지 않음');
 if(requireReady||t.enabledAfterTest===true){
   need(!allowIncomplete,'견본 검사는 예약 준비 검사를 대신할 수 없음');
   need(t.enabledAfterTest===true,'실제 1건 등록 검증 뒤 켜는 표시 필요');
   const fr=b.firstRun;
   need(fr?.registeredByThisInstall===true&&fr?.analysisConfirmed===true&&fr?.uniqueCount===1,'이번 설치의 신규 등록/분석/유일 1건 증거 필요');
   need(safeURL(fr?.sourceUrl)&&str(fr?.cardId)&&iso(fr?.checkedAt),'첫 카드 원본 주소/ID/확인시각 필요');
   need(str(o.routineId),'저장된 멈춤 상태 예약 ID 필요');
 }
 function secrets(x) {
   if(Array.isArray(x)) return x.some(secrets);
   if(!obj(x)) return false;
   return Object.entries(x).some(([k,v])=>/^(?:api[_-]?key|password|token|cookie|secret|access[_-]?token|authorization|client[_-]?secret)$/i.test(k)||secrets(v));
 }
 need(!secrets(c),'설정에 인증정보 칸 금지');
 e.push(...validatePlan(c,{allowIncomplete}));
 return e;
}

// 예약을 돌리기 전에 꼭 있어야 하는 권장값. 없으면 기둥별 개수·포인트·채점 검사가 통째로 꺼진 채 돈다
export const presetErrors=c=>['perPillarMin','minChannelFit'].filter(k=>c?.selection?.[k]===undefined).map(k=>'옛 권장값 — selection.'+k+' 가 없음. node scripts/apply-preset.mjs 로 지금 권장값을 넣고 다시 검사한다');

// 오류는 아니지만 알려야 하는 것
export function configWarnings(c){
 const w=[];
 // 대시보드는 새 판인데 설정이 옛 값이면 기둥·채점이 조용히 빠진다
 if(isStandardKit(c)){
  const fields=(c.dashboard.registration?.requiredFields??[]).map(x=>x?.field), labels=cardLabels(c);
  if(!labels.includes('grades')||c.dashboard.cardLabels?.includes?.('factors')||[...labels,'run'].some(k=>!fields.includes(k)))w.push('카드에 저장하는 것이 대시보드와 안 맞을 수 있음 — 지금 저장: '+(labels.join('·')||'없음')+'. 로그인된 대시보드에서 확인해 node scripts/sync-dashboard.mjs 를 돌린다(docs/대시보드_연결_통합판.md 6절 3번)');
 }
 // 6.2.0 전의 설정: 지금 지시문(피드 한 바퀴 뒤 모자란 기둥부터 검색)과 회차 검사(피드 몫)가 서로 어긋난다
 if(Array.isArray(c?.account?.pillars)&&c.account.pillars.some(x=>str(x?.name))&&c.selection?.perPillarMin===undefined)w.push('옛 권장값 — 기둥마다 최소 개수(selection.perPillarMin)가 없음. node scripts/apply-preset.mjs 로 지금 권장값을 넣고 다시 검사한다');
 if(c?.discovery&&c.discovery.pillarGuides===undefined)w.push('기둥별 예시 없음 — 사용자에게 기둥마다 예시 영상 3~5개를 요청한다(설치.md 3단계). 받기 전에는 한 줄 설명만으로 찾는다');
 for(const g of guidesOf(c)){
  if(g?.status==='waiting')w.push('기둥 "'+g.pillar+'" 예시를 기다리는 중 — 사용자에게 예시 영상 3~5개를 요청한다');
  else if(g?.status==='confirmed'&&Array.isArray(g.examples)&&g.examples.length<3)w.push('기둥 "'+g.pillar+'" 예시가 '+g.examples.length+'개뿐 — 3~5개면 더 잘 찾는다');
 }
 if(c?.limits?.maxPaidAnalyses===0)w.push('limits.maxPaidAnalyses 가 0 — 돈이 드는 등록·분석을 하지 않으므로 한 건도 등록되지 않음');
 else if(Number.isInteger(c?.limits?.maxPaidAnalyses)&&Number.isInteger(c?.selection?.maxPerRun)&&c.limits.maxPaidAnalyses<c.selection.maxPerRun)w.push('limits.maxPaidAnalyses 가 회차 등록 상한보다 작음 — 상한까지 등록하지 못할 수 있음');
 if(c?.research?.dedicatedAccount!==true&&c?.research?.viewOnly?.declined===true)w.push('보기 전용 설치 — 길들이기를 못 해 추천 피드가 내 주제로 맞춰지지 않음');
 if(c?.discovery?.feedPolicy&&c?.limits&&Number.isInteger(c.discovery.feedPolicy.maxCycles)){const f=c.discovery.feedPolicy;const one=(c.research?.dedicatedAccount===true?f.trainingMinutes:0)+f.feedMinutes;if(one*f.maxCycles+(c.limits.reserveMinutes??0)>c.limits.maxMinutes)w.push('바퀴를 전부 기본 시간으로 돌아도 회차 시간 상한을 넘음 — 시간이 모자라면 바퀴를 덜 돌고 그 사실을 보고함');}
 return w;
}

if(isMain(import.meta.url)){
 try {
   const args=process.argv.slice(2);
   const idx=args.indexOf('--file');
   if(idx>=0&&(!args[idx+1]||args[idx+1].startsWith('--')))throw Error('--file 경로 필요');
   const example=args.includes('--example');
   const file=path.resolve(root,idx>=0?args[idx+1]:example?'config/account.example.json':'config/account.json');
   const c=JSON.parse((await fs.readFile(file,'utf8')).replace(/^﻿/,''));
   const ready=args.includes('--ready');
   const errors=validateConfig(c,{allowIncomplete:example,requireReady:ready});
   if(ready)errors.push(...presetErrors(c));
   if(!example)errors.push(...await validateEvidence(c,root));
   if(errors.length){console.error(errors.join('\n'));process.exitCode=1}
   else console.log(JSON.stringify({valid:true,example,readyChecked:ready,warnings:configWarnings(c),note:'구조 검사만 통과. 실제 사이트 확인은 따로 해야 함'},null,2));
 } catch(err){console.error(err.message);process.exitCode=1}
}
