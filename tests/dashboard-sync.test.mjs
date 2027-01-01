// 대시보드에 맞추기(sync-dashboard)와 이미 담긴 카드 채우기(fill-cards). 인터넷에 접속하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {clone,makeConfig} from './helpers.mjs';
import {syncDashboard} from '../scripts/sync-dashboard.mjs';
import {checkAnswers,listMissing} from '../scripts/fill-cards.mjs';
import {configWarnings,validateConfig} from '../scripts/validate-config.mjs';

const base=await makeConfig('instagram',{dedicated:true,ready:true});
base.dashboard.preset='standard-kit';
const withLabels=(v,fields=[])=>{const c=clone(base);if(v===undefined)delete c.dashboard.cardLabels;else c.dashboard.cardLabels=v;c.dashboard.registration.requiredFields.push(...fields);return c};
const CARD={shortcode:'AAAAAAAAAA1',status:'analyzed',hidden:false,pillar:null,point:null,grades:null,factors:[],taught:null,analysis:{주제:'견본'}};
const KIT={version:'0.33.2',modules:{pillars:true}};
const stale=c=>configWarnings(c).some(w=>w.includes('sync-dashboard.mjs'));
const G=o=>({visual:'하',line:'하',format:'하',structure:'하',topic:'하',...o});
const POINT='가져올 점: 짧게 끝나요.\n내 계정에서는: 냉장고 문을 여는 장면으로 시작해요.';

test('옛 설정(6.2~6.4 모양)도 새 대시보드에 맞춰진다: 기둥·포인트·채점이 모두 들어가고 factors 는 사라진다',()=>{
 for(const old of [undefined,[],['pillar','point'],['point'],['pillar','point','factors']]){
  const c=withLabels(old,[{field:'factors',source:'candidate.factors'},{field:'pillar',source:'candidate.pillar'}]);
  assert.equal(stale(c),true,JSON.stringify(old));
  const r=syncDashboard(c,{kit:KIT,card:CARD});
  assert.deepEqual(r.after,['pillar','point','grades'],JSON.stringify(old));
  assert.deepEqual(r.config.dashboard.registration.requiredFields.map(x=>x.field),['url','pillar','point','grades','run']);
  assert.match(r.config.dashboard.registration.target,/pillar, point, grades, run/);
  assert.deepEqual(validateConfig(r.config),[]);
  assert.equal(stale(r.config),false);
  assert.equal(syncDashboard(r.config,{kit:KIT,card:CARD}).changed,false,'두 번 돌려도 같다');
 }
});
test('대시보드가 못 받는 것은 넣지 않고 까닭을 말한다',()=>{
 const {grades,...v25}=CARD;
 const a=syncDashboard(withLabels(['pillar','point']),{kit:{version:'0.25.0',modules:{pillars:true}},card:v25});
 assert.deepEqual(a.after,['pillar','point']);assert.match(a.notSaved[0],/0\.30\.0 이상/);
 const off=syncDashboard(withLabels(['pillar','point']),{kit:{version:'0.33.2',modules:{pillars:false}},card:CARD});
 assert.deepEqual(off.after,['point','grades']);assert.match(off.notSaved[0],/꺼져/);
 assert.deepEqual(syncDashboard(withLabels(),{kit:{version:'0.13.1',modules:{pillars:true}},card:null}).after,[]);
 assert.deepEqual(syncDashboard(withLabels(),{kit:KIT,card:null}).after,['pillar','point','grades']);
});
test('모르면 짐작하지 않는다: 목록의 카드, 빈 답, 통합판이 아닌 대시보드',()=>{
 assert.throws(()=>syncDashboard(withLabels(),{kit:KIT,card:{shortcode:'A',status:'analyzed',pillar:null}}),/sc=/);
 assert.throws(()=>syncDashboard(withLabels(),{kit:{},card:null}),/알 수 없음/);
 const c=withLabels();c.dashboard.preset='';assert.throws(()=>syncDashboard(c,{kit:KIT,card:CARD}),/통합판/);
});

const full=syncDashboard(withLabels(),{kit:KIT,card:CARD}).config;
const cards=[CARD,
 {...CARD,shortcode:'BBBBBBBBBB2',pillar:'집밥',point:POINT,grades:G()},
 {...CARD,shortcode:'CCCCCCCCCC3',pillar:'집밥',grades:G({topic:'상'}),taught:'좁은 소재'},
 {...CARD,shortcode:'DDDDDDDDDD4',status:'collected'},
 {...CARD,shortcode:'EEEEEEEEEE5',hidden:true}];
test('빈칸이 있는 카드만 고른다. 분석 전·숨김·다 찬 카드는 빼고, 빈칸 이름을 알려 준다',()=>{
 const r=listMissing(cards,full);
 assert.deepEqual(r.batch.map(x=>[x.shortcode,x.need]),[['AAAAAAAAAA1',['pillar','point','grades']],['CCCCCCCCCC3',['point']]]);
 assert.deepEqual([r.missing,r.counts],[2,{pillar:1,point:2,grades:1}]);
});
test('답은 빈칸만 담고, 적혀 있던 기둥과 정답 채점은 보내지 않는다',()=>{
 const r=checkAnswers([{shortcode:'AAAAAAAAAA1',pillar:'장보기',point:POINT,grades:G()},{shortcode:'CCCCCCCCCC3',pillar:'장보기',grades:G(),point:'주제: 좁은 소재예요.\n내 계정에서는: 냉장고를 열어요.'}],cards,full);
 assert.deepEqual(r.errors,[]);
 assert.deepEqual(r.items,[{shortcode:'AAAAAAAAAA1',pillar:'장보기',point:POINT,grades:G()},{shortcode:'CCCCCCCCCC3',point:'주제: 좁은 소재예요.\n내 계정에서는: 냉장고를 열어요.'}]);
});
test('틀린 답은 막는다: 없는 기둥, 까닭 없는 미분류, 상인 칸의 줄 빠짐, 모르는 영상',()=>{
 const one=x=>checkAnswers([{shortcode:'AAAAAAAAAA1',pillar:'집밥',point:POINT,grades:G(),...x}],cards,full).errors;
 assert.deepEqual(one({}),[]);
 for(const x of [{pillar:'없는 기둥'},{pillar:null},{grades:G({topic:'상'})},{grades:{topic:'상'}},{point:'한 줄'},{point:'가져올 점: 짧아요.\n조심할 점: 협찬이에요.'},{point:'주제: 좁아요.\n내 계정에서는: 해 봐요.'},{shortcode:'ZZZZZZZZZZ9'},{shortcode:'BBBBBBBBBB2'}])assert.ok(one(x).length,JSON.stringify(x));
});
test('어느 기둥에도 안 맞는 영상은 미분류로 두고 다시 묻지 않는다. 기둥이 바뀌면 다시 묻는다',()=>{
 const r=checkAnswers([{shortcode:'AAAAAAAAAA1',pillar:null,noPillarReason:'여행 영상이다',point:POINT,grades:G()}],cards,full);
 assert.deepEqual(r.errors,[]);assert.equal('pillar' in r.items[0],false);assert.equal(r.skipped.AAAAAAAAAA1.reason,'여행 영상이다');
 const done=[{...CARD,point:POINT,grades:G()}];
 assert.equal(listMissing(done,full,{noPillar:r.skipped}).missing,0);
 const c=clone(full);c.account.pillars.push({name:'여행',targetPercent:0});
 assert.equal(listMissing(done,c,{noPillar:r.skipped}).missing,1);
});
