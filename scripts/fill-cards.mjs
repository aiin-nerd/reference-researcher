// 이미 담긴 카드의 빈칸(콘텐츠 기둥·레퍼런싱 포인트·다섯 칸 채점)을 채울 수 있게 뽑고, 쓴 답을 검사한다. 사이트에는 아무것도 쓰지 않는다.
//   node scripts/fill-cards.mjs --list --cards <json> [--size 20]            빈칸이 있는 카드를 한 묶음 보여 준다
//   node scripts/fill-cards.mjs --check --cards <json> --file <answers.json>  답을 검사하고 대시보드에 보낼 내용을 만든다
// <cards> 는 GET /api/discoveries?scs=<영상ID,…> 의 답(배열). <answers> 는 [{"shortcode","pillar","noPillarReason","point","grades"}]
// 이미 적힌 칸은 절대 덮지 않는다. 계정 주인이 정답을 알려 준 카드의 채점도 건드리지 않는다.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {cardLabels,guidesOf} from './validate-config.mjs';
import {labelErrors} from './validate-candidate.mjs';
import {isMain} from './platform.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const text=x=>typeof x==='string'&&x.trim().length>0;
const cut=(x,n)=>{const s=typeof x==='string'?x:x?JSON.stringify(x):'';return s.length>n?s.slice(0,n)+'…':s};

// 기둥마다 무엇을 담는지 — 한 줄 설명과, 예시에서 읽은 기준이 있으면 그것도
const pillarsOf=config=>config.account.pillars.map(({name})=>{const g=guidesOf(config).find(x=>x.pillar===name);return {name,desc:config.discovery.searchPlan.find(p=>p.pillar===name)?.direction??'',...(g?.status==='confirmed'?{common:g.common,find:g.find,avoid:g.avoid}:{})}});
// 그 카드에서 비어 있는 칸. noPillar = 어느 기둥에도 안 맞아 미분류로 두기로 한 영상
export function needsOf(card,config,noPillar={}){
 if(!card||card.status!=='analyzed'||card.hidden===true)return [];
 const names=config.account.pillars.map(p=>p.name);
 return cardLabels(config).filter(k=>k==='pillar'?!text(card.pillar)&&noPillar[card.shortcode]?.pillars!==names.join('|'):k==='grades'?!card.grades&&!card.taught:!text(card.point));
}
export function listMissing(cards,config,{size=20,noPillar={}}={}){
 const rows=cards.map(card=>({card,need:needsOf(card,config,noPillar)})).filter(x=>x.need.length);
 const counts=Object.fromEntries(cardLabels(config).map(k=>[k,rows.filter(x=>x.need.includes(k)).length]));
 return {cards:cards.length,missing:rows.length,counts,account:{brief:config.account.channelBrief,audience:config.account.audience},pillars:pillarsOf(config),batch:rows.slice(0,size).map(({card:c,need})=>{const a=c.analysis??{};return {shortcode:c.shortcode,need,account:c.source_handle,views:c.views,topic:cut(a.주제,120),topicNote:cut(a.주제풀이,200),firstLine:cut(a.후킹번역||a.후킹대사,260),...(a.후킹번역&&a.후킹대사?{firstLineOriginal:cut(a.후킹대사,260)}:{}),firstScene:cut(a.후킹첫장면,200),structure:cut(a.대본구조?.뼈대??a.대본구조,600),hookNote:cut(a.후킹,300),goodPoints:cut(a.좋은점,600),caption:cut(c.caption,300),transcript:cut(c.transcript,3000),...(c.grades?{grades:c.grades}:{})}})};
}
// 답 → 대시보드에 보낼 내용. 비어 있던 칸만 담는다
export function checkAnswers(answers,cards,config,{noPillar={}}={}){
 const errors=[], items=[], skipped={}, names=config.account.pillars.map(p=>p.name), seen=new Set();
 if(!Array.isArray(answers)||!answers.length||answers.length>100)return {errors:['답은 1~100개'],items,skipped};
 for(const x of answers){
  const id=String(x?.shortcode??''), card=cards.find(c=>c.shortcode===id), bad=m=>errors.push(id+': '+m);
  if(!card||seen.has(id)){bad(card?'같은 카드가 두 번 있음':'받아 온 카드에 없는 영상');continue}
  seen.add(id);
  const need=needsOf(card,config,noPillar), out={shortcode:id};
  if(!need.length){bad('비어 있는 칸이 없는 카드');continue}
  if(need.includes('pillar')){
   if(names.includes(x.pillar))out.pillar=x.pillar;
   else if(x.pillar===null&&text(x.noPillarReason))skipped[id]={pillars:names.join('|'),reason:x.noPillarReason.trim()};
   else bad('기둥은 설정의 이름 그대로 적거나, 어디에도 안 맞으면 pillar 를 null 로 두고 까닭(noPillarReason)을 적는다');
  }
  const grades=need.includes('grades')?x.grades:card.grades;
  const miss=labelErrors({point:need.includes('point')?x.point:undefined,grades},{needPoint:need.includes('point'),needGrades:need.includes('grades')});
  miss.forEach(bad);
  if(!miss.length){if(need.includes('point'))out.point=x.point;if(need.includes('grades'))out.grades=x.grades}
  if(Object.keys(out).length>1)items.push(out);
 }
 return {errors,items,skipped};
}

if(isMain(import.meta.url)){
 try{
  const args=process.argv.slice(2), val=k=>{const i=args.indexOf(k);return i>=0?args[i+1]:undefined};
  const json=async f=>JSON.parse((await fs.readFile(path.resolve(root,f),'utf8')).replace(/^\uFEFF/,''));
  if(!val('--cards'))throw Error('--cards 경로 필요');
  const config=await json('config/account.json'), cards=await json(val('--cards')), memo=path.join(root,'logs/no-pillar.json');
  if(!Array.isArray(cards)||cards.some(c=>!c||!('status' in c)||!('analysis' in c)||!('grades' in c)))throw Error('cards 에는 GET /api/discoveries?scs= 의 답(배열)을 그대로 넣는다. grades 칸이 없으면 대시보드가 0.30.0 보다 낮다');
  let noPillar={};try{noPillar=JSON.parse(await fs.readFile(memo,'utf8'))}catch{}
  if(args.includes('--list'))console.log(JSON.stringify(listMissing(cards,config,{size:Number(val('--size'))||20,noPillar}),null,1));
  else if(args.includes('--check')){
   if(!val('--file'))throw Error('--file 경로 필요');
   const r=checkAnswers(await json(val('--file')),cards,config,{noPillar});
   if(r.errors.length){console.error(r.errors.join('\n'));process.exitCode=1}
   else{
    if(Object.keys(r.skipped).length){await fs.mkdir(path.dirname(memo),{recursive:true});await fs.writeFile(memo,JSON.stringify({...noPillar,...r.skipped},null,1)+'\n')}
    console.log(JSON.stringify({valid:true,body:r.items.length?{action:'labels',items:r.items}:null},null,1));
   }
  }else throw Error('--list 또는 --check 가운데 하나');
 }catch(e){console.error(e.message);process.exitCode=1}
}
