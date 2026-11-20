// 플랫폼(인스타그램·틱톡)마다 다른 주소 모양과 이름을 한 곳에 모은다. Node 표준 기능만 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const PLATFORMS=['instagram','tiktok'];
export const NAMES={instagram:'인스타그램',tiktok:'틱톡'};
export const HANDLE=/^[a-z0-9._]{1,30}$/i;
// 내 계정을 볼 때 꼭 확인하는 곳. 틱톡에는 하이라이트가 없어 재생목록(playlists)을 본다.
export const SURFACES={instagram:['profile','highlights','pinned'],tiktok:['profile','playlists','pinned']};
const HOSTS={instagram:['instagram.com','www.instagram.com'],tiktok:['tiktok.com','www.tiktok.com']};

const clean=u=>u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash;
const parts=u=>decodeURIComponent(u.pathname).split('/').filter(Boolean);

// 그 플랫폼의 주소가 맞는지(https, 로그인 정보·물음표·샵 없음)
export function isPlatformUrl(platform,url){
  try{const u=new URL(url);return clean(u)&&(HOSTS[platform]??[]).includes(u.hostname)}catch{return false}
}
// 프로필 주소가 그 아이디의 것인지
export function profileUrlMatches(platform,url,handle){
  if(!isPlatformUrl(platform,url)||typeof handle!=='string')return false;
  const p=parts(new URL(url));
  if(p.length!==1)return false;
  const got=platform==='tiktok'?(p[0].startsWith('@')?p[0].slice(1):''):p[0];
  return got.toLowerCase()===handle.toLowerCase();
}
// 게시물 주소 → {id, handle, kind}. 아니면 null.
//   인스타그램: https://www.instagram.com/reel/<id>/ 또는 /p/<id>/
//   틱톡:       https://www.tiktok.com/@<아이디>/video/<숫자> 또는 /photo/<숫자>
export function parsePostUrl(platform,url){
  if(!isPlatformUrl(platform,url))return null;
  const p=parts(new URL(url));
  if(platform==='instagram'){
    if(p.length===2&&['reel','p'].includes(p[0])&&/^[A-Za-z0-9_-]{5,40}$/.test(p[1]))return {id:p[1],handle:null,kind:p[0]==='reel'?'video':'post'};
    return null;
  }
  if(platform==='tiktok'){
    if(p.length===3&&p[0].startsWith('@')&&HANDLE.test(p[0].slice(1))&&['video','photo'].includes(p[1])&&/^\d{8,25}$/.test(p[2]))return {id:p[2],handle:p[0].slice(1),kind:p[1]==='video'?'video':'post'};
    return null;
  }
  return null;
}
// 이 파일이 명령으로 직접 실행됐는지. 바로가기(심볼릭 링크) 폴더에서 실행돼도 맞게 판정한다.
export function isMain(metaUrl){
  if(!process.argv[1])return false;
  const self=fileURLToPath(metaUrl), arg=path.resolve(process.argv[1]);
  if(arg===self)return true;
  try{return fs.realpathSync(arg)===fs.realpathSync(self)}catch{return false}
}
