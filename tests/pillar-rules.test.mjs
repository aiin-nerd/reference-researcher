// 6.2.0 규칙: 기둥별 최소 2개, 한국 계정 비율, 대시보드가 받는 것만 카드에 저장, 기둥 맞추기, 권장값 넣기
import test from 'node:test';
import assert from 'node:assert/strict';
import {readJSON,clone,makeConfig,makeGuides} from './helpers.mjs';
import {applyPreset,presetChanges} from '../scripts/apply-preset.mjs';
import {digest} from '../scripts/validate-evidence.mjs';
import {validateConfig,configWarnings,cardLabels,presetErrors} from '../scripts/validate-config.mjs';
import {validateRun,reportHead} from '../scripts/validate-run.mjs';
import {validateCandidate,candidateDigest} from '../scripts/validate-candidate.mjs';
import {syncPillars} from '../scripts/sync-pillars.mjs';

// 가짜 계정에 기둥 4개를 넣고 권장값(config/preset.json)을 적용한 설정
const base=await makeConfig('instagram',{dedicated:true});
const DESC={'집밥':'퇴근 후 15분 저녁','장보기':'일주일 장보기','가게 운영':'작은 가게를 꾸리며 배운 것','만드는 과정':'메뉴를 만드는 과정 비하인드'};
const plan=Object.entries(DESC).map(([pillar,topic],i)=>({id:'Q'+(i+1),pillar,topic,audienceProblem:topic,direction:topic,query:pillar,anchorTerms:[pillar],excludedTerms:[],positiveExample:topic,negativeExample:'이 설명에 맞지 않는 영상',basis:'confirmed-direction',evidenceRefs:[]}));
Object.assign(base.account,{topics:Object.values(DESC),pillars:Object.keys(DESC).map(name=>({name,targetPercent:25}))});
Object.assign(base.discovery,{pillarGuides:makeGuides('instagram',Object.keys(DESC)),searchPlan:plan,searchKeywords:plan.map(p=>p.query),planSHA256:digest(plan)});
Object.assign(base.selection,{koreanMaxSharePercent:50,exclusionRules:['해외에서만 파는 제품이 핵심인 영상은 제외한다.','영어 말장난 없이는 성립하지 않는 영상은 제외한다.','남을 깎아내리는 영상은 제외한다.']});
const cfg=applyPreset(base,await readJSON('config/preset.json'));
cfg.dashboard.labelsCheckedAt='2026-12-29T02:05:00+09:00'; // 회차를 시작하며 대시보드와 맞췄다
const names=cfg.account.pillars.map(p=>p.name);
const lineOf=n=>cfg.discovery.searchPlan.find(p=>p.pillar===n);
const item=(i,pillar,country='US')=>({videoId:'TESTVIDEO'+i,url:`https://www.instagram.com/reel/TESTVIDEO${i}/`,account:'creator.'+i,source:'search',queryId:lineOf(pillar).id,pillar,country,score:6,ratio:6,reason:'형식을 가져올 만함',analyzed:true,verified:true,labeled:true,isNew:true,grades:{visual:'하',line:'하',format:'하',structure:'하',topic:'하'},analyzeAttempts:1,cardNo:'R-9'+i});
const run=(reg,{hours=2,...x}={})=>({runId:'2026-12-29-run-1',date:'2026-12-29',platform:'instagram',status:'complete',startedAt:'2026-12-29T02:00:00+09:00',updatedAt:new Date(Date.parse('2026-12-29T02:00:00+09:00')+hours*3600e3).toISOString(),
 accountCheck:{expected:cfg.research.accountId,observed:cfg.research.accountId,ok:true},minutes:{training:20,feed:40,search:40,other:10},
 cycles:[{n:1,fitBefore:{sampled:30,fit:5,firstCutFit:1},trained:true,trainingMinutes:20,fitAfter:{sampled:30,fit:12,firstCutFit:3},refreshed:false,feedMinutes:40,seen:180,opened:10,feedPassed:0}],cyclesRun:1,feedStop:{reason:'max-cycles'},
 trainingActions:{like:10,'watch-to-end':12,'not-interested':0},feed:{seen:180,opened:10},search:{queriesRun:[],extraQueries:[],seen:200},funnel:{collected:380,firstCut:60,qcPass:reg.length},seenVideoIds:[],registered:reg,mix:{feed:0,search:reg.length},reinforcement:{watched:0,liked:0},paidCalls:reg.length,held:[],planChangeProposals:[],failures:[],nextActions:[],shortfallReason:reg.length<cfg.selection.goalMin?'가게 운영 영상 가운데 조회수 기준을 넘는 것이 적었어요.':'',lookFirst:reg[0]?.cardNo??'',...x});
const full=()=>names.flatMap((n,i)=>[item(i*2+1,n),item(i*2+2,n)]);
const check=w=>validateRun(w,cfg,{final:true});

test('기둥마다 2개씩 채운 회차는 통과한다',()=>assert.deepEqual(check(run(full())),[]));
test('한 기둥이 모자란데 시간이 남았으면 끝낼 수 없다',()=>{
 const reg=full().slice(0,7), pillarShortfall={[names[3]]:'메뉴 만드는 영상이 조회수 기준에 못 미쳤어요.'};
 assert.ok(check(run(reg,{pillarShortfall})).some(e=>e.includes('시간이 남음')));
 assert.deepEqual(check(run(reg,{pillarShortfall,hours:4.6})),[]);
 assert.ok(check(run(reg,{hours:4.6})).some(e=>e.includes('pillarShortfall')));
});
test('한국 계정은 회차 등록의 절반까지',()=>{
 const reg=full();reg.slice(0,4).forEach(x=>x.country='KR');
 assert.deepEqual(check(run(reg)),[]);
 reg[4].country='KR';
 assert.ok(check(run(reg)).some(e=>e.includes('한국 계정 등록 수')));
});
test('기둥·포인트 저장을 확인하지 않은 카드는 확인 완료가 아니다',()=>{
 const reg=full();delete reg[0].labeled;
 assert.ok(check(run(reg)).some(e=>e.includes('labeled')));
});
test('새로 만든 검색어는 기둥 이름과 함께 적는다',()=>{
 assert.deepEqual(check(run(full(),{search:{queriesRun:[],extraQueries:[{pillar:names[1],query:'small shop'}],seen:1}})),[]);
 assert.ok(check(run(full(),{search:{queriesRun:[],extraQueries:['small shop'],seen:1}})).length>0);
});

function candidate(){
 const p=lineOf(names[2]);
 const c={platform:'instagram',source:'search',region:'KR',country:'KR',videoId:'TESTVIDEO77',account:'bakery.owner',url:'https://www.instagram.com/reel/TESTVIDEO77/',views:900000,medianViews:50000,likes:9000,comments:300,score:6,scoreBreakdown:{channelFit:3,reproducible:1,viral:2,pillarGap:0},pillar:p.pillar,
  grades:{visual:'중',line:'상',format:'하',structure:'하',topic:'중'},point:'멘트 후킹: “새벽 4시에 빵 200개를 굽습니다.” → “[이른 시각]에 [많은 숫자]를 합니다” 숫자 두 개라 얼마나 바쁜지 그려져요.\n설명 없이 손만 보여 주는 점을 살려요.',
  qc:{opening:'가게 불을 켠다',middle:'반죽을 한다',ending:'첫 손님이 온다',ctaDestination:'없음'},
  fit:{strategyRevision:cfg.account.strategy.revision,topic:p.topic,audience:'만드는 과정이 궁금한 사람',pillar:p.pillar,direction:'과정을 보여 준다',exclusionsClear:true,decision:'accept',queryId:p.id,planSHA256:cfg.discovery.planSHA256,
   closestExample:{url:cfg.discovery.pillarGuides.find(g=>g.pillar===p.pillar).examples[0].url,sameReason:'새벽 준비를 그대로 보여 줘서 가게 주인의 하루가 궁금한 사람이 본다'}}};
 c.evidence={sourceUrl:c.url,observations:[{id:'a',section:'opening',locator:'0초',text:'새벽 네 시, 가게 불을 켠다'},{id:'b',section:'middle',locator:'10초',text:'반죽을 치대고 오븐에 넣는다'},{id:'c',section:'ending',locator:'25초',text:'첫 손님이 빵을 받아 간다'}]};
 const rules=[...new Set([...cfg.account.avoid,...cfg.account.strategy.doNotPursue,...cfg.selection.exclusionRules])];
 const seal=()=>{c.review={mode:'separate-pass',verdict:'accept',checkedAt:'2026-12-29T03:00:00+09:00',actualTopic:p.topic,audienceProblem:'과정이 궁금하다',directionReason:'만드는 현장을 보여 준다',counterargument:'우리 분야가 아니다',resolution:'형식을 가져온다',evidenceRefs:['a','b','c'],semanticFit:'가게 주인이 새벽부터 빵 굽는 모습을 말없이 보여 줘서 우리 주방 이야기로 그대로 옮길 수 있다',semanticFitRefs:['a','b'],exclusionChecks:rules.map(rule=>({rule,verdict:'clear',evidence:'프로필과 영상에서 확인'})),subjectSHA256:candidateDigest(c)};return c};
 return {c,seal};
}
test('다른 분야 한국 영상도 뜻이 맞는 이유를 적으면 검색 후보로 통과한다',()=>{
 const {seal}=candidate();const c=seal();
 assert.deepEqual(validateCandidate(c,cfg),[]);
 const none=clone(c);none.review.semanticFit='적합함';
 assert.ok(validateCandidate(none,cfg).some(e=>e.includes('의미 적합 설명')));
});
test('레퍼런싱 포인트가 3~4줄이 아니거나 나라가 없으면 등록하지 않는다',()=>{
 for(const change of [c=>{c.point='한 줄만'},c=>{delete c.point},c=>{delete c.country}]){
  const {c,seal}=candidate();change(c);seal();
  assert.ok(validateCandidate(c,cfg).length>0);
 }
});

test('계정 적합도 3점, 총점 6점 미만은 조회수가 높아도 등록하지 않는다',()=>{
 const low=candidate();Object.assign(low.c.scoreBreakdown,{channelFit:2,reproducible:2});low.seal();
 assert.ok(validateCandidate(low.c,cfg).some(e=>e.includes('계정 적합도 미달')));
 const five=candidate();five.c.scoreBreakdown.reproducible=0;five.c.score=5;five.seal();
 assert.ok(validateCandidate(five.c,cfg).some(e=>e.includes('선별 점수 미달')));
});
test('권장값을 넣은 설정이 검사를 통과한다',()=>{assert.deepEqual(validateConfig(cfg),[]);assert.equal(cfg.selection.goalMin,8);assert.equal(cfg.limits.maxMinutes,300)});
test('제외 기준마다 걸리는지 확인하지 않으면 등록하지 않는다',()=>{
 for(const word of ['해외에서만','말장난','깎아내리는']){
  const {seal}=candidate();const c=seal();
  const x=c.review.exclusionChecks.find(e=>e.rule.includes(word));assert.ok(x,word);
  x.verdict='violation';
  assert.ok(validateCandidate(c,cfg).some(e=>e.includes('제외 기준')));
 }
});

test('기둥 동기화: 추가, 삭제, 같은 이름 되살리기',()=>{
 const now=names.map(name=>({name,desc:lineOf(name).topic}));
 assert.equal(syncPillars(cfg,{pillars:now}).changed,false);
 const wide=syncPillars(cfg,{pillars:now.map((p,i)=>i?p:{...p,desc:'더 넓은 설명'}),newQueries:{[names[0]]:['새 검색어',lineOf(names[0]).query]}});
 assert.deepEqual(wide.described,[names[0]]);
 assert.ok(wide.config.discovery.searchPlan.filter(p=>p.pillar===names[0]).every(p=>p.topic==='더 넓은 설명'));
 assert.equal(wide.config.discovery.searchPlan.length,cfg.discovery.searchPlan.length+1);
 assert.deepEqual(wide.config.discovery.searchPlan.filter(p=>p.pillar!==names[0]),cfg.discovery.searchPlan.filter(p=>p.pillar!==names[0]));
 assert.deepEqual(validateConfig(wide.config),[]);
 const gone=syncPillars(cfg,{pillars:now.slice(0,3)});
 assert.deepEqual(gone.removed,[names[3]]);
 assert.ok(gone.config.discovery.searchPlan.every(p=>p.pillar!==names[3]));
 assert.equal(gone.config.selection.goalMin,6);
 assert.deepEqual(validateConfig(gone.config),[]);
 const back=syncPillars(gone.config,{pillars:now});
 assert.deepEqual(back.config.discovery.searchPlan.filter(p=>p.pillar===names[3]),cfg.discovery.searchPlan.filter(p=>p.pillar===names[3]));
 const plus=[...now,{name:'주말 나들이',desc:'주말에 다녀온 곳을 짧게 보여 주는 영상'}];
 assert.throws(()=>syncPillars(cfg,{pillars:plus}),/newQueries/);
 const more=syncPillars(cfg,{pillars:plus,newQueries:{'주말 나들이':['weekend trip','주말 브이로그','day trip','근교 나들이']}});
 assert.deepEqual(more.added,['주말 나들이']);
 assert.equal(more.config.selection.goalMin,10);
 assert.deepEqual(validateConfig(more.config,{allowWaitingGuides:true}),[]);
 assert.throws(()=>syncPillars(cfg,{pillars:[...now,{name:'설명 없음'}],newQueries:{'설명 없음':['a','b','c','d']}}),/설명/);
});

// ── 대시보드마다 카드에 저장하는 것이 다르다(dashboard.cardLabels) ──
const withLabels=v=>{const c=clone(cfg);if(v===undefined)delete c.dashboard.cardLabels;else c.dashboard.cardLabels=v;return c};
test('cardLabels: 칸이 없으면 둘 다, 있으면 적힌 것만, 틀린 값은 설정 검사에서 걸린다',()=>{
 assert.deepEqual(cardLabels(withLabels(undefined)),['pillar','point']);
 assert.deepEqual(cardLabels(withLabels(['point'])),['point']);
 for(const v of [undefined,['pillar','point'],['point'],[]])assert.deepEqual(validateConfig(withLabels(v)),[]);
 for(const v of ['point',['기둥'],['point','point'],{point:true}])assert.ok(validateConfig(withLabels(v)).some(e=>e.includes('cardLabels')),JSON.stringify(v));
});
test('다섯 칸 채점: 모두 상·중·하, 상인 칸마다 포인트에 줄이 있어야 한다. 상이 없어도 되고, 받지 않는 대시보드면 없어도 된다(6.5.0)',()=>{
 const run=(change,labels)=>{const x=candidate();change(x.c);x.seal();return validateCandidate(x.c,labels?withLabels(labels):cfg)};
 const on=['pillar','point','grades'], G=o=>({visual:'하',line:'하',format:'하',structure:'하',topic:'하',...o});
 assert.deepEqual(run(()=>{},on),[]);
 assert.deepEqual(run(c=>{c.grades=G();c.point='가져올 점: 짧게 끝나요.'},on),[]);
 for(const bad of [undefined,[],['line'],{line:'상'},G({line:'최상'}),G({etc:'상'})])assert.ok(run(c=>{if(bad)c.grades=bad;else delete c.grades},on).some(e=>e.includes('다섯 칸')),JSON.stringify(bad));
 assert.deepEqual(validateConfig(withLabels(['pillar','point','factors'])),[]);
 assert.deepEqual(cardLabels(withLabels(['pillar','point','factors'])),['pillar','point']);
 assert.ok(run(c=>{c.grades=G({line:'상',topic:'상'})},on).some(e=>e.includes('칸 이름')));
 assert.deepEqual(run(c=>{delete c.grades},['pillar','point']),[]);
 const fmt=line=>run(c=>{c.grades=G({format:'상'});c.point=line+''},on);
 assert.deepEqual(fmt('형식: 소문 직접 검증. 소문 보여 주기 → 똑같이 따라 하기 → 사실인지 판정하기. 답이 끝에 나와서 끝까지 보게 돼요.'),[]);
 for(const bad of ['소문을 직접 재 보고 숫자는 끝에 알려 줘요.','소문 보여 주기 → 판정하기. 답이 끝에 나와요.','소문 보여 주기 → 따라 하기 → 판정하기'])assert.ok(fmt('형식: 소문 직접 검증. '+bad).some(e=>e.includes('포맷 이름')),bad);
 const part=(k,line)=>run(c=>{c.grades=G({[k]:'상'});c.point=line+''},on);
 assert.deepEqual(part('visual','시각 후킹: 건드리면 반응하는 화면. 누르자 넘어져서 진짜처럼 보여요. 결과물을 손으로 건드려요.'),[]);
 assert.ok(part('visual','시각 후킹: 손으로 화면을 건드려요.').some(e=>e.includes('장치 이름')));
 for(const bad of ['숫자로 열어요.','“문장만 있어요.” 궁금해요.','“문장.” → “빈칸이 없는 템플릿” 궁금해요.'])assert.ok(part('line','멘트 후킹: '+bad).some(e=>e.includes('빈칸 템플릿')),bad);
 assert.ok(fmt('형식: 소문을 직접 재 보고 진짜 숫자는 맨 끝에 가서야 알려 주는 영상이에요').some(e=>e.includes('포맷 이름')));
});
test('기둥을 끈 대시보드(point 만): 포인트 저장 확인은 필요하고, 기둥 맞추기는 하지 않는다',()=>{
 const c=withLabels(['point']), reg=full();
 assert.deepEqual(validateRun(run(reg),c,{final:true}),[]);
 delete reg[0].labeled;
 const e=validateRun(run(reg),c,{final:true});
 assert.ok(e.some(x=>x.includes('레퍼런싱 포인트')&&!x.includes('콘텐츠 기둥')));
 assert.throws(()=>syncPillars(c,{pillars:[{name:'견본 기둥',desc:'견본'}]}),/콘텐츠 기둥을 쓰지 않는 대시보드/);
 const x=candidate();delete x.c.point;
 assert.ok(validateCandidate(x.seal(),c).some(m=>m.includes('레퍼런싱 포인트')));
});
test('기둥도 포인트도 저장하지 않는 대시보드([]): 저장 확인과 포인트를 요구하지 않는다. 기둥별 개수는 그대로 지킨다',()=>{
 const c=withLabels([]), reg=full();
 for(const x of reg)delete x.labeled;
 assert.deepEqual(validateRun(run(reg),c,{final:true}),[]);
 assert.ok(validateRun(run(reg.slice(0,7),{pillarShortfall:{[names[3]]:'메뉴 만드는 영상이 조회수 기준에 못 미쳤어요.'}}),c,{final:true}).some(e=>e.includes('시간이 남음')));
 const none=candidate();delete none.c.point;
 assert.deepEqual(validateCandidate(none.seal(),c),[]);
 const short=candidate();short.c.point='한 줄만';
 assert.ok(validateCandidate(short.seal(),c).some(m=>m.includes('레퍼런싱 포인트')));
});
test('한국 계정 0%는 한 개도 담지 않는다. 0이 아니면 등록이 적은 날에도 한 개는 담을 수 있다',()=>{
 const zero=clone(cfg);zero.selection.koreanMaxSharePercent=0;
 const reg=full();assert.deepEqual(validateRun(run(reg),zero,{final:true}),[]);
 reg[0].country='KR';
 assert.ok(validateRun(run(reg),zero,{final:true}).some(e=>e.includes('한국 계정 등록 수(1개)')));
 const one=[item(1,names[0],'KR')], pillarShortfall=Object.fromEntries(names.map(n=>[n,'조회수 기준을 넘는 영상이 적었어요.']));
 assert.ok(!check(run(one,{pillarShortfall,hours:4.6})).some(e=>e.includes('한국 계정')));
});

// ── 기둥별 예시(discovery.pillarGuides, 6.4.0) ──
const withGuides=change=>{const c=clone(cfg);change(c.discovery.pillarGuides,c);return c};
test('예시 칸이 없는 옛 설정은 경고만, 칸이 있으면 기둥마다 예시를 요청해야 통과한다',()=>{
 const old=clone(cfg);delete old.discovery.pillarGuides;
 assert.deepEqual(validateConfig(old),[]);
 assert.ok(configWarnings(old).some(w=>w.startsWith('기둥별 예시 없음')));
 for(const change of [(g,c)=>{c.discovery.pillarGuides=[]},g=>{g.pop()},g=>{g[0]={pillar:g[0].pillar,status:'waiting',examples:[]}}])
  assert.ok(validateConfig(withGuides(change)).some(e=>e.includes('예시 영상 링크 3~5개를 요청')));
});
test('예시 없이 하기로 한 기둥은 그 시각이 있어야 하고, 3개가 안 되면 경고만 한다',()=>{
 const no=withGuides(g=>{g[0]={pillar:g[0].pillar,status:'declined',examples:[]}});
 assert.ok(validateConfig(no).some(e=>e.includes('declinedAt')));
 no.discovery.pillarGuides[0].declinedAt='2026-12-30T09:00:00+09:00';
 assert.deepEqual(validateConfig(no),[]);
 const two=withGuides(g=>{g[0].examples.pop()});
 assert.deepEqual(validateConfig(two),[]);
 assert.ok(configWarnings(two).some(w=>w.includes('2개뿐')));
});
test('틀린 주소, 두 기둥에 겹친 영상, 이유 없는 예시, 빠진 기준은 실패한다',()=>{
 for(const change of [g=>{g[0].examples[0].url='https://example.com/x'},g=>{g[1].examples[0].url=g[0].examples[0].url},g=>{g[0].examples[0].why='좋음'},g=>{g[0].common=''},g=>{g[0].find=[]},g=>{delete g[0].confirmedAt},g=>{g[0].pillar='없는 기둥'}])
  assert.ok(validateConfig(withGuides(change)).length>0);
});
test('후보는 같은 기둥 예시와 견준 이유가 있어야 하고, 예시 영상 자체는 담지 않는다',()=>{
 const mine=candidate().c.pillar, other=cfg.discovery.pillarGuides.find(g=>g.pillar!==mine).examples[0].url, own=cfg.discovery.pillarGuides.find(g=>g.pillar===mine);
 const errs=change=>{const x=candidate();change(x.c);return validateCandidate(x.seal(),cfg)};
 assert.deepEqual(errs(()=>{}),[]);
 for(const change of [c=>{delete c.fit.closestExample},c=>{c.fit.closestExample.url=other},c=>{c.fit.closestExample.sameReason='비슷함'},c=>{c.fit.closestExample.sameReason=own.examples[0].why}])
  assert.ok(errs(change).some(e=>e.includes('closestExample')));
 const same=clone(cfg);same.discovery.pillarGuides[0].examples[0].url=candidate().c.url;
 assert.ok(validateCandidate(candidate().seal(),same).some(e=>e.includes('예시 영상은 새 후보가 아님')));
});
test('새 기둥은 예시를 기다리고, 지웠다 되살린 기둥은 예시가 돌아온다. 이미 돌던 설치는 기다리는 동안에도 돈다',()=>{
 const now=names.map(name=>({name,desc:lineOf(name).topic})), plus=[...now,{name:'주말 나들이',desc:'주말에 다녀온 곳을 짧게 보여 주는 영상'}];
 const more=syncPillars(cfg,{pillars:plus,newQueries:{'주말 나들이':['weekend trip','주말 브이로그','day trip','근교 나들이']}}).config;
 assert.equal(more.discovery.pillarGuides.at(-1).status,'waiting');
 assert.ok(validateConfig(more).length>0);
 more.dashboard.firstRun.registeredByThisInstall=true;
 assert.deepEqual(validateConfig(more),[]);
 assert.ok(configWarnings(more).some(w=>w.includes('기다리는 중')));
 const gone=syncPillars(cfg,{pillars:now.slice(0,3)}).config;
 assert.equal(gone.discovery.pillarGuides.length,3);
 assert.deepEqual(syncPillars(gone,{pillars:now}).config.discovery.pillarGuides,cfg.discovery.pillarGuides);
});

// ── 이미 쓰던 설정을 새 판으로 올릴 때 ──
test('옛 설정은 경고로 알리고, 권장값을 넣으면 사라진다. 바뀐 칸을 보여 준다',async()=>{
 const old=await makeConfig('instagram',{dedicated:true});old.selection.minScore=7;delete old.selection.scoreMax;
 assert.deepEqual(validateConfig(old),[]);
 assert.ok(configWarnings(old).some(w=>w.startsWith('옛 권장값')));
 const next=applyPreset(old,await readJSON('config/preset.json'));
 assert.ok(!configWarnings(next).some(w=>w.startsWith('옛 권장값')));
 const changed=Object.fromEntries(presetChanges(old,next).map(x=>[x.field,[x.from,x.to]]));
 assert.deepEqual(changed['selection.minScore'],[7,6]);assert.deepEqual(changed['selection.scoreMax'],[null,8]);
 assert.deepEqual(changed['selection.perPillarMin'],[null,2]);
 assert.deepEqual(changed['discovery.feedPolicy.feedSharePercent'],[70,0]);
 assert.deepEqual(changed['limits.maxMinutes'],[240,300]);
 assert.equal(changed['selection.maxPerRun'],undefined);
 assert.deepEqual(presetChanges(next,applyPreset(next,await readJSON('config/preset.json'))),[]);
});

// ── 6.12.0: 점수가 10점 만점에서 8점 만점으로 바뀌었다 ──
test('권장값을 다시 넣지 않은 옛 설정(10점 만점, 8점 이상)도 같은 기준인 6점으로 본다',()=>{
 const old=structuredClone(cfg);old.selection.minScore=8;delete old.selection.scoreMax;
 assert.deepEqual(validateConfig(old),[]);
 const six=candidate();six.seal();assert.deepEqual(validateCandidate(six.c,old),[]);
 const five=candidate();five.c.scoreBreakdown.reproducible=0;five.c.score=5;five.seal();
 assert.ok(validateCandidate(five.c,old).some(e=>e.includes('선별 점수 미달')));
});

// ── 6.11.0: 빠뜨려도 지나가던 것을 막는다 ──
const G0={visual:'하',line:'하',format:'하',structure:'하',topic:'하'};
const bad=(w,c,re,opts={})=>{const e=validateRun(w,c,{final:true,...opts});assert.ok(e.some(x=>re.test(x)),re+' 없음: '+e.join(' | '))};
test('대시보드와 맞추지 않은 회차는 끝낼 수 없다 (기둥·채점이 빈 채로 담기던 원인)',()=>{
 for(const at of [undefined,'2026-12-28T03:00:00+09:00']){const c=clone(cfg);c.dashboard.preset='standard-kit';if(at)c.dashboard.labelsCheckedAt=at;else delete c.dashboard.labelsCheckedAt;bad(run(full()),c,/sync-dashboard/)}
});
test('NEW 확인, 채점 기록, 네 컷 결과가 없으면 끝낼 수 없다',()=>{
 const c=clone(cfg);c.dashboard.preset='standard-kit';c.dashboard.cardLabels=['pillar','point','grades'];
 const reg=()=>full().map(x=>({...x,grades:{...G0}}));
 assert.deepEqual(validateRun(run(reg()),c,{final:true}),[]);
 const one=(o)=>{const r=reg();Object.assign(r[0],o);return run(r)};
 bad(one({isNew:undefined}),c,/isNew/);assert.deepEqual(validateRun(one({isNew:'대시보드가 0.28.0 이라 표시가 없음'}),c,{final:true}),[]);
 bad(one({grades:undefined}),c,/grades/);bad(one({grades:{visual:'상'}}),c,/grades/);
 bad(one({grades:{...G0,visual:'상'}}),c,/네 컷/);assert.deepEqual(validateRun(one({grades:{...G0,visual:'상'},shots:'ok'}),c,{final:true}),[]);
});
test('분석이 안 끝난 카드와 뒤늦게 뺀 카드는 기둥 수와 보고의 개수에 세지 않는다',()=>{
 const reg=full();Object.assign(reg[0],{analyzed:false,verified:false});
 const w=run(reg,{hours:4.6,status:'partial',cause:'영상 분석이 한 건 끝나지 않았어요.',nextActions:['지금 하실 일은 없어요.'],shortfallReason:'한 건은 분석이 아직이에요.'});
 bad(w,cfg,/분석과 재조회까지 끝난 카드만/);
 assert.deepEqual(validateRun({...w,pillarShortfall:{[names[0]]:'분석이 한 건 끝나지 않았어요.'}},cfg,{final:true}),[]);
 assert.match(reportHead(w,cfg)[1],/8개 중 7개만/);
 const late=full();late[0].excludedAfter='대본을 보니 해외에서만 파는 제품이 핵심이다';
 bad(run(late,{hours:4.6,shortfallReason:'한 건을 뒤늦게 뺐어요.'}),cfg,/pillarShortfall/);
});
test('후보 파일이 없거나 기록과 다른 등록은 막는다',()=>{
 const reg=full(), none=Object.fromEntries(reg.map(x=>[x.videoId,null]));
 bad(run(reg),cfg,/후보 검사를 거치지 않은 등록/,{candidates:none});
 const {c,seal}=candidate();seal();assert.deepEqual(validateCandidate(c,cfg),[]);
 const it={...item(77,names[2],'KR'),account:c.account,url:c.url,videoId:c.videoId,queryId:c.fit.queryId,grades:c.grades};
 const tell=(o,x=c)=>validateRun(run([{...it,...o}]),cfg,{final:true,candidates:{[c.videoId]:x}}).filter(e=>e.startsWith('등록 '));
 assert.deepEqual(tell({}),[]);assert.ok(tell({score:7}).some(e=>/점수·기둥/.test(e)));assert.ok(tell({grades:{...G0}}).some(e=>/채점이 후보/.test(e)));assert.ok(tell({},{...c,score:5}).some(e=>/후보 검사/.test(e)));
});
test('권장값이 없는 옛 설정은 예약 준비 검사에서 막는다. 등록 칸에 회차 이름이 없으면 알린다',()=>{
 assert.deepEqual(presetErrors(cfg),[]);const c=clone(cfg);delete c.selection.perPillarMin;assert.match(presetErrors(c)[0],/apply-preset/);
 const k=clone(cfg);k.dashboard.preset='standard-kit';k.dashboard.cardLabels=['pillar','point','grades'];
 k.dashboard.registration.requiredFields=['url','pillar','point','grades'].map(field=>({field,source:'candidate.'+field}));
 const told=x=>configWarnings(x).some(w=>w.includes('sync-dashboard.mjs'));assert.equal(told(k),true);
 k.dashboard.registration.requiredFields.push({field:'run',source:'runId'});assert.equal(told(k),false);
});
