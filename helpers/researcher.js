// 레퍼런스 리서처 도우미. Aside 의 REPL 에서 읽어 쓴다(node 로 실행하지 않는다).
//   (0, eval)(await fs.readFile('<패키지 폴더>/helpers/researcher.js', 'utf8'));
//   await RO.load('<패키지 폴더>');
// REPL 이 초기화되면 위 두 줄을 다시 부른다. 모은 것은 logs/run-<회차>.json 에서 되살아난다.
// 무엇을 고를지는 여기 없다. 기준은 prompts/RESEARCH_ROUTINE.md 와 config/account.json 이 정한다.
globalThis.RO = globalThis.RO || {};
RO.GRADES = ['visual', 'line', 'format', 'structure', 'topic'];
RO.LIKE = 'svg[aria-label="좋아요"],svg[aria-label="좋아요 취소"],svg[aria-label="Like"],svg[aria-label="Unlike"]';
RO.PIN = 'svg[aria-label*="고정"],svg[aria-label*="Pinned"]';
RO.day = (t = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: RO.C?.schedule?.timeZone || 'Asia/Seoul' }).format(new Date(t));
RO.num = (s) => { const m = String(s ?? '').replace(/,/g, '').trim().match(/^([\d.]+)\s*(천|만|억|K|M|B)?$/i); if (!m) return null; return Math.round(parseFloat(m[1]) * ({ 천: 1e3, 만: 1e4, 억: 1e8, k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1)); };
RO.median = (a) => { const v = a.filter((x) => x != null).sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
RO.json = async (f, d) => { try { return JSON.parse((await fs.readFile(f, 'utf8')).replace(/^\uFEFF/, '')); } catch (e) { return d; } };

// ── 불러오기와 저장 ──
RO.load = async (root, run) => {
  RO.ROOT = String(root).replace(/\\/g, '/').replace(/\/$/, '');
  RO.C = JSON.parse((await fs.readFile(RO.ROOT + '/config/account.json', 'utf8')).replace(/^\uFEFF/, ''));
  if (RO.C.schemaVersion !== 7) throw new Error('설정이 7판이 아니다. node scripts/after-update.mjs 를 먼저 돌린다');
  RO.BASE = RO.C.dashboard.url.replace(/\/$/, '');
  RO.N = { minLikes: 3000, minComments: 500, minViews: 200000, noViewsMinLikes: 5000, ...(RO.C.numbers || {}) };
  RO.run = run || RO.run || RO.day();
  RO.FILE = RO.ROOT + '/logs/run-' + RO.run + '.json';
  RO.S = { run: RO.run, pool: {}, queries: {}, grids: {}, watched: {}, shown: [], added: [], ...(await RO.json(RO.FILE, {})) };
  RO.M = { blocked: {}, invalid: {}, rejected: {}, ...(await RO.json(RO.ROOT + '/logs/memory.json', {})) };
  RO.tabs = (RO.tabs || []).filter((t) => tabs.includes(t));
  return { run: RO.run, pool: Object.keys(RO.S.pool).length, added: RO.S.added.length };
};
RO.save = async () => { await fs.mkdir(RO.ROOT + '/logs', { recursive: true }); await fs.writeFile(RO.FILE, JSON.stringify(RO.S)); await fs.writeFile(RO.ROOT + '/logs/memory.json', JSON.stringify(RO.M, null, 1)); };
// 영상까지 보고 뺀 것. 다음 회차에서도 다시 보지 않는다
RO.reject = async (code, why) => { RO.M.rejected[code] = { h: RO.S.pool[code]?.h || RO.S.watched[code]?.h || null, why, day: RO.day() }; await RO.save(); };

// ── 시작과 끝 ──
RO.LOCK = () => RO.ROOT + '/logs/run.lock';
RO.acquire = async (hours = 4) => {
  const me = aside.sessions.current()?.id || 'unknown', now = Date.now(), own = RO.LOCK() + '/owner.json';
  const mk = async () => { try { await fs.mkdir(RO.LOCK()); await fs.writeFile(own, JSON.stringify({ owner: me, startedAt: new Date(now).toISOString(), deadline: new Date(now + hours * 3600e3).toISOString() })); return true; } catch (e) { if (!/EEXIST/.test(String(e.message || e))) throw e; return false; } };
  await fs.mkdir(RO.ROOT + '/logs', { recursive: true });
  if (await mk()) return { ok: true };
  const cur = await RO.json(own, null);
  if (cur?.owner === me) return { ok: true, again: true };
  let st = 'missing'; try { st = (cur && aside.sessions.get(cur.owner)?.status) || 'missing'; } catch (e) {}
  if (cur && st === 'running' && now < Date.parse(cur.deadline) + 30 * 60e3) return { ok: false, holder: cur };
  await fs.rm(RO.LOCK(), { recursive: true, force: true });
  return { ok: await mk(), replaced: cur };
};
RO.begin = async () => {
  const lock = await RO.acquire(); if (!lock.ok) return { ok: false, why: '다른 회차가 돌고 있다', ...lock };
  if (!RO.S.startedAt) { RO.S.startedAt = new Date().toISOString(); }
  RO.S.deadline = new Date(Date.parse(RO.S.startedAt) + 4 * 3600e3).toISOString();
  if (!RO.dash || !tabs.includes(RO.dash)) RO.dash = await openTab(RO.BASE + '/');
  const r = await RO.refresh(); await RO.save(); return r;
};
RO.left = () => Math.round((Date.parse(RO.S.deadline) - 20 * 60e3 - Date.now()) / 60e3); // 탐색 종료까지 남은 분
RO.end = async () => { await RO.save(); await fs.rm(RO.LOCK(), { recursive: true, force: true }); return { ok: true }; };

// ── 대시보드 읽기 ──
RO.get = async (p) => { const r = await fetch(RO.BASE + p); if (r.status !== 200) throw new Error('대시보드 HTTP ' + r.status + (r.status === 401 ? ' — 로그인이 풀렸다' : '') + ' ' + p); return r.json(); };
RO.refresh = async () => {
  const s = await RO.get('/api/state'), d = await RO.get('/api/discoveries');
  RO.kit = s.kit || {}; RO.cn = s.cardNumbers || {}; RO.disc = d;
  RO.pillarsOn = s.kit?.modules?.pillars !== false;
  RO.pillars = RO.pillarsOn ? (s.config?.accounts?.[0]?.pillars || []).map((p) => ({ name: p.name, desc: p.desc || '' })) : RO.C.pillars.map((p) => ({ name: p.name, desc: '' }));
  RO.known = new Set([...d.map((x) => x.shortcode), ...Object.keys(RO.cn)]);
  const mine = RO.C.pillars.map((p) => p.name), names = RO.pillars.map((p) => p.name);
  return { ok: true, account: RO.C.account.handle, kit: RO.kit.version || null, cards: d.length, pillars: RO.pillars,
    onlyOnDashboard: names.filter((n) => !mine.includes(n)), onlyInConfig: mine.filter((n) => !names.includes(n)),
    needExamples: RO.C.pillars.filter((p) => names.includes(p.name) && !p.examples?.length && !p.declined).map((p) => p.name), ...RO.count() };
};
// 오늘 리서처가 담고 분석까지 끝난 카드를 기둥별로 센다
RO.count = (day = RO.day()) => {
  const rows = RO.disc.filter((x) => x.origin === 'keyword' && x.collected_at && RO.day(x.collected_at) === day);
  const good = rows.filter((x) => x.status === 'analyzed' && !RO.M.invalid[x.shortcode]);
  for (const a of RO.dry ? RO.S.added : []) good.push({ shortcode: a.code, pillar: a.pillar, source_handle: a.h });
  const byPillar = Object.fromEntries(RO.pillars.map((p) => [p.name, good.filter((x) => x.pillar === p.name).length]));
  const goal = RO.C.goalPerPillar || 2;
  return { day, total: good.length, byPillar, short: Object.entries(byPillar).filter(([, n]) => n < goal).map(([name, n]) => ({ name, need: goal - n })),
    notAnalyzed: RO.disc.filter((x) => x.origin === 'keyword' && x.status !== 'analyzed').map((x) => x.shortcode),
    creatorsToday: [...new Set([...rows, ...good].map((x) => x.source_handle))] };
};
RO.dayCount = async () => { await RO.refresh(); return RO.count(); };

// ── 인스타그램: 탭 ──
RO.ig = async (n = 3) => { RO.tabs = (RO.tabs || []).filter((t) => tabs.includes(t)); while (RO.tabs.length < n) { const t = await openTab('https://www.instagram.com/'); RO.hook(t); RO.tabs.push(t); } return RO.tabs; };
RO.closeIg = async () => { for (const t of RO.tabs || []) try { await closeTab(t); } catch (e) {} RO.tabs = []; };
RO.whoami = async () => { const [t] = await RO.ig(1); await t.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' }); await sleep(4000); return t.evaluate(() => { const a = [...document.querySelectorAll('a[href^="/"]')].find((x) => { const h = (x.getAttribute('href').match(/^\/([\w.]+)\/$/) || [])[1]; return h && (x.querySelector('img')?.alt || '').includes(h); }); return { url: location.href, handle: a ? a.getAttribute('href').split('/')[1] : null, login: !!document.querySelector('input[name="password"]') }; }); };
// 화면이 받는 응답에서 계정·캡션·좋아요·댓글을 한꺼번에 읽는다
RO.src = RO.src || new WeakMap(); RO.hooked = RO.hooked || new WeakSet();
RO.hook = (t) => { if (RO.hooked.has(t)) return; RO.hooked.add(t); t.on('response', async (r) => { try { if (!/graphql|\/api\/v1\//.test(r.url())) return; const x = await r.text(); if (x.includes('"like_count"')) RO.ingest(x, RO.src.get(t) || { q: '?' }); } catch (e) {} }); };
RO.ingest = (text, src) => {
  for (const line of text.split('\n')) {
    if (!line.includes('"like_count"')) continue; let j; try { j = JSON.parse(line.replace(/^for \(;;\);/, '')); } catch (e) { continue; }
    const st = [j];
    while (st.length) {
      const o = st.pop(); if (!o || typeof o !== 'object') continue;
      if (!Array.isArray(o) && typeof o.code === 'string' && 'like_count' in o && (o.product_type === 'clips' || o.media_type === 2)) {
        const u = o.user || o.owner || {}, e = RO.S.pool[o.code] || (RO.S.pool[o.code] = { q: src.q, p: src.p || null });
        e.l = o.like_count ?? e.l ?? null; e.c = o.comment_count ?? e.c ?? null; if (u.username) e.h = u.username;
        if (o.taken_at) e.d = new Date(o.taken_at * 1000).toISOString().slice(0, 10);
        if (o.caption?.text) e.t = String(o.caption.text).replace(/\s+/g, ' ').slice(0, 300); if (o.is_paid_partnership) e.paid = true;
      }
      for (const k in o) if (o[k] && typeof o[k] === 'object') st.push(o[k]);
    }
  }
};
// 여러 탭이 일감을 나눠 한다. REPL 호출 하나가 120초라 ms 안에서 멈추고, 남은 것은 다시 부르면 이어서 한다
RO.each = async (jobs, each, { ms = 95000, need = 20000, n = 3 } = {}) => {
  const end = Date.now() + ms, err = [];
  await Promise.all((await RO.ig(n)).slice(0, n).map(async (t) => { while (jobs.length && Date.now() < end - need) { const j = jobs.shift(); try { const r = await Promise.race([each(t, j).then(() => 1), sleep(Math.max(1000, end - Date.now())).then(() => 0)]); if (!r) { err.push(JSON.stringify(j) + ' 시간 초과'); jobs.push(j); return; } } catch (e) { err.push(JSON.stringify(j) + ' ' + String(e.message || e).slice(0, 100)); } } }));
  await RO.save(); return { left: jobs.length, err };
};

// ── 찾기 ──
// RO.search({ '기둥 이름': ['검색어', …], … }) → 다시 부르면 남은 검색어를 잇는다
RO.queue = RO.queue || [];
RO.search = async (plan, { ms = 100000, scrolls = 2, n = 3 } = {}) => {
  for (const [p, qs] of Object.entries(plan || {})) for (const q of qs) if (!RO.S.queries[q] && !RO.queue.some((x) => x.q === q)) RO.queue.push({ q, p });
  const did = [];
  const r = await RO.each(RO.queue, async (t, j) => {
    RO.src.set(t, j); await t.goto('https://www.instagram.com/explore/search/keyword/?q=' + encodeURIComponent(j.q), { waitUntil: 'domcontentloaded', timeout: 20000 }); await sleep(3500);
    for (let i = 0; i < scrolls; i++) { await t.evaluate(() => scrollTo(0, document.body.scrollHeight)); await sleep(2000); }
    const a = Object.values(RO.S.pool).filter((x) => x.q === j.q); RO.S.queries[j.q] = { p: j.p, got: a.length, pass: a.filter(RO.hot).length }; did.push(j.q);
  }, { ms, n });
  return { ...r, pool: Object.keys(RO.S.pool).length, queries: did.map((q) => q + ' ' + RO.S.queries[q].got + '→' + RO.S.queries[q].pass).join(' | ') };
};
RO.hot = (x) => x.l >= RO.N.minLikes || x.c >= RO.N.minComments;
RO.open = (c, x = RO.S.pool[c] || {}) => !RO.known.has(c) && !RO.M.blocked[c] && !RO.M.rejected[c] && x.h !== RO.C.account.handle && !(RO.C.excludeHandles || []).includes(x.h);
// 숫자를 넘은 후보를 좋아요 순으로 보여 준다. 한 번 보여 준 것은 다시 나오지 않는다
RO.pass = (pillar, n = 50, { again = false, w = 90 } = {}) => {
  const seen = new Set(again ? [] : RO.S.shown);
  const a = Object.entries(RO.S.pool).filter(([c, x]) => !seen.has(c) && RO.hot(x) && RO.open(c, x) && (!pillar || x.p === pillar)).sort((x, y) => (y[1].l || 0) - (x[1].l || 0));
  const o = a.slice(0, n); RO.S.shown.push(...o.map(([c]) => c));
  return a.length + '개 가운데 ' + o.length + '개\n' + o.map(([c, x]) => c + ' @' + x.h + ' ♥' + x.l + ' 💬' + x.c + ' ' + (x.d || '').slice(2) + (x.paid ? ' 협찬' : '') + ' [' + x.q + '] ' + (x.t || '').slice(0, w)).join('\n');
};
// 릴스탭: 그 영상에서 이어지는 것을 내려가며 모은다
RO.reels = async (code, ms = 85000, p = null) => {
  const [t] = await RO.ig(1), b = Object.keys(RO.S.pool).length; RO.src.set(t, { q: '릴스탭:' + code, p });
  await t.goto('https://www.instagram.com/reels/' + code + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500);
  const end = Date.now() + ms; let n = 0; while (Date.now() < end) { await t.keyboard.press('ArrowDown'); await sleep(1200); n++; }
  await RO.save(); const a = Object.values(RO.S.pool).filter((x) => x.q === '릴스탭:' + code); return { moved: n, fresh: Object.keys(RO.S.pool).length - b, pass: a.filter(RO.hot).length, url: t.url() };
};
// 계정의 릴스 목록에서 조회수와 평소 조회수(고정을 뺀 최근 12개의 중앙값)를 읽는다. items: ['영상ID', …] 또는 [['계정', '영상ID'], …]
RO.ID = (c) => { let n = 0n; for (const x of c.slice(0, 11)) n = n * 64n + BigInt('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.indexOf(x)); return n; };
RO.grid = async (t, h, code, max = 15) => {
  RO.src.set(t, { q: '목록:' + h }); await t.goto('https://www.instagram.com/' + h + '/reels/', { waitUntil: 'domcontentloaded' }); await sleep(2500); await t.mouse.move(3, 3);
  const m = new Map(); let last = -1, same = 0, older = false;
  for (let i = 0; i <= max; i++) {
    for (const r of await t.evaluate((pin) => [...document.querySelectorAll('a[href*="/reel/"]')].map((a) => [(a.getAttribute('href').match(/\/reel\/([\w-]+)/) || [])[1], a.innerText.trim().split('\n').pop(), !!a.querySelector(pin)]), RO.PIN)) if (r[0] && (!m.has(r[0]) || (m.get(r[0]).v == null && RO.num(r[1]) != null))) m.set(r[0], { v: RO.num(r[1]), pin: r[2] });
    const np = [...m].filter(([, x]) => !x.pin); older = !!code && np.filter(([c]) => RO.ID(c) < RO.ID(code)).length >= 8;   // 올린 순서는 만든 날짜와 조금씩 어긋나므로 더 오래된 것이 8개 나와야 지나친 것으로 본다
    if (np.length >= 12 && (!code || m.has(code) || older)) break;
    if (m.size === last) { if (++same > 2) break; } else same = 0; last = m.size;
    await t.evaluate(() => scrollTo(0, document.body.scrollHeight)); await sleep(1500);
  }
  const med = RO.median([...m].filter(([, x]) => !x.pin).slice(0, 12).map(([, x]) => x.v)), x = code ? m.get(code) : null;
  const g = RO.S.grids[h] = { med, n: m.size, all: [...m].map(([c, y]) => [c, y.v]), to: older || same > 2 };
  return { h, code, v: x?.v ?? null, med, x: x?.v && med ? +(x.v / med).toFixed(1) : null, n: g.n, end: g.to };
};
RO.grids = async (items, { ms = 100000, n = 3, max = 15 } = {}) => {
  const jobs = items.map((i) => (Array.isArray(i) ? i : [RO.S.pool[i]?.h || RO.S.watched[i]?.h, i])).filter((j) => j[0]), out = [];
  const r = await RO.each(jobs, async (t, [h, c]) => { const g = await RO.grid(t, h, c, max); out.push(g); if (c) Object.assign((RO.S.pool[c] ||= { h, q: '목록:' + h }), { v: g.v, med: g.med, x: g.x }); }, { ms, n, need: 30000 });
  return out.map((g) => g.code + ' @' + g.h + ' 조회 ' + (g.v ?? (g.end ? '목록에 없음' : '아직 못 찾음')) + ' 평소 ' + g.med + ' ' + (g.x ?? '?') + '배 (목록 ' + g.n + '개)').join('\n') + (jobs.length ? '\n남은 것: ' + JSON.stringify(jobs) : '') + (r.err.length ? '\n오류: ' + r.err.join(' / ') : '');
};
// 이미 읽은 계정 목록에서 숫자를 넘는 다른 릴스
RO.others = (h) => (RO.S.grids[h]?.all || []).filter(([c, v]) => v >= RO.N.minViews && v >= RO.S.grids[h].med && RO.open(c, { h })).map(([c, v]) => c + ' ' + v + ' ' + (v / RO.S.grids[h].med).toFixed(1) + '배').join('\n');

// ── 영상 확인 ── 숫자와 캡션을 읽고, 처음부터 끝까지 고른 장면 12개(또는 준 시각)를 한 장으로 보여 준다
RO.watch = async (code, { at = null, cols = 6, w = 250, crop = null, show = true } = {}) => {
  const [t] = await RO.ig(1); RO.src.set(t, { q: '영상:' + code });
  await t.goto('https://www.instagram.com/reels/' + code + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500);
  const c = await t.evaluate((like) => {
    for (const s of document.querySelectorAll(like)) {
      let b = s; for (let i = 0; i < 7 && b; i++) b = b.parentElement; const box = b?.parentElement; if (!box) continue; const r = box.getBoundingClientRect(); if (!(r.top < innerHeight / 2 && r.bottom > innerHeight / 2)) continue;
      const near = (sel) => { let q = b.querySelector(sel)?.parentElement, x = ''; for (let i = 0; i < 5 && q && q !== b && !x; i++) { x = q.innerText.trim(); q = q.parentElement; } return x; };
      return { l: b.innerText.trim().split('\n')[0], c: near('svg[aria-label="댓글"],svg[aria-label="댓글 달기"],svg[aria-label="Comment"]'), h: [...box.querySelectorAll('a[href$="/reels/"]')].map((a) => a.getAttribute('href').split('/')[1])[0] || box.innerText.split('\n')[0], text: box.innerText.slice(0, 1500) };
    } return null;
  }, RO.LIKE);
  const f = await t.evaluate(async ({ at, cols, w, crop }) => {
    const v = [...document.querySelectorAll('video')].find((x) => { const r = x.getBoundingClientRect(); return r.top < innerHeight / 2 && r.bottom > innerHeight / 2 && r.height > 100; }); if (!v) return { err: '영상 없음' };
    for (let i = 0; i < 40 && v.readyState < 1; i++) await new Promise((r) => setTimeout(r, 200)); v.muted = true; v.pause(); const d = v.duration; if (!d) return { err: '영상이 안 열림' };
    const ts = at || [...Array(12).keys()].map((i) => (i ? Math.min(d - 0.3, (d * i) / 11) : 0.4)), [y0, y1] = crop || [0, 1], sy = v.videoHeight * y0, sh = v.videoHeight * (y1 - y0), h = Math.round((w * sh) / v.videoWidth), k = document.createElement('canvas'); k.width = w * Math.min(cols, ts.length); k.height = h * Math.ceil(ts.length / cols); const x = k.getContext('2d');
    for (let i = 0; i < ts.length; i++) { await new Promise((r) => { const o = setTimeout(r, 4000); v.addEventListener('seeked', () => { clearTimeout(o); setTimeout(r, 180); }, { once: true }); v.currentTime = Math.min(ts[i], d - 0.1); }); const X = (i % cols) * w, Y = Math.floor(i / cols) * h; x.drawImage(v, 0, sy, v.videoWidth, sh, X, Y, w, h); x.fillStyle = '#000'; x.fillRect(X, Y, 46, 16); x.fillStyle = '#ff0'; x.font = '12px sans-serif'; x.fillText(ts[i].toFixed(1) + 's', X + 3, Y + 12); }
    return { d, img: k.toDataURL('image/jpeg', 0.72) };
  }, { at, cols, w, crop });
  const r = { code, h: c?.h || null, l: RO.num(c?.l), c: RO.num(c?.c), sec: f.d ? Math.round(f.d) : null, same: t.url().includes(code), err: f.err || null };
  RO.S.watched[code] = { h: r.h, l: r.l, c: r.c, sec: r.sec }; await RO.save();
  if (show) { console.log(JSON.stringify(r) + '\n' + (c?.text || '').replace(/\s*\n+\s*/g, ' / ')); if (f.img) display(f.img); }
  return r;
};

// ── 대시보드에 담기 ── 오래 걸리는 요청은 대시보드 탭에서 시작만 하고 결과를 기다린다
RO.post = async (body, ms = 90000) => {
  if (RO.dry) return { status: 200, body: { dry: true } };
  const key = '__ro' + Date.now() + Math.floor(Math.random() * 1000);
  await RO.dash.evaluate(({ key, body }) => { window[key] = 'pending'; fetch('/api/ref-add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => { const t = await r.text(); let b; try { b = JSON.parse(t); } catch (e) { b = { error: t.slice(0, 300) }; } window[key] = { status: r.status, body: b }; }).catch((e) => { window[key] = { status: 0, body: { error: String(e) } }; }); }, { key, body });
  return RO.wait(key, ms);
};
RO.wait = async (key, ms = 90000) => { const end = Date.now() + ms; while (Date.now() < end) { await sleep(3000); const r = await RO.dash.evaluate((k) => window[k], key); if (r !== 'pending') return r; } return { pending: key }; };
// 빠진 칸이 있으면 보내지 않는다
RO.missing = (x) => [
  ...(RO.pillarsOn && !RO.pillars.some((p) => p.name === x.pillar) ? ['pillar: 대시보드 기둥 이름 그대로'] : []),
  ...(RO.GRADES.every((k) => ['상', '중', '하'].includes(x.grades?.[k])) ? [] : ['grades: 다섯 칸 모두 상·중·하']),
  ...(String(x.point || '').trim() ? [] : ['point: 비었음']),
  ...[['visual', '시각 후킹:'], ['line', '멘트 후킹:'], ['format', '형식:'], ['structure', '대본 구조:'], ['topic', '주제:']].filter(([k, s]) => x.grades?.[k] === '상' && !String(x.point || '').split('\n').some((l) => l.trim().startsWith(s))).map(([, s]) => 'point: 상인 칸의 "' + s + '" 줄이 없음')];
RO.add = async (x) => {
  const no = [...RO.missing(x), ...String(x.point || '').split('\n').filter((l) => l.trim() && !/^(시각 후킹|멘트 후킹|형식|대본 구조|주제|가져올 점):/.test(l.trim())).map((l) => 'point: 쓰지 않는 줄 "' + l.trim().slice(0, 12) + '"'), ...(String(x.note || '').trim() && x.note.length <= 300 ? [] : ['note: 1~300자 (지금 ' + (x.note || '').length + ')'])]; if (no.length) return { ok: false, fix: no };
  const had = await RO.get('/api/discoveries?sc=' + x.code); if (had) return { ok: false, existed: true };
  const r = await RO.post({ action: 'add', url: 'https://www.instagram.com/reel/' + x.code + '/', kinds: [], origin: 'keyword', note: x.note, ...(RO.pillarsOn ? { pillar: x.pillar } : {}), point: x.point, grades: x.grades, run: RO.run });
  if (r.body?.code === 'sc_blocked') RO.M.blocked[x.code] = RO.day();
  if (r.status === 200) { RO.S.added.push({ code: x.code, h: RO.S.pool[x.code]?.h || RO.S.watched[x.code]?.h || null, no: r.body.cardNo || null, pillar: x.pillar, ...(RO.dry ? x : {}) }); RO.known.add(x.code); }
  await RO.save(); return { ok: r.status === 200, ...r };
};
RO.analyze = (code, ms = 100000) => RO.post({ action: 'analyze', shortcode: code }, ms);
RO.label = (code, x) => RO.post({ action: 'label', shortcode: code, ...x }, 30000);
// 시각 후킹이 상인 카드의 첫 3초 네 컷
RO.shots = async (code, at) => {
  const js = await (await fetch(RO.BASE + '/js/hook-shots.js')).text(), [t] = await RO.ig(1);
  if (!t.url().includes(code)) { await t.goto('https://www.instagram.com/reels/' + code + '/', { waitUntil: 'domcontentloaded' }); await sleep(3500); }
  const s = await t.evaluate(async ({ js, at }) => { const f = (0, eval)('(()=>{' + js + ';return captureHookShots})()'); const v = [...document.querySelectorAll('video')].find((x) => { const r = x.getBoundingClientRect(); return r.top < innerHeight / 2 && r.bottom > innerHeight / 2; }); return at ? f(v, at) : f(v); }, { js, at });
  return RO.post({ action: 'shots', shortcode: code, image: s.image, at: s.at }, 30000);
};
// 담은 카드 검사: 기둥·요소·포인트·분석이 빠졌거나 보낸 것과 다르면 나온다. 빈 목록이 나와야 회차가 끝난다
RO.check = async (codes = RO.S.added.map((a) => a.code)) => {
  if (!codes.length || RO.dry) return []; const out = [];
  for (const c of codes) { const d = await RO.get('/api/discoveries?sc=' + c); const no = !d ? ['카드가 없음'] : [...RO.missing(d), ...(d.status === 'analyzed' && d.analysis?.주제 ? [] : ['분석이 안 끝남']), ...(d.origin === 'keyword' ? [] : ['출처가 리서처가 아님: ' + d.origin])]; if (no.length) out.push({ code: c, no: RO.cn[c] || null, fix: no }); }
  return out;
};
// 예전 카드의 빈칸(기둥·포인트·채점). 사용자가 부탁했거나 업데이트할 때만 쓴다
RO.blanks = async (n = 15) => {
  await RO.refresh(); const ids = Object.entries(RO.cn).filter(([, no]) => /^R-/.test(no)).map(([c]) => c), rows = [];
  for (let i = 0; i < ids.length; i += 200) rows.push(...await RO.get('/api/discoveries?scs=' + ids.slice(i, i + 200).join(',')));
  const a = rows.filter((d) => d.status === 'analyzed' && !d.hidden).map((d) => ({ d, need: [...(RO.pillarsOn && !d.pillar && !RO.M.noPillar?.[d.shortcode] ? ['pillar'] : []), ...(d.point ? [] : ['point']), ...(d.grades || d.taught ? [] : ['grades'])] })).filter((x) => x.need.length);
  const cut = (x, k) => (x == null ? '' : (typeof x === 'string' ? x : JSON.stringify(x)).replace(/\s+/g, ' ').slice(0, k));
  return { left: a.length, cards: a.slice(0, n).map(({ d, need }) => ({ shortcode: d.shortcode, need, h: d.source_handle, topic: cut(d.analysis?.주제, 120), line: cut(d.analysis?.후킹대사, 250), lineKo: cut(d.analysis?.후킹번역, 250), scene: cut(d.analysis?.후킹첫장면, 200), structure: cut(d.analysis?.대본구조, 500), good: cut(d.analysis?.좋은점, 300), said: cut(d.transcript, 1500), ...(d.grades ? { grades: d.grades } : {}) })) };
};
// 지금까지 쓴 시각 장치와 포맷 이름. 같은 것이면 그대로 이어 쓴다
RO.names = async () => {
  const ids = RO.disc.filter((x) => (x.factors || []).some((f) => f === 'visual' || f === 'format')).map((x) => x.shortcode), out = { visual: {}, format: {} };
  for (let i = 0; i < ids.length; i += 200) for (const d of await RO.get('/api/discoveries?scs=' + ids.slice(i, i + 200).join(','))) for (const [k, re] of [['visual', /^시각 후킹:\s*([^.\n]{2,20})\./m], ['format', /^형식:\s*([^.\n]{2,20})\./m]]) { const m = String(d.point || '').match(re); if (m) out[k][m[1].trim()] = (out[k][m[1].trim()] || 0) + 1; }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Object.entries(v).sort((a, b) => b[1] - a[1]).map(([n, c]) => n + ' ' + c).join(', ')]));
};
RO.labels = (items) => RO.post({ action: 'labels', items }, 60000);
// 대시보드 인박스에 회차 소식을 남긴다. 인박스가 꺼져 있으면 건너뛴다. 사용자가 할 일이 있을 때만 fix 를 준다
RO.report = async (note, { cause = null, fix = null, level = 'warn' } = {}) => {
  if (!RO.kit?.modules?.inbox || RO.dry) return { skipped: true };
  return RO.dash.evaluate(async (b) => { const r = await fetch('/api/inbox', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; }, { action: 'report', source: '레퍼런스 리서처', heartbeat: { staleAfterHours: 50, note }, ...(fix ? { alerts: [{ key: 'run', level, title: cause, fix }] } : { resolve: ['run'] }) });
};
