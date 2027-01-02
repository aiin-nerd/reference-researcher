import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import {fileURLToPath} from 'node:url';
const js=fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../helpers/researcher.js'),'utf8');
function ro(){const g={Intl,Date,JSON,Math,Map,Set,WeakMap,WeakSet,BigInt,tabs:[],console};g.globalThis=g;vm.createContext(g);vm.runInContext(js,g);const R=g.RO;
 Object.assign(R,{C:{account:{handle:'me'},goalPerPillar:2,schedule:{timeZone:'Asia/Seoul'},excludeHandles:['no.one']},N:{minLikes:3000,minComments:500,minViews:200000},S:{pool:{},shown:[],added:[],grids:{},watched:{},queries:{}},M:{blocked:{},invalid:{},rejected:{}},known:new Set(),disc:[],cn:{},pillars:[{name:'집밥'},{name:'장보기'}],pillarsOn:true});return R}
const same=(a,b)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b);
const full={pillar:'집밥',grades:{visual:'하',line:'상',format:'중',structure:'하',topic:'상'},point:'멘트 후킹: 가\n주제: 나'};

test('숫자와 평소 조회수를 읽는다',()=>{const R=ro();same(['186.5만','1,234','12.3K','2.1M','3천','글자',''].map(R.num),[1865000,1234,12300,2100000,3000,null,null]);assert.equal(R.median([5,1,null,3]),3);assert.equal(R.median([1,2,3,4]),2.5);assert.equal(R.median([]),null)});
test('검색 응답에서 릴스만 모은다',()=>{const R=ro();
 const n=(code,o)=>({code,like_count:5000,comment_count:10,product_type:'clips',user:{username:'a'},caption:{text:'가\n나'},taken_at:1798761600,...o});
 R.ingest('for (;;);'+JSON.stringify({d:[{media:n('AAAAAAAAAAA',{})},{media:n('BBBBBBBBBBB',{product_type:'feed',media_type:1})}]})+'\n깨진 줄 "like_count"',{q:'검색',p:'집밥'});
 same(Object.keys(R.S.pool),['AAAAAAAAAAA']);assert.equal(R.S.pool.AAAAAAAAAAA.t,'가 나');assert.equal(R.S.pool.AAAAAAAAAAA.p,'집밥')});
test('이미 있거나 뺀 것, 내 영상은 후보에 안 나오고 한 번 본 것은 다시 안 나온다',()=>{const R=ro();
 const p=(h,l,c=0)=>({h,l,c,q:'q',p:'집밥'});Object.assign(R.S.pool,{ok1:p('a',9000),ok2:p('b',10,600),low:p('c',100),mine:p('me',9000),ex:p('no.one',9000),had:p('d',9000),rej:p('e',9000),blk:p('f',9000)});R.known.add('had');R.M.rejected.rej={};R.M.blocked.blk='x';
 const t=R.pass('집밥');assert.match(t,/^2개/);assert.ok(t.includes('ok1')&&t.includes('ok2'));assert.match(R.pass('집밥'),/^0개/)});
test('기둥·요소·포인트가 빠지면 잡는다',()=>{const R=ro();same(R.missing(full),[]);
 assert.equal(R.missing({...full,pillar:'없는 기둥'}).length,1);assert.equal(R.missing({...full,grades:{...full.grades,topic:undefined}}).length,1);assert.ok(R.missing({...full,point:'멘트 후킹: 가'}).some(x=>x.includes('주제')));assert.ok(R.missing({...full,point:''}).length);assert.ok(R.missing({...full,grades:null}).length);
 R.pillarsOn=false;same(R.missing({...full,pillar:null}),[])});
test('빠진 칸이 있으면 대시보드에 보내지 않는다',async()=>{const R=ro();R.get=R.post=()=>{throw Error('보내면 안 됨')};const r=await R.add({...full,code:'x',note:'가'.repeat(301)});assert.equal(r.ok,false);assert.equal(r.fix.length,1);
 const s=await R.add({...full,code:'x',note:'가',point:full.point+'\n내 계정에서는: 다'});assert.equal(s.ok,false);assert.match(s.fix.join(),/쓰지 않는 줄/);same(R.missing({...full,point:full.point+'\n내 계정에서는: 다'}),[])});
test('담은 카드 검사는 빠진 카드만 돌려준다',async()=>{const R=ro(), card={...full,status:'analyzed',analysis:{주제:'가'},origin:'keyword'};
 const db={a:card,b:{...card,pillar:null},c:{...card,status:'collected',analysis:null}};R.get=async p=>db[p.split('=')[1]]??null;
 same((await R.check(['a','b','c','d'])).map(x=>x.code),['b','c','d'])});
test('오늘 담고 분석이 끝난 것만 기둥별로 센다',()=>{const R=ro(), now=new Date().toISOString(), d=(shortcode,pillar,o={})=>({shortcode,pillar,origin:'keyword',status:'analyzed',collected_at:now,source_handle:'h'+shortcode,...o});
 R.disc=[d('1','집밥'),d('2','집밥'),d('3','장보기'),d('4','장보기',{status:'collected'}),d('5','장보기',{origin:'manual'}),d('6','장보기',{collected_at:'2020-01-01T00:00:00Z'}),d('7','장보기')];R.M.invalid['7']='x';
 const c=R.count();same(c.byPillar,{집밥:2,장보기:1});same(c.short,[{name:'장보기',need:1}]);same(c.notAnalyzed,['4'])});
