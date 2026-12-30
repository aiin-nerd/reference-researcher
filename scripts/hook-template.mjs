// 멘트 후킹 템플릿 검사 — 빈칸을 다른 소재로 채워 봤을 때 말이 되는지 본다.
// 대시보드(lib/hook-template.cjs)와 같은 검사다. 한쪽을 고치면 다른 쪽도 고친다.
const VAGUE = /^(특정|어떤|구체적인?|해당|각종|관련)?\s*(대상|소재|상황|주제|결과|제품|물건|행동|사람|사람들|상대방|내용|문제|이유|방법|것|업무|분야|업무\/분야|조건|기존 조건|기존 정보|정보|역할|이름|숫자)$/;
const HARD = /(대상|존재|기준|상대방|주체|요소|개념)$/; // 이렇게 끝나는 이름은 무엇을 넣을지 떠오르지 않는다
const NOT_NOUN = /(다면|하면|되면|되지|하지|않고|하고|해서|하게|하도록|는데|쓰면)$/;
const LOOSE = /^(\s*않|면|다면|고\s|는데|던|자마자|지\s|니까|서\s)/; // 빈칸에 바로 붙을 수 없는 말꼬리
const BORROWED = ['만약', '직접 해봤더니', '직접 해 봤더니', '집에서', '이 한 줄이 없으면', '하더라고요', '어떻게 될까요']; // 예시에서 옮겨 붙기 쉬운 말
const norm = (s) => String(s || '').replace(/[\s.,!?~"'“”‘’…·]/g, '');
const JOSA = [['은', '는'], ['이', '가'], ['을', '를'], ['과', '와'], ['으로', '로'], ['이라', '라'], ['이에요', '예요'], ['이나', '나'], ['아', '야']];
const endsWithBatchim = (w) => { const c = [...String(w).replace(/[^가-힣]/g, '')].pop(); if (!c) return null; const j = (c.charCodeAt(0) - 0xac00) % 28; return { any: j > 0, rieul: j === 8 }; };
// 빈칸 바로 뒤 조사를 앞말의 받침에 맞춘다
function josaFor(word, tail) {
  const b = endsWithBatchim(word); if (!b) return tail;
  for (const [a, z] of [...JOSA].sort((x, y) => y[0].length - x[0].length)) {
    const m = tail.match(new RegExp(`^(${a}|${z})(?=[\\s,.!?]|$|${a === '이라' ? '고|는|면|도' : '$'})`));
    if (m) return ((a === '으로' ? b.any && !b.rieul : b.any) ? a : z) + tail.slice(m[1].length);
  }
  return tail;
}
const split = (t) => ({ fixed: String(t).split(/\[[^\]]*\]/), names: [...String(t).matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()) });
const compose = (t, words) => { const { fixed } = split(t); return words.reduce((s, w, i) => s + w + josaFor(w, fixed[i + 1] || ''), fixed[0]); };
const polish = (t) => { const { names } = split(t); return compose(t, names.map((n) => `[${n}]`)); };

// 틀린 까닭 목록. 비어 있으면 통과
function templateFaults(sentence, template, fills, filled) {
  const t = String(template || '').trim(), out = [];
  const { fixed, names } = split(t);
  if (!names.length || new Set(names).size > 3) return ['빈칸은 1~3칸이어야 한다'];
  for (const n of names) {
    if (VAGUE.test(n) || HARD.test(n)) out.push(`빈칸 이름 [${n}] 은 무엇을 넣을지 알 수 없다`);
    else if (n.length < 3 || n.length > 16) out.push(`빈칸 이름 [${n}] 은 4~14자로 짧게 쓴다`);
    if (NOT_NOUN.test(n)) out.push(`빈칸 이름 [${n}] 은 이름씨로 끝낸다. 말끝은 빈칸 밖에 남긴다`);
    if (n.length >= 3 && norm(sentence).includes(norm(n))) out.push(`빈칸 이름 [${n}] 이 원래 문장의 말 그대로다`);
  }
  for (const x of fixed.slice(1)) if (LOOSE.test(x)) out.push(`빈칸 바로 뒤에 "${x.trim().slice(0, 6)}" 가 붙어 말이 이어지지 않는다`);
  if (names.length > new Set(names).size + 1) out.push('같은 빈칸이 세 번 나온다. 궁금하게 만드는 문장만 남긴다');
  if (/\]\s*\[/.test(t)) out.push('빈칸 두 개가 붙어 있다. 하나로 합치거나 사이의 말을 남긴다');
  const keep = fixed.map(norm).join('');
  if (keep.length < 5) out.push('남은 말이 너무 적어 뼈대가 없다');
  for (const w of BORROWED) if (t.includes(w) && !norm(sentence).includes(norm(w))) out.push(`원래 문장에 없는 말 "${w}" 을 보탰다`);
  const S = norm(sentence), grams = fixed.map(norm).flatMap((f) => [...f].slice(1).map((_, i) => f.slice(i, i + 2)));
  if (grams.length && grams.filter((g) => S.includes(g)).length / grams.length < 0.6) out.push('뼈대가 원래 문장과 다르다. 원래 문장의 말을 그대로 남긴다');
  if (fills) {
    const words = fills.map((w) => String(w || '').trim());
    if (words.length !== names.length || words.some((w) => !w)) out.push('넣은 말의 개수가 빈칸과 다르다');
    else {
      if (words.some((w) => norm(w).length >= 2 && S.includes(norm(w)))) out.push('넣은 말이 원래 문장의 소재 그대로다. 다른 소재로 채워 본다');
      if (norm(compose(t, words)) !== norm(filled)) out.push(`템플릿에 넣은 말만 끼우면 "${compose(t, words)}" 인데 채운 문장은 "${filled}" 이다. 조사와 뼈대가 빠지지 않았는지 고친다`);
    }
  }
  return [...new Set(out)];
}


export { templateFaults, compose, polish };
