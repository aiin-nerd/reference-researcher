// 6판 설정을 7판으로 옮긴다. 사용자가 이미 준 답(계정, 기둥, 예시, 기준, 검색어, 시각, 빼기로 한 것)은 모두 가져온다.
// 인스타그램 주소에서 영상 ID
const parse6=u=>(String(u??'').match(/instagram\.com\/(?:[\w.]+\/)?(?:reels?|p)\/([\w-]{5,40})/)||[])[1]??null;
const text=x=>typeof x==='string'&&x.trim().length>0, uniq=a=>[...new Set(a)];
// 이 판을 쓸 수 없는 설정이면 까닭을 돌려준다
export const staysOn6=o=>o?.platform==='tiktok'?'틱톡으로 쓰는 중':null;

export function migrate(o){
 if(o?.schemaVersion===7)return o;
 if(o?.schemaVersion!==6)throw Error('6판 설정만 옮길 수 있다. 더 옛 설정이면 설치.md 를 처음부터 따른다');
 const d=o.discovery??{}, s=o.selection??{}, guides=d.pillarGuides??[], plan=d.searchPlan??[], numbers={};
 if(Number.isFinite(s.firstCutMinLikes)&&s.firstCutMinLikes!==3000)numbers.minLikes=s.firstCutMinLikes;
 if(Number.isFinite(s.firstCutMinComments)&&s.firstCutMinComments!==500)numbers.minComments=s.firstCutMinComments;
 const more=uniq([...(s.exclusionRules??[]),...(o.account?.avoid??[])].filter(text));
 if(s.koreanMaxSharePercent===0)more.push('한국 계정 영상');
 else if(Number.isFinite(s.koreanMaxSharePercent)&&s.koreanMaxSharePercent<100)more.push('한국 계정 영상은 이번 회차에 담는 것의 '+s.koreanMaxSharePercent+'%까지만');
 const korea=(d.searchRegions??[]).length===1&&d.searchRegions[0]==='KR';
 return {schemaVersion:7,installationMarker:'reference-research/v1',platform:'instagram',
  account:{handle:o.account.targetHandle,about:uniq([o.account.channelBrief,o.account.audience&&'보는 사람: '+o.account.audience].filter(text)).join(' ')},
  research:{account:o.research?.accountId||o.account.targetHandle},
  dashboard:{url:o.dashboard.url}, goalPerPillar:Number.isInteger(s.perPillarMin)?s.perPillarMin:2,
  languages:korea?['한국어']:['한국어','영어','스페인어','포르투갈어'],
  seedHandles:d.seedHandles??[], excludeHandles:d.sourceHandlesToExclude??[], exclude:null, excludeMore:more, ...(Object.keys(numbers).length?{numbers}:{}),
  pillars:(o.account.pillars??[]).map(({name})=>{
   const g=guides.find(x=>x.pillar===name), rows=plan.filter(x=>x.pillar===name), desc=rows.map(x=>x.direction).find(text)??name;
   const avoid=uniq([...(g?.avoid??[]),...rows.map(x=>x.negativeExample).filter(x=>text(x)&&x!=='이 설명에 맞지 않는 영상')]);
   return {name,one:desc,why:g?.common||desc,mind:'',find:g?.find?.length?g.find:[desc],avoid,queries:uniq(rows.map(x=>x.query).filter(text)),
    examples:(g?.examples??[]).map(x=>({code:parse6(x.url),handle:x.account??'',what:[x.topic,x.why].filter(text).join('. ')||name})).filter(x=>x.code),
    ...(g?.status==='declined'?{declined:true}:{})};
  }),
  schedule:{time:o.schedule?.time??'',timeZone:o.schedule?.timeZone||'Asia/Seoul'},
  operation:{packageRoot:o.operation?.packageRoot??'',nodeCommand:o.operation?.nodeCommand||'node',routineId:o.operation?.routineId??''}};
}
