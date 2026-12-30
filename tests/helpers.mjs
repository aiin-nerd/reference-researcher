// 시험용 가짜 설정·후보·회차 기록을 만든다. 실제 계정·주소는 쓰지 않는다.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {digest} from '../scripts/validate-evidence.mjs';
import {candidateDigest} from '../scripts/validate-candidate.mjs';

export const KIT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const readJSON=async rel=>JSON.parse(await fs.readFile(path.join(KIT,rel),'utf8'));
export const clone=x=>JSON.parse(JSON.stringify(x));
const T='2026-11-20T09:00:00+09:00';
const ME='my.sample.account', RESEARCH='research.sample.only';
const postUrl=(platform,i)=>platform==='tiktok'?`https://www.tiktok.com/@${ME}/video/73000000000000000${String(i).padStart(2,'0')}`:`https://www.instagram.com/reel/SAMPLEPOST${String(i).padStart(2,'0')}/`;
const profileUrl=platform=>platform==='tiktok'?`https://www.tiktok.com/@${ME}`:`https://www.instagram.com/${ME}/`;

export function makePlan(){
  return [
    {id:'Q1',pillar:'집밥',topic:'퇴근 후 15분 저녁',audienceProblem:'퇴근하고 요리할 힘이 없다',direction:'재료 세 가지로 끝내는 저녁',query:'15분 저녁 집밥',anchorTerms:['집밥','저녁'],excludedTerms:['다이어트 보조제'],positiveExample:'재료 세 가지 볶음밥',negativeExample:'고급 식당 방문기',basis:'observed',evidenceRefs:['P01']},
    {id:'Q2',pillar:'장보기',topic:'일주일 장보기',audienceProblem:'장을 봐도 남기고 버린다',direction:'일주일 식단에 맞춘 장보기',query:'일주일 장보기 목록',anchorTerms:['장보기'],excludedTerms:[],positiveExample:'3만 원 장보기',negativeExample:'명품 하울',basis:'confirmed-direction',evidenceRefs:[]}
  ];
}

// 기둥마다 확인받은 예시 3개. 영상 ID가 기둥끼리 겹치지 않게 만든다.
export function makeGuides(platform,pillars){
  const url=(p,i)=>platform==='tiktok'?`https://www.tiktok.com/@guide.creator/video/74000000000000${String(p).padStart(2,'0')}${String(i).padStart(2,'0')}`:`https://www.instagram.com/reel/GUIDE${String(p).padStart(2,'0')}X${i}/`;
  return pillars.map((pillar,p)=>({pillar,status:'confirmed',confirmedAt:T,examples:[1,2,3].map(i=>({url:url(p,i),account:'guide.creator',topic:pillar+' 예시 '+i,why:'오늘 바로 따라 해 볼 수 있어서 본다'})),common:'오늘 바로 따라 할 수 있다',find:['바로 따라 하는 영상'],avoid:['구경만 하는 영상']}));
}

// 모든 칸이 채워진 설정. dedicated=true 면 탐색 전용 계정 + 길들이기 켬.
export async function makeConfig(platform='instagram',{dedicated=false,ready=false}={}){
  const c=await readJSON('config/account.example.json');
  const urls=Array.from({length:30},(_,i)=>postUrl(platform,i+1));
  c.platform=platform;
  Object.assign(c.account,{targetHandle:ME,channelBrief:'퇴근 후 간단 집밥',audience:'요리 초보 직장인',topics:['퇴근 후 15분 저녁','일주일 장보기'],pillars:[{name:'집밥',targetPercent:70},{name:'장보기',targetPercent:30}],avoid:['술안주'],profileConfirmed:true});
  Object.assign(c.account.strategy,{goal:'저장 수 늘리기',desiredDirection:'재료 적은 집밥',keep:['짧은 조리 과정'],change:[],doNotPursue:['먹방'],successSignals:['저장 수'],confirmedAt:T,revision:'S1'});
  Object.assign(c.account.accountAnalysis,{status:'complete',accountHandle:ME,profileUrl:profileUrl(platform),checkedAt:T,observedPostUrls:urls,sampleSize:30,reportSHA256:'0'.repeat(64),observationsSHA256:'0'.repeat(64)});
  Object.assign(c.research,{accountId:dedicated?RESEARCH:ME,dedicatedAccount:dedicated,confirmedAt:dedicated?T:'',trainingActions:dedicated?['like','watch-to-end','not-interested']:[],reinforceAfterRegistration:dedicated,viewOnly:dedicated?{declined:false,declinedAt:'',ratioWarningShown:false}:{declined:true,declinedAt:T,ratioWarningShown:true}});
  Object.assign(c.research.measured,{loginCheck:'이 PC에서 잰 로그인 확인 방법',videoDetail:'이 PC에서 잰 영상 정보 읽는 방법',subtitles:platform==='tiktok'?'이 PC에서 잰 자막 읽는 방법':'',profileGrid:'이 PC에서 잰 프로필 조회수 읽는 방법',notInterested:dedicated?'이 PC에서 잰 관심 없음 누르는 방법':'',measuredAt:T});
  const plan=makePlan();
  Object.assign(c.discovery,{searchRegions:['KR','US'],searchPlan:plan,searchKeywords:plan.map(p=>p.query),planConfirmedAt:T,planSHA256:digest(plan)});
  c.discovery.pillarGuides=makeGuides(platform,c.account.pillars.map(p=>p.name));
  if(platform==='tiktok'){c.discovery.feedPolicy.openMinLikes=10000;c.selection.firstCutMinLikes=10000}
  c.selection.confirmedAt=T;
  Object.assign(c.dashboard,{kind:'verified-existing',url:'https://dashboard.example.invalid',destinationMenu:'레퍼런스',destinationArea:'레퍼런스 목록',ownerConfirmed:true,loginConfirmed:true,writeAdapterConfirmed:true,checkedAt:T,
    fieldMap:{cardId:'cardNo',sourceUrl:'url',sourceHandle:'source_handle',analysisResult:'analysis',discoveryPath:'note',status:'status'},
    duplicateCheck:{method:'ui-search',lookup:'목록 검색',keyField:'videoId',scopeConfirmed:true},
    registration:{method:'ui-form',target:'추가 버튼',requiredFields:[{field:'url',source:'candidate.url'}],mappingConfirmed:true},
    analysis:{method:'ui-action',target:'분석 버튼'},verification:{method:'ui-card',target:'카드 상세',duplicateExpected:1}});
  Object.assign(c.schedule,{time:'07:00'});
  Object.assign(c.operation,{packageRoot:path.join(os.tmpdir(),'reference-researcher-sample'),deviceLabel:'sample-pc',nodeCommand:'node'});
  for(const k of ['supabase','vercel'])Object.assign(c.integrations[k],{status:'not-required',checkedAt:T,evidence:'대시보드 화면으로 충분'});
  if(ready){
    c.schedule.enabledAfterTest=true;c.operation.routineId='routine-sample-1';
    Object.assign(c.dashboard.firstRun,{sourceUrl:candidateUrl(platform),cardId:'R-001',checkedAt:T,registeredByThisInstall:true,analysisConfirmed:true,uniqueCount:1});
  }
  return c;
}

// 설정과 맞물리는 분석 파일을 임시 폴더에 만들고 해시를 설정에 적는다.
export async function makeEvidenceRoot(c){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'ref-researcher-test-'));
  await fs.mkdir(path.join(root,'analysis'));
  const base=Date.parse('2026-11-19T00:00:00Z');
  const posts=c.account.accountAnalysis.observedPostUrls.map((u,i)=>({id:'P'+String(i+1).padStart(2,'0'),dashboardCardId:'M-'+(i+1),sourceUrl:u,publishedAt:new Date(base-i*86400e3).toISOString(),observedAt:T,status:'published',topic:'퇴근 후 15분 저녁',script:'재료 세 가지로 볶음밥을 만든다',contentSource:'dashboard-script'}));
  const surface=url=>({status:'observed',url,checkedAt:T,notes:'직접 확인'});
  const surfaces={profile:surface(c.account.accountAnalysis.profileUrl),pinned:surface(c.account.accountAnalysis.profileUrl)};
  surfaces[c.platform==='instagram'?'highlights':'playlists']=surface(c.account.accountAnalysis.profileUrl);
  const obs=JSON.stringify({platform:c.platform,accountHandle:c.account.targetHandle,dashboardUrl:c.dashboard.url,strategyRevision:c.account.strategy.revision,checkedAt:T,posts,surfaces},null,2);
  const report=`# 계정 분석\n대상: ${c.account.targetHandle}\n전략 버전: ${c.account.strategy.revision}\n`;
  await fs.writeFile(path.join(root,'analysis/account-observations.json'),obs);
  await fs.writeFile(path.join(root,'analysis/account-profile.md'),report);
  c.account.accountAnalysis.observationsSHA256=digest(Buffer.from(obs));
  c.account.accountAnalysis.reportSHA256=digest(Buffer.from(report));
  return root;
}
export const sealed=async(platform,opts)=>{const c=await makeConfig(platform,opts);const root=await makeEvidenceRoot(c);return {c,root}};

export function candidateUrl(platform,id){
  return platform==='tiktok'?`https://www.tiktok.com/@example.creator/video/${id??'7300000000000000999'}`:`https://www.instagram.com/reel/${id??'EXAMPLE1234'}/`;
}
// 검사를 통과하는 후보. source 는 'feed' 또는 'search'. 고친 뒤에는 review() 로 검토 해시를 다시 찍는다.
export function makeCandidate(c,source='search',over={}){
  const platform=c.platform, plan=c.discovery.searchPlan[0];
  const videoId=platform==='tiktok'?'7300000000000000999':'EXAMPLE1234';
  const url=candidateUrl(platform,videoId);
  const feed=source==='feed';
  const cand={runId:'2026-11-20-run-1',platform,source,videoId,account:'example.creator',url,postedAt:T,views:240000,medianViews:40000,likes:12000,comments:800,caption:'퇴근 후 한 그릇',
    score:8,scoreBreakdown:{channelFit:3,reproducible:2,viral:2,format:1,pillarGap:0},pillar:plan.pillar,
    qc:{opening:'빈 냉장고를 연다',middle:'재료 세 가지를 볶는다',ending:'한 그릇을 식탁에 놓는다',ctaDestination:'댓글로 재료 목록 안내'},
    fit:{strategyRevision:c.account.strategy.revision,topic:plan.topic,audience:'퇴근 후 요리할 힘이 없는 직장인',pillar:plan.pillar,direction:'재료 적은 집밥 방향과 같다',exclusionsClear:true,adaptation:'내 계정의 냉장고 털이 편으로 바꾼다',decision:'accept',queryId:plan.id,planSHA256:c.discovery.planSHA256,
      closestExample:{url:c.discovery.pillarGuides?.find(g=>g.pillar===plan.pillar)?.examples[0]?.url??'',sameReason:'재료 세 가지라 보는 사람이 오늘 저녁에 그대로 만들어 볼 수 있다'}},
    evidence:{sourceUrl:url,observations:feed?[
      {id:'o1',section:'opening',locator:'0:00-0:03',text:'빈 냉장고를 열고 한숨을 쉰다'},
      {id:'o2',section:'middle',locator:'0:04-0:20',text:'달걀과 밥, 대파만 넣고 한 팬에 볶는다'},
      {id:'o3',section:'ending',locator:'0:21-0:27',text:'한 그릇을 식탁에 놓고 재료는 댓글에 있다고 말한다'}
    ]:[
      {id:'o1',section:'opening',locator:'0:00-0:03',text:'퇴근하고 저녁 뭐 먹지 하고 묻는다'},
      {id:'o2',section:'middle',locator:'0:04-0:20',text:'재료 세 가지로 집밥 볶음밥을 만든다'},
      {id:'o3',section:'ending',locator:'0:21-0:27',text:'재료 목록은 댓글에 있다고 말한다'}
    ]},
    ...over};
  return review(cand,c,{feed});
}
// 별도 검토를 붙인다(검토 해시 포함).
export function review(cand,c,{feed=cand.source==='feed',extra={}}={}){
  const plan=c.discovery.searchPlan.find(p=>p.id===cand.fit.queryId)??c.discovery.searchPlan[0];
  const rules=[...new Set([...c.account.avoid,...c.account.strategy.doNotPursue,...c.selection.exclusionRules,...plan.excludedTerms])];
  delete cand.review;
  cand.review={mode:'separate-pass',verdict:'accept',subjectSHA256:candidateDigest(cand),checkedAt:T,actualTopic:plan.topic,audienceProblem:'퇴근 후 요리할 힘이 없다',directionReason:'재료가 적은 한 끼라 방향과 맞다',counterargument:'그냥 먹방일 수 있다',resolution:'중간 구간에서 조리 과정을 끝까지 보여 준다',evidenceRefs:['o1','o2','o3'],
    ...(feed?{semanticFit:'달걀·밥·대파만으로 한 팬에 끝내는 과정을 보여 줘서, 퇴근 뒤 힘이 없는 사람이 15분 안에 한 끼를 해결한다는 계획 줄과 뜻이 같다',semanticFitRefs:['o2']}:{}),
    exclusionChecks:rules.map(rule=>({rule,verdict:'clear',evidence:'시작·중간·끝 어디에도 없음'})),...extra};
  return cand;
}

// 바퀴 기록 하나. n = 몇 번째 바퀴.
export function makeCycle(c,n,over={}){
  const dedicated=c.research.dedicatedAccount===true, train=dedicated;
  return {n,fitBefore:{sampled:30,fit:9,firstCutFit:0},trained:train,trainingSkippedReason:train?'':'탐색 전용 계정이 아니라서 보기만 함',trainingMinutes:train?20:0,fitAfter:train?{sampled:30,fit:16,firstCutFit:2}:null,refreshed:n>1,feedMinutes:50,seen:180,opened:24,feedPassed:8,...over};
}
// 회차 진행 파일. feed·search = 등록 수, cycles = 돈 바퀴 수.
export function makeRun(c,{feed=7,search=3,status='complete',cycles=1,stop='feed-share-met'}={}){
  const dedicated=c.research.dedicatedAccount===true;
  const item=(i,source)=>{const id=c.platform==='tiktok'?'73000000000000001'+String(i).padStart(2,'0'):'RUNSAMPLE'+String(i).padStart(2,'0');return {cardNo:'R-'+String(i+1).padStart(3,'0'),videoId:id,account:'creator'+i,url:c.platform==='tiktok'?`https://www.tiktok.com/@creator${i}/video/${id}`:`https://www.instagram.com/reel/${id}/`,source,queryId:'Q1',pillar:'집밥',score:8,ratio:6.2,reason:'재료 세 가지 구성을 그대로 빌릴 수 있다',analyzed:true,verified:true,analyzeAttempts:1}};
  const registered=[...Array.from({length:feed},(_,i)=>item(i,'feed')),...Array.from({length:search},(_,i)=>item(feed+i,'search'))];
  return {runId:'2026-11-20-run-1',date:'2026-11-20',platform:c.platform,status,startedAt:T,updatedAt:T,resumedCount:0,stage:'report',
    accountCheck:{expected:c.research.accountId,observed:c.research.accountId,ok:true},
    minutes:{training:dedicated?20*cycles:0,feed:50*cycles,search:20,other:5},
    cycles:Array.from({length:cycles},(_,i)=>makeCycle(c,i+1)),cyclesRun:cycles,feedStop:{reason:stop,note:''},
    trainingActions:{like:dedicated?12:0,'watch-to-end':dedicated?12:0,'not-interested':dedicated?8:0},
    feed:{seen:180*cycles,opened:24*cycles},search:{queriesRun:['Q1','Q2'],seen:40},
    funnel:{collected:64,firstCut:30,qcPass:Math.max(registered.length,14)},
    seenVideoIds:[],candidates:[],registered,mix:{feed,search},ratioShortfallReason:'',viewOnlyNotice:dedicated?'':'전용 계정을 쓰지 않아 추천 피드를 내 주제로 길들이지 못합니다',
    reinforcement:{watched:dedicated?registered.length:0,liked:dedicated?registered.length:0},
    paidCalls:registered.length,held:[],planChangeProposals:[],failures:[],nextActions:[],
    shortfallReason:registered.length<c.selection.goalMin?'기준을 통과한 영상이 부족했다':'',lookFirst:registered[0]?.cardNo??''};
}
