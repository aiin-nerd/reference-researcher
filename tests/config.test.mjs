import test from 'node:test'; import assert from 'node:assert/strict';
import {validateConfig} from '../scripts/validate-config.mjs'; import {migrate} from '../scripts/migrate-config.mjs';
import {v6,v7} from './fixtures.mjs';

test('채운 설정은 통과하고, 예시가 없거나 뺄 것을 안 골랐으면 알려만 준다',()=>{
 assert.deepEqual(validateConfig(v7()),{errors:[],warnings:[]});
 const c=v7();c.exclude=null;c.pillars[0].examples=[];const r=validateConfig(c);assert.equal(r.errors.length,0);assert.equal(r.warnings.length,2);
 c.pillars[0].declined=true;assert.equal(validateConfig(c).warnings.length,1);
});
test('빠진 칸과 겹친 예시를 잡는다',()=>{
 for(const f of [c=>c.pillars=[],c=>c.pillars[0].why='',c=>c.pillars[0].queries=[],c=>c.exclude=['N9'],c=>c.platform='tiktok',c=>c.dashboard.url='',c=>c.account.about='',c=>c.research.account='@a b',c=>c.pillars.push({...c.pillars[0],name:'장보기'})]){const c=v7();f(c);assert.ok(validateConfig(c).errors.length)}
 assert.match(validateConfig(v6()).errors[0],/after-update/);
});
test('6판 답을 모두 옮기고, 옮긴 설정이 바로 통과한다',()=>{
 const c=migrate(v6()), r=validateConfig(c);assert.deepEqual(r.errors,[]);
 assert.equal(c.account.handle,'my.sample');assert.equal(c.research.account,'research.sample');assert.equal(c.schedule.time,'04:30');assert.equal(c.operation.routineId,'r1');
 assert.deepEqual(c.pillars.map(p=>p.name),['집밥','장보기']);
 assert.deepEqual(c.pillars[0],{name:'집밥',one:'재료 세 가지로 끝내는 저녁',why:'오늘 바로 따라 하고 싶어서',mind:'',find:['세 가지 재료'],avoid:['구경만 하는 영상','식당 방문기'],queries:['15분 저녁','easy dinner'],examples:[{code:'GUIDE01X001',handle:'a.cook',what:'볶음밥. 쉬워 보여서'}]});
 assert.deepEqual(c.seedHandles,['a.cook']);assert.deepEqual(c.excludeHandles,['b.cook']);assert.equal(c.numbers.minLikes,1000);assert.equal(c.numbers.minComments,undefined);
 assert.deepEqual(c.excludeMore,['다이어트 보조제','술안주','한국 계정 영상은 이번 회차에 담는 것의 50%까지만']);assert.equal(c.exclude,null);
 assert.equal(r.warnings.filter(x=>x.includes('검색어가 2개뿐')).length,2);
 assert.ok(r.warnings.some(x=>x.includes('장보기'))&&r.warnings.some(x=>x.includes('N1~N7')));
 assert.equal(migrate(c),c);assert.throws(()=>migrate({schemaVersion:5}));
});
