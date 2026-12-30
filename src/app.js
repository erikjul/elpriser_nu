(() => {
const { Q, H, D } = Core, $ = id => document.getElementById(id);
const PLACES = [
  { id: 'hjem', name: 'Brejning', kind: 'Bopæl', net: 'TREFOR El-net', gln: '5790000392261', code: 'C', lat: 55.67, lon: 9.67 },
  { id: 'sommerhus', name: 'Houvig', kind: 'Sommerhus', net: 'RAH Net', gln: '5790000681327', code: 'RAH-C', lat: 56.12, lon: 8.13 }
];
const EDS = location.protocol.startsWith('http') ? new URL('eds/', location.href).href : null; // Energi Data Service svarer ikke browsere direkte, så kaldet går via eget domæne
const SNAP = /*SNAPSHOT*/null;
const store = { get(k) { try { return JSON.parse(localStorage.getItem('elpris.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('elpris.' + k, JSON.stringify(v)); } catch { } } };

const S = { series: new Core.Series(), tariffs: [], weather: null, fc: null, fcKey: '', place: store.get('place') || 0, mode: store.get('mode') || 'total', day: 0, year: 'ytd', fetched: 0, tarAt: 0, wxAt: 0, err: {}, yearReady: false };
(store.get('fees') || []).forEach((f, i) => { if (PLACES[i]) PLACES[i].fee = f; });
{ const c = store.get('prices'), t = store.get('tariffs'), base = c && (!SNAP || c.at > SNAP.at) ? c : SNAP; if (base) { S.series = new Core.Series(base.t0, base.v); S.fetched = base.at; S.coarse = base.coarse || null; }
  if (t && (!SNAP || t.at > SNAP.at)) { S.tariffs = t.list; S.tarAt = t.at; } else if (SNAP) { S.tariffs = SNAP.tariffs; S.tarAt = SNAP.at; } }

// ---------- Format ----------
const nf = new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kr = v => v == null ? '–' : nf.format(Math.abs(v) < .005 ? 0 : v).replace('-', '−');
const WD = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'], MO = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];
const hm = t => { const p = Core.dk(t); return Core.pad(p.h) + '.' + Core.pad(p.min); };
const span = (a, b) => `kl. ${hm(a)}–${hm(b)}`;
const date = t => { const p = Core.dk(t); return `${p.d}. ${MO[p.m]} ${p.y}`; };
const cap = s => s[0].toUpperCase() + s.slice(1);
const dayName = t => { const n = Math.round((Core.midnight(t) - Core.midnight(Date.now())) / D); return n === 0 ? 'i dag' : n === 1 ? 'i morgen' : n === -1 ? 'i går' : WD[Core.dk(t).wd]; };

// ---------- Priser ----------
const spotFc = t => { const h = Math.floor(t / H) * H; return S.fc && S.fc.map.get(h); };
function price(pl, t) { // kendt pris
  const x = Core.parts(S.tariffs, pl, t, S.series.at(t)); return x && (S.mode === 'spot' ? x.spotVat : x.total);
}
function conv(pl, t, spotKr) { const x = Core.parts(S.tariffs, pl, t, spotKr * 1000); return S.mode === 'spot' ? x.spotVat : x.total; }
const memo = new Map();
function cached(key, fn) { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); }
const LV = { low: ['Billig', 'var(--low)'], mid: ['Middel', 'var(--mid)'], high: ['Dyr', 'var(--high)'] };
const dayStats = (pl, t) => { const add = Math.round((Core.midnight(t) - Core.midnight(Date.now())) / D); return cached('ds' + pl.id + S.mode + add, () => Core.stats(dayRows(pl, add))); };
const level = (pl, t, v) => Core.level(v, dayStats(pl, t)); // set i forhold til døgnets øvrige timer
const dayRows = (pl, add) => { const n = Date.now(); return cached('day' + pl.id + S.mode + add, () => Core.hourly(t => price(pl, t), Core.midnight(n, add), Core.midnight(n, add + 1))); };

// ---------- SVG ----------
const NS = 'http://www.w3.org/2000/svg';
function el(tag, at = {}, parent, text) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; if (parent) parent.append(e); return e; }
function svg(box, w, h, label) { box.replaceChildren(); return el('svg', { viewBox: `0 0 ${w} ${h}`, height: h, role: 'img', 'aria-label': label, tabindex: 0 }, box); }
function empty(box, msg) { box.replaceChildren(); const p = document.createElement('p'); p.className = 'empty'; p.textContent = msg; box.append(p); }
function ticks(lo, hi, n = 4) { const raw = (hi - lo) / n || .25, m = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(k => k * m).find(s => s >= raw); const a = []; for (let v = Math.floor(lo / st + 1e-9) * st; ; v += st) { a.push(+v.toFixed(6)); if (v >= hi - 1e-9) break; } return a; }
const roundBar = (x, w, y0, y1) => { const up = y1 <= y0, r = Math.min(4, w / 2, Math.abs(y1 - y0)), s = up ? 1 : -1; return `M${x} ${y0}V${y1 + s * r}Q${x} ${y1} ${x + r} ${y1}H${x + w - r}Q${x + w} ${y1} ${x + w} ${y1 + s * r}V${y0}Z`; };

const tip = $('tip');
function showTip(x, y, strong, ...lines) {
  tip.replaceChildren(); const b = document.createElement('b'); b.textContent = strong; tip.append(b);
  for (const l of lines) if (l) { const d = document.createElement('div'); d.textContent = l; tip.append(d); }
  tip.hidden = false; const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + 'px'; tip.style.top = (y - r.height - 14 < 8 ? y + 18 : y - r.height - 14) + 'px';
}
const hideTip = () => { tip.hidden = true; };
let hoverOff = null; // rydder markøren i den graf, der sidst blev rørt
const endHover = () => { if (hoverOff) hoverOff(); };
addEventListener('scroll', endHover, { passive: true });
addEventListener('pointerdown', e => { if (!e.target.closest('.chart svg')) endHover(); });
// pick(x,y) -> indeks; show(i) tegner markering og returnerer [svgX, svgY, ...tekst]
function hover(s, n, pick, show, clear) {
  let cur = -1;
  const go = i => { if (i < 0 || i >= n) return off(); if (hoverOff !== off) endHover(); hoverOff = off; cur = i; const [x, y, ...t] = show(i); const m = s.getScreenCTM(); showTip(m.a * x + m.e, m.d * y + m.f, ...t); };
  const off = () => { cur = -1; if (hoverOff === off) hoverOff = null; clear(); hideTip(); };
  const at = e => { const m = s.getScreenCTM(); go(pick((e.clientX - m.e) / m.a, (e.clientY - m.f) / m.d)); };
  s.onpointermove = at; s.onpointerdown = at; s.onpointerleave = off; s.onpointercancel = off; s.onblur = off;
  s.onkeydown = e => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (k) { e.preventDefault(); go(Math.max(0, Math.min(n - 1, cur < 0 ? 0 : cur + k))); } else if (e.key === 'Escape') off(); };
}
function table(box, head, rows) {
  const t = document.createElement('table'), add = (p, tag, cells) => { const r = document.createElement('tr'); for (const c of cells) { const d = document.createElement(tag); d.textContent = c; r.append(d); } p.append(r); };
  const th = document.createElement('thead'), tb = document.createElement('tbody'); add(th, 'th', head); rows.forEach(r => add(tb, 'td', r)); t.append(th, tb); box.replaceChildren(t);
}
function seg(box, items, val, set) {
  if (box.children.length !== items.length) box.replaceChildren(...items.map(() => document.createElement('button')));
  items.forEach(([v, label, dis], i) => { const b = box.children[i]; b.type = 'button'; b.textContent = label; b.disabled = !!dis; b.setAttribute('aria-pressed', v === val); b.onclick = () => set(v); });
}

// ---------- De to steder ----------
const mix = (a, b, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
function sky(alt) { // farver følger solens faktiske højde
  const K = [[-14, '#081a28', '#15384c', '#0a1f2b'], [-6, '#12304a', '#5b5470', '#10293a'], [0, '#245475', '#c9775a', '#1d3f4c'], [7, '#235f8c', '#7fa9b8', '#2b5a5a'], [25, '#1c679c', '#6fafcb', '#33695f']];
  let i = 0; while (i < K.length - 2 && alt > K[i + 1][0]) i++;
  const k = Math.max(0, Math.min(1, (alt - K[i][0]) / (K[i + 1][0] - K[i][0]))); return [1, 2, 3].map(j => mix(K[i][j], K[i + 1][j], k));
}
function scene(s, i, now) {
  const pl = PLACES[i], alt = Core.sun(now, pl.lat, pl.lon), [top, hor, land] = sky(alt), night = alt < -3, lamp = alt < 3 ? '#ffd587' : mix(land, '#ffffff', .25), id = 'sky' + i;
  s.replaceChildren(); s.setAttribute('viewBox', '0 0 560 470'); s.setAttribute('preserveAspectRatio', 'xMidYMax slice'); s.setAttribute('aria-hidden', 'true');
  const g = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, el('defs', {}, s)); el('stop', { offset: .45, 'stop-color': top }, g); el('stop', { offset: .86, 'stop-color': hor }, g);
  el('rect', { width: 560, height: 470, fill: `url(#${id})` }, s);
  if (night) for (let n = 0; n < 34; n++) el('circle', { cx: (n * 137.5 + i * 60) % 560, cy: (n * 53.7) % 250, r: n % 5 ? .9 : 1.5, fill: '#fff', opacity: .25 + (n % 4) * .13 }, s);
  const p = Core.dk(now), f = (p.h + p.min / 60);
  if (alt > -2) el('circle', { cx: 60 + 440 * Math.max(0, Math.min(1, (f - 4.5) / 17)), cy: 345 - Math.max(0, alt) * 4.6, r: 17, fill: '#ffe3a6', opacity: .95 }, s);
  const L = (k, c = '#ffffff') => mix(land, c, k), SEA = mix(hor, top, .55);
  const turb = (x, y, r, c, slow) => { el('path', { d: `M${x - 1.3} ${y}L${x - 2.4} ${y + r * 1.75}H${x + 2.4}L${x + 1.3} ${y}Z`, fill: c }, s); const g = el('g', { class: 'rotor', style: `transform-origin:${x}px ${y}px;animation-duration:${slow}s` }, s); for (let a = 0; a < 3; a++) el('path', { d: `M${x - 1.5} ${y}Q${x - 2.6} ${y - r * .4} ${x} ${y - r}Q${x + 1.4} ${y - r * .4} ${x + 1.5} ${y}Z`, fill: c, transform: `rotate(${a * 120 + 15} ${x} ${y})` }, g); };
  if (i === 0) { // Vejle Fjord: skovklædte bakker og stille vand
    el('path', { d: 'M0 348C60 322 120 316 190 330S330 300 420 318 520 330 560 316V400H0Z', fill: mix(hor, land, .45) }, s);
    el('rect', { y: 362, width: 560, height: 60, fill: SEA }, s);
    for (const [x, y, w] of [[60, 372, 90], [220, 380, 130], [410, 370, 80], [130, 391, 70], [330, 394, 110]]) el('rect', { x, y, width: w, height: 1.6, rx: .8, fill: '#fff', opacity: .28 }, s);
    el('path', { d: 'M0 398C90 386 150 402 240 400S430 372 560 384V470H0Z', fill: land }, s);
    for (const [x, y, r] of [[28, 384, 17], [52, 378, 22], [80, 386, 16], [500, 366, 19], [528, 360, 25], [552, 368, 19]]) { el('circle', { cx: x, cy: y, r, fill: L(.12, '#0a1f1c') }, s); el('rect', { x: x - 1.5, y, width: 3, height: 26, fill: L(.3, '#0a1f1c') }, s); }
    el('path', { d: 'M384 366 418 342 452 366Z', fill: L(.5, '#2a1712') }, s); el('path', { d: 'M434 343h8v14l-8-6Z', fill: L(.5, '#2a1712') }, s);
    el('rect', { x: 390, y: 365, width: 56, height: 26, fill: L(.62) }, s); for (const x of [397, 413, 430]) el('rect', { x, y: 371, width: 9, height: 10, fill: lamp }, s);
  } else { // Houvig: havhorisont, vindmøller og klitter
    el('rect', { y: 340, width: 560, height: 80, fill: SEA }, s);
    const tc = mix(hor, '#ffffff', night ? .35 : .7); turb(70, 292, 30, tc, 8); turb(136, 299, 25, tc, 10); turb(190, 304, 21, tc, 9);
    for (const [x, y, w] of [[30, 351, 120], [230, 347, 80], [180, 361, 150], [20, 372, 100], [360, 356, 90]]) el('path', { d: `M${x} ${y}q${w / 4} -4 ${w / 2} 0t${w / 2} 0`, fill: 'none', stroke: '#fff', 'stroke-width': 1.6, opacity: .4 }, s);
    const sand = mix(land, '#d9b984', night ? .22 : .55);
    el('path', { d: 'M0 396C70 366 120 388 190 392S320 338 410 350 520 372 560 352V470H0Z', fill: mix(sand, land, .3) }, s);
    el('path', { d: 'M354 344 368 318H440L456 344Z', fill: L(.35, '#3b2a1c') }, s); el('rect', { x: 362, y: 343, width: 86, height: 19, fill: L(.4, '#5b3a2a') }, s); for (const x of [371, 392, 424]) el('rect', { x, y: 347, width: 12, height: 9, fill: lamp }, s);
    el('path', { d: 'M0 408C100 392 170 410 260 404S450 356 560 380V470H0Z', fill: sand }, s);
    for (let n = 0; n < 22; n++) { const x = 12 + n * 25.5 + (n % 3) * 5, y = 404 - (x > 300 ? (x - 300) * .13 : 0) + (n % 4) * 5; el('path', { d: `M${x} ${y}q2 -11 -4 -18M${x} ${y}q3 -10 5 -20M${x} ${y}q5 -7 12 -12`, fill: 'none', stroke: L(.1, '#0a1f1c'), 'stroke-width': 1.6, 'stroke-linecap': 'round' }, s); }
  }
}
const ICON = { low: 'M10 3v12M5 10.5 10 16l5-5.5', mid: 'M4 7.5h12M4 12.5h12', high: 'M10 17V5M5 9.5 10 4l5 5.5' };
function renderPlaces(now) {
  const box = $('places');
  if (!box.children.length) PLACES.forEach((pl, i) => {
    const a = document.createElement('article'); a.className = 'place';
    a.innerHTML = '<svg class="scene"></svg><div class="in"><h2></h2><p class="adr"></p><div class="now"><b></b><span>kr./kWh</span></div><div class="lvl"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path/></svg><span></span></div><div class="tip2"><b></b><p></p></div></div><div class="sceneGap"></div><dl class="split"></dl>';
    a.querySelector('h2').textContent = `${pl.kind} i ${pl.name}`; a.querySelector('.adr').textContent = 'Netselskab: ' + pl.net; box.append(a);
  });
  PLACES.forEach((pl, i) => {
    const a = box.children[i], x = Core.parts(S.tariffs, pl, now, S.series.at(now)), v = price(pl, now), lv = level(pl, now, v), end = Math.floor(now / Q) * Q + Q;
    scene(a.querySelector('.scene'), i, now);
    a.querySelector('.now b').textContent = kr(v);
    a.querySelector('.lvl').hidden = v == null; a.querySelector('.lvl path').setAttribute('d', ICON[lv]); a.querySelector('.lvl span').textContent = `${LV[lv][0]} i forhold til resten af døgnet`;
    const ad = v == null ? null : Core.advice(t => price(pl, t), now, S.series.knownEnd()), h = a.querySelector('.tip2 b'), p = a.querySelector('.tip2 p');
    if (v == null) { h.textContent = S.err.prices || S.err.tariffs ? 'Prisen kan ikke hentes lige nu' : 'Henter priser'; p.textContent = ''; }
    else if (!ad) { h.textContent = 'Intet råd endnu'; p.textContent = 'Der mangler priser for de næste tre timer.'; }
    else if (ad.wait) { h.textContent = `Vent til ${dayName(ad.best.t) === 'i dag' ? '' : dayName(ad.best.t) + ' '}kl. ${hm(ad.best.t)}`; p.textContent = `Tre timers forbrug koster så ${kr(ad.best.v)} kr./kWh i snit mod ${kr(ad.cur)} nu.`; }
    else { h.textContent = 'Brug bare strøm nu'; p.textContent = `Det bliver ikke mærkbart billigere inden ${dayName(ad.until - 1) === 'i dag' ? '' : dayName(ad.until - 1) + ' '}kl. ${ad.until === Core.midnight(ad.until) ? '24' : hm(ad.until)}.`; }
    const fcBest = ad && S.fc && Core.bestWindow([...S.fc.map.values()].filter(r => r.t < now + D).map(r => ({ t: r.t, v: conv(pl, r.t, r.v) })), 3);
    if (fcBest && fcBest.v < Math.min(ad.cur, ad.wait ? ad.best.v : Infinity) - .15) p.textContent += ` Kan det vente, peger prognosen på ca. ${kr(fcBest.v)} ${dayName(fcBest.t)} kl. ${hm(fcBest.t)}.`;
    const dl = a.querySelector('.split'); dl.replaceChildren();
    const items = !x ? [] : S.mode === 'spot' ? [['Spotpris', x.spot], ['Moms', x.spot * .25]] : [['Spotpris', x.spot], [pl.net, x.grid], ['Energinet og afgift', x.tso == null ? null : x.tso + x.tax], [pl.fee ? 'Moms og tillæg' : 'Moms', x.vat == null ? null : x.vat + x.fee]];
    for (const [k, n] of items) { const d = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = kr(n); d.append(dt, dd); dl.append(d); }
  });
}

// ---------- 6 timer tilbage og frem ----------
function renderNear(now) {
  const pl = PLACES[S.place], box = $('near'), q0 = Math.floor(now / Q) * Q, from = q0 - 6 * H, rows = [];
  for (let t = from; t < q0 + 6 * H + Q; t += Q) rows.push({ t, v: price(pl, t) });
  const ok = rows.filter(r => r.v != null); if (!ok.length) return empty(box, waiting());
  const W = box.clientWidth, HT = W < 560 ? 270 : 320, l = 42, r = 4, t0 = 30, b = 30, st = Core.stats(rows), tk = ticks(Math.min(0, st.lo.v), Math.max(st.hi.v, .1)), y = v => t0 + (HT - t0 - b) * (1 - (v - tk[0]) / (tk.at(-1) - tk[0]));
  const bw = (W - l - r) / rows.length, gap = bw > 7 ? 2 : 1, X = i => l + i * bw, s = svg(box, W, HT, `Elpris fra kl. ${hm(from)} til kl. ${hm(rows.at(-1).t + Q)} pr. kvarter. Lavest ${kr(st.lo.v)}, højest ${kr(st.hi.v)} kr. pr. kWh`);
  for (const v of tk) { el('line', { x1: l, x2: W - r, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)' }, s); el('text', { x: l - 8, y: y(v) + 5, 'text-anchor': 'end' }, s, kr(v)); }
  const hi = el('rect', { y: t0, height: HT - t0 - b, width: bw, fill: 'var(--ink)', opacity: 0 }, s);
  const step = W < 560 ? 3 : 1, ni = 24;
  rows.forEach((d, i) => {
    const p = Core.dk(d.t); if (p.min === 0 && p.h % step === 0) el('text', { x: X(i), y: HT - 8, 'text-anchor': i < 2 ? 'start' : 'middle' }, s, Core.pad(p.h));
    if (d.v != null) el('path', { d: roundBar(X(i) + gap / 2, Math.min(24, bw - gap), y(0), y(d.v)), fill: LV[level(pl, d.t, d.v)][1], opacity: i < ni ? .42 : 1 }, s);
  });
  if (rows[ni].v != null) { const x = X(ni) + bw / 2, yy = Math.min(y(rows[ni].v), y(0)); el('line', { x1: x, x2: x, y1: 20, y2: yy - 4, stroke: 'var(--ink)', 'stroke-width': 1.5 }, s); el('text', { x, y: 14, 'text-anchor': 'middle', class: 's' }, s, 'Nu ' + kr(rows[ni].v)); }
  hover(s, rows.length, x => Math.floor((x - l) / bw), i => { hi.setAttribute('x', X(i)); hi.setAttribute('opacity', .08); const d = rows[i]; return [X(i) + bw / 2, d.v == null ? t0 : Math.min(y(d.v), y(0)), d.v == null ? 'Ikke offentliggjort' : kr(d.v) + ' kr./kWh', cap(dayName(d.t)) + ' ' + span(d.t, d.t + Q), d.v == null ? '' : LV[level(pl, d.t, d.v)][0]]; }, () => hi.setAttribute('opacity', 0));
  $('nearNote').textContent = `${pl.name}, kr./kWh pr. kvarter`;
  legend($('legend'), [['low', 'Billig'], ['mid', 'Middel'], ['high', 'Dyr']].map(([k, n]) => [`background:${LV[k][1]}`, n]), 'Set i forhold til døgnets øvrige timer');
  table($('nearTbl'), ['Tidspunkt', 'Kr./kWh'], rows.map(d => [`${cap(dayName(d.t))} ${span(d.t, d.t + Q)}`, kr(d.v)]));
}
function legend(box, items, note) { box.replaceChildren(...items.map(([st, n, c]) => { const e = document.createElement('span'), i = document.createElement('i'); i.style.cssText = st; if (c) i.className = c; e.append(i, n); return e; })); if (note) { const e = document.createElement('span'); e.textContent = note; box.append(e); } }

// ---------- Døgnuret ----------
function renderDay(now) {
  const pl = PLACES[S.place], tomorrow = dayRows(pl, 1).some(r => r.v != null); if (!tomorrow) S.day = 0;
  seg($('segDay'), [[0, 'I dag'], [1, tomorrow ? 'I morgen' : 'I morgen, klar ca. kl. 13', !tomorrow]], S.day, v => { S.day = v; render(); });
  const rows = dayRows(pl, S.day), st = Core.stats(rows), box = $('dial'), facts = $('dayFacts'); if (!st) { facts.replaceChildren(); return empty(box, waiting()); }
  const W = 460, c = W / 2, r0 = 92, r1 = 192, base = Math.min(0, st.lo.v), rad = v => r0 + (r1 - r0) * Math.max(.02, (v - base) / (st.hi.v - base || 1));
  const s = svg(box, W, W, `Timepriser ${S.day ? 'i morgen' : 'i dag'} vist som et døgnur. Lavest ${span(st.lo.t, st.lo.t + H)}, højest ${span(st.hi.t, st.hi.t + H)}`); s.removeAttribute('height');
  const pt = (a, r) => [c + r * Math.sin(a), c - r * Math.cos(a)], ang = h => h / 24 * 2 * Math.PI;
  el('circle', { cx: c, cy: c, r: r1, fill: 'none', stroke: 'var(--grid)' }, s); el('circle', { cx: c, cy: c, r: r0 - 4, fill: 'none', stroke: 'var(--grid)' }, s);
  for (let h = 0; h < 24; h += 3) { const [x, y] = pt(ang(h), r1 + 20); el('text', { x, y: y + 5, 'text-anchor': 'middle', class: h % 6 ? '' : 's' }, s, Core.pad(h)); }
  const paths = rows.map(d => {
    const h = Core.dk(d.t).h, a = ang(h) + .016, b = ang(h + 1) - .016; if (d.v == null) return el('path', {}, s);
    const R = rad(d.v), rr = Math.min(5, (R - r0) / 2), da = rr / R, P = (a, r) => pt(a, r).map(n => n.toFixed(2)).join(' ');
    return el('path', { d: `M${P(a, r0)}L${P(a, R - rr)}Q${P(a, R)} ${P(a + da, R)}A${R} ${R} 0 0 1 ${P(b - da, R)}Q${P(b, R)} ${P(b, R - rr)}L${P(b, r0)}A${r0} ${r0} 0 0 0 ${P(a, r0)}Z`, fill: LV[level(pl, d.t, d.v)][1], opacity: S.day === 0 && d.t + H <= now ? .42 : 1 }, s);
  });
  if (S.day === 0) { const p = Core.dk(now), a = ang(p.h + p.min / 60), [x1, y1] = pt(a, r0 - 14), [x2, y2] = pt(a, r1 + 6); el('line', { x1, y1, x2, y2, stroke: 'var(--card)', 'stroke-width': 6 }, s); el('line', { x1, y1, x2, y2, stroke: 'var(--ink)', 'stroke-width': 2.5, 'stroke-linecap': 'round' }, s); el('circle', { cx: x1, cy: y1, r: 5, fill: 'var(--ink)' }, s); }
  el('text', { x: c, y: c - 24, 'text-anchor': 'middle' }, s, 'Gennemsnit'); el('text', { x: c, y: c + 14, 'text-anchor': 'middle', class: 'big' }, s, kr(st.avg)); el('text', { x: c, y: c + 38, 'text-anchor': 'middle' }, s, 'kr./kWh');
  const clr = () => paths.forEach(p => p.removeAttribute('stroke'));
  hover(s, rows.length, (x, y) => { const d = Math.hypot(x - c, y - c); if (d < r0 - 10 || d > r1 + 30) return -1; const h = Math.floor(((Math.atan2(x - c, c - y) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI) * 24); return rows.findIndex(d => Core.dk(d.t).h === h); },
    i => { clr(); const d = rows[i], p = pt(ang(Core.dk(d.t).h + .5), d.v == null ? r0 : rad(d.v)); paths[i].setAttribute('stroke', 'var(--ink)'); paths[i].setAttribute('stroke-width', 2); return [p[0], p[1], kr(d.v) + ' kr./kWh', cap(dayName(d.t)) + ' ' + span(d.t, d.t + H)]; }, clr);
  const left = S.day ? Core.bestWindow(rows, 3) : Core.bestWindow(rows.filter(d => d.t >= Math.floor(now / H) * H), 3);
  const gone = d => S.day === 0 && d.t + H <= now ? ' (overstået)' : '';
  facts.replaceChildren(fact('Billigste time' + gone(st.lo), span(st.lo.t, st.lo.t + H), `${kr(st.lo.v)} kr./kWh`, 'var(--low)'), fact('Dyreste time' + gone(st.hi), span(st.hi.t, st.hi.t + H), `${kr(st.hi.v)} kr./kWh`, 'var(--high)'), ...(left ? [fact(S.day ? 'Tre billigste timer i træk' : 'Tre billigste timer, der er tilbage i dag', span(left.t, left.end), `${kr(left.v)} kr./kWh i snit. Bedst til opvask, vask og opladning`)] : []));
  table($('dayTbl'), ['Time', 'Kr./kWh'], rows.map(d => [span(d.t, d.t + H), kr(d.v)]));
}
function fact(k, t, sub, c, unit) { const d = document.createElement('div'); d.className = 'fact'; if (c) d.style.setProperty('--c', c); const a = document.createElement('div'), b = document.createElement('div'), p = document.createElement('p'); a.className = 'k'; a.textContent = k; b.className = 't'; b.textContent = t; if (unit) { const u = document.createElement('span'); u.className = 'unit'; u.textContent = ' ' + unit; b.append(u); } p.textContent = sub; d.append(a, b, p); return d; }

// ---------- De næste tre døgn ----------
function renderAhead(now) {
  const pl = PLACES[S.place], box = $('ahead'), from = Math.floor(now / H) * H, to = from + 72 * H, known = S.series.knownEnd();
  const rows = Core.hourly(t => price(pl, t), from, to).map(d => { if (d.t < known) return d; const f = spotFc(d.t); if (!f) return d; const c = v => conv(pl, d.t, v); const v = c(f.v); return v == null ? d : { t: d.t, v, lo: c(f.lo), hi: c(f.hi), fc: true }; });
  const ok = rows.filter(r => r.v != null); if (!ok.length) { $('days').replaceChildren(); return empty(box, waiting()); }
  const W = box.clientWidth, HT = W < 560 ? 280 : 340, l = 42, r = 8, t0 = 34, b = 32;
  const tk = ticks(Math.min(0, ...ok.map(d => d.lo ?? d.v)), Math.max(...ok.map(d => d.hi ?? d.v)), 5), y = v => t0 + (HT - t0 - b) * (1 - (v - tk[0]) / (tk.at(-1) - tk[0])), X = t => l + (W - l - r) * (t - from) / (to - from);
  const s = svg(box, W, HT, 'Elpris time for time de næste 72 timer');
  for (const v of tk) { el('line', { x1: l, x2: W - r, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)' }, s); el('text', { x: l - 8, y: y(v) + 5, 'text-anchor': 'end' }, s, kr(v)); }
  for (let n = 0; n < 4; n++) { const a = Math.max(from, Core.midnight(now, n)), z = Math.min(to, Core.midnight(now, n + 1)); if (n) el('line', { x1: X(a), x2: X(a), y1: 8, y2: HT - b, stroke: 'var(--axis)' }, s); const wd = X(z) - X(a); if (wd > 62) el('text', { x: X(a) + 8, y: 20, class: 's' }, s, cap(n < 2 ? dayName(a) : W < 700 ? WD[Core.dk(a).wd].slice(0, 3) : WD[Core.dk(a).wd])); }
  rows.forEach(d => { const h = Core.dk(d.t).h; if (h === 12 || (W > 700 && h % 6 === 0)) el('text', { x: X(d.t), y: HT - 9, 'text-anchor': 'middle' }, s, Core.pad(h)); });
  const xm = d => X(d.t + H / 2), F = rows.filter(d => d.fc), K = rows.filter(d => !d.fc && d.v != null), line = a => a.map((d, i) => `${i ? 'L' : 'M'}${xm(d).toFixed(1)} ${y(d.v).toFixed(1)}`).join('');
  if (F.length) { el('path', { d: F.map((d, i) => `${i ? 'L' : 'M'}${xm(d)} ${y(d.hi)}`).join('') + [...F].reverse().map(d => `L${xm(d)} ${y(d.lo)}`).join('') + 'Z', fill: 'var(--main)', opacity: .1 }, s); el('path', { d: line(K.length ? [K.at(-1), ...F] : F), fill: 'none', stroke: 'var(--main)', 'stroke-width': 2, 'stroke-dasharray': '5 5', 'stroke-linejoin': 'round' }, s); }
  if (K.length) el('path', { d: line(K), fill: 'none', stroke: 'var(--main)', 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, s);
  const st = Core.stats(ok);
  for (const [d, c, dy] of [[st.lo, 'var(--low)', 22], [st.hi, 'var(--high)', -12]]) { el('circle', { cx: xm(d), cy: y(d.v), r: 6, fill: c, stroke: 'var(--card)', 'stroke-width': 2 }, s); el('text', { x: Math.max(l + 20, Math.min(W - 24, xm(d))), y: y(d.v) + dy, 'text-anchor': 'middle', class: 's', style: 'paint-order:stroke;stroke:var(--card);stroke-width:4px' }, s, kr(d.v)); }
  const cr = el('line', { y1: t0, y2: HT - b, stroke: 'var(--ink)', opacity: 0 }, s), dot = el('circle', { r: 5, fill: 'var(--main)', stroke: 'var(--card)', 'stroke-width': 2, opacity: 0 }, s);
  hover(s, rows.length, x => Math.max(0, Math.min(rows.length - 1, Math.floor((x - l) / (W - l - r) * 72))), i => { const d = rows[i], x = xm(d), yy = d.v == null ? t0 : y(d.v); cr.setAttribute('x1', x); cr.setAttribute('x2', x); cr.setAttribute('opacity', .35); dot.setAttribute('cx', x); dot.setAttribute('cy', yy); dot.setAttribute('opacity', d.v == null ? 0 : 1); return [x, yy, d.v == null ? 'Ingen pris endnu' : kr(d.v) + ' kr./kWh', cap(dayName(d.t)) + ' ' + span(d.t, d.t + H), d.fc ? `Prognose, typisk ${kr(d.lo)} til ${kr(d.hi)}` : '']; }, () => { cr.setAttribute('opacity', 0); dot.setAttribute('opacity', 0); });
  $('aheadNote').textContent = known >= to ? `Offentliggjorte priser for ${pl.name}` : `Fastlagt til ${dayName(known - 1)} kl. 24. ` + (F.length ? 'Derefter prognose' : S.err.weather ? 'Prognosen kan ikke hentes lige nu' : 'Prognose beregnes');
  legend($('aheadLegend'), [['', 'Fastlagt pris', 'l'], ...(F.length ? [['', S.fc.wx ? 'Prognose ud fra vind, sol og temperatur' : 'Prognose ud fra de seneste døgns priser (vejrdata mangler)', 'l d'], ['background:var(--main);opacity:.15', 'Typisk udsving']] : [])], F.length ? `Prognosen har ramt ${kr(S.fc.mae * 1.25)} kr./kWh ved siden af i snit de seneste to uger` : '');
  $('days').replaceChildren(...[0, 1, 2, 3].map(n => { const a = Core.midnight(now, n), z = Core.midnight(now, n + 1), q = Core.stats(rows.filter(d => d.t >= a && d.t < z)); if (!q) return null; const e = document.createElement('div'); const add = (tag, t) => { const x = document.createElement(tag); x.textContent = t; e.append(x); return x; }; const part = q.n < (z - a) / H; add('b', cap(n < 2 ? dayName(a) : WD[Core.dk(a).wd]) + (part ? (n ? ` til kl. ${hm(to)}` : ` fra kl. ${hm(from)}`) : '')); add('span', `Snit ${kr(q.avg)}` + (rows.some(d => d.fc && d.t >= a && d.t < z) ? ', prognose' : '')); add('span', `Lavest ${kr(q.lo.v)} kl. ${hm(q.lo.t)}`); add('span', `Højest ${kr(q.hi.v)} kl. ${hm(q.hi.t)}`); return e; }).filter(Boolean));
  table($('aheadTbl'), ['Time', 'Kr./kWh', 'Type'], rows.map(d => [`${cap(WD[Core.dk(d.t).wd])} ${span(d.t, d.t + H)}`, kr(d.v), d.v == null ? '' : d.fc ? 'Prognose' : 'Fastlagt']));
}

// ---------- Året ----------
function renderYear(now) {
  const pl = PLACES[S.place], y0 = Core.yearStart(now), yr = Core.dk(now).y, box = $('months');
  seg($('segYear'), [['ytd', `${yr} til dato`], ['12m', 'Seneste 12 måneder']], S.year, v => { S.year = v; render(); });
  if (!S.yearReady) { $('yearFacts').replaceChildren(); return empty(box, S.err.prices ? waiting() : S.err.year ? 'Årets priser kan ikke hentes lige nu. Der prøves igen automatisk.' : 'Henter årets priser'); }
  const from = S.year === 'ytd' ? y0 : Core.midnight(now, -365), to = Math.floor(now / H) * H + H;
  const rows = cached('yr' + S.year + pl.id + S.mode + to, () => Core.hourly(t => price(pl, t), from, to)), st = Core.stats(rows); if (!st) return empty(box, waiting());
  const when = d => `${date(d.t)} ${span(d.t, d.t + H)}`, a = fact(S.year === 'ytd' ? `Gennemsnit ${yr}` : 'Gennemsnit', kr(st.avg), `${date(from)} til i dag`, '', 'kr./kWh'); a.classList.add('avg');
  $('yearFacts').replaceChildren(a, fact('Laveste timepris', kr(st.lo.v), when(st.lo), 'var(--low)', 'kr./kWh'), fact('Højeste timepris', kr(st.hi.v), when(st.hi), 'var(--high)', 'kr./kWh'));
  const M = new Map(); for (const d of rows) { const p = Core.dk(d.t), k = p.y * 12 + p.m; (M.get(k) || M.set(k, []).get(k)).push(d); }
  const ms = [...M].map(([k, r]) => ({ k, m: k % 12, y: Math.floor(k / 12), ...Core.stats(r) })).filter(m => m.n);
  const W = box.clientWidth, HT = 250, l = 42, r = 4, t0 = 26, b = 28, tk = ticks(Math.min(0, ...ms.map(m => m.avg)), Math.max(...ms.map(m => m.avg), .1)), y = v => t0 + (HT - t0 - b) * (1 - (v - tk[0]) / (tk.at(-1) - tk[0]));
  const n = Math.max(ms.length, S.year === 'ytd' ? 12 : 1), sl = (W - l - r) / n, bw = Math.min(24, sl * .6), s = svg(box, W, HT, `Gennemsnitlig elpris pr. måned. Samlet gennemsnit ${kr(st.avg)} kr. pr. kWh`);
  for (const v of tk) { el('line', { x1: l, x2: W - r, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)' }, s); el('text', { x: l - 8, y: y(v) + 5, 'text-anchor': 'end' }, s, kr(v)); }
  const lo = ms.reduce((a, c) => c.avg < a.avg ? c : a), hi = ms.reduce((a, c) => c.avg > a.avg ? c : a);
  const ps = ms.map((m, i) => { const x = l + sl * (i + .5); el('text', { x, y: HT - 7, 'text-anchor': 'middle' }, s, W < 560 ? MO[m.m][0].toUpperCase() : cap(MO[m.m].slice(0, 3))); if (ms.length > 1 && (m === lo || m === hi)) el('text', { x, y: y(Math.max(m.avg, st.avg)) - 7, 'text-anchor': 'middle', class: 's' }, s, kr(m.avg)); return el('path', { d: roundBar(x - bw / 2, bw, y(0), y(m.avg)), fill: 'var(--main)' }, s); });
  el('line', { x1: l, x2: W - r, y1: y(st.avg), y2: y(st.avg), stroke: 'var(--ink2)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, s);
  el('text', { x: W - r, y: 14, 'text-anchor': 'end' }, s, `Stiplet: gennemsnit ${kr(st.avg)}`);
  const clr = () => ps.forEach(p => p.removeAttribute('opacity'));
  hover(s, ms.length, x => Math.floor((x - l) / sl), i => { clr(); ps[i].setAttribute('opacity', .75); const m = ms[i]; return [l + sl * (i + .5), y(Math.max(0, m.avg)), kr(m.avg) + ' kr./kWh', cap(MO[m.m]) + ' ' + m.y, `Laveste time ${kr(m.lo.v)}, højeste ${kr(m.hi.v)}`]; }, clr);
  table($('yearTbl'), ['Måned', 'Snit', 'Laveste time', 'Højeste time'], ms.map(m => [`${cap(MO[m.m])} ${m.y}`, kr(m.avg), kr(m.lo.v), kr(m.hi.v)]));
}

// ---------- Samlet visning ----------
const waiting = () => S.err.prices ? 'Priserne kan ikke hentes lige nu. Der prøves igen automatisk.' : S.err.tariffs && !S.tariffs.length && S.mode === 'total' ? 'Tarifferne kan ikke hentes lige nu. Vælg Kun spotpris for at se markedsprisen.' : 'Henter priser';
let lastQ = 0;
function render() {
  const now = Date.now(), dkey = Core.isoDay(now); if (render.day !== dkey) { memo.clear(); render.day = dkey; }
  lastQ = Math.floor(now / Q);
  const set = (k, v) => { S[k] = v; store.set(k, v); render(); };
  seg($('segPlace'), PLACES.map((p, i) => [i, p.name]), S.place, v => set('place', v));
  seg($('segMode'), [['total', 'Samlet pris'], ['spot', 'Kun spotpris']], S.mode, v => set('mode', v));
  for (const f of [renderPlaces, renderNear, renderDay, renderAhead, renderYear]) f(now);
  clock();
  const al = $('alert'), stale = S.series.at(now) == null || now - S.fetched > 36 * H; off = navigator.onLine === false; al.hidden = !(off || S.err.prices || S.err.tariffs);
  if (!al.hidden) al.textContent = off && !stale ? `Du er offline. Du ser priser hentet ${date(S.fetched)} kl. ${hm(S.fetched)}.` : S.err.prices ? (stale ? 'Kunne ikke hente elpriser. Tjek din internetforbindelse, eller prøv igen om lidt.' : `Kunne ikke hente nye tal. Du ser priser hentet ${date(S.fetched)} kl. ${hm(S.fetched)}.`) : S.tariffs.length ? 'Kunne ikke hente nye tariffer. De senest hentede bruges.' : 'Kunne ikke hente tariffer, så samlet pris kan ikke vises.';
  $('srcNote').textContent = 'Priser og tariffer kommer fra Energi Data Service (Energinet), vejrdata fra Open-Meteo.' + (S.fetched ? ` Senest opdateret ${date(S.fetched)} kl. ${hm(S.fetched)}.` : '') + (S.backup ? ' Nye spotpriser hentes lige nu som timepriser fra elprisenligenu.dk.' : '');
}
function clock() { const n = Date.now(), p = Core.dk(n); $('clock').textContent = `${cap(WD[p.wd])} ${p.d}. ${MO[p.m]}, kl. ${hm(n)}`; }
PLACES.forEach((pl, i) => { const l = document.createElement('label'), s = document.createElement('span'), n = document.createElement('input'); n.type = 'number'; n.step = '0.1'; n.min = '0'; n.inputMode = 'decimal'; n.value = pl.fee || 0; n.oninput = () => { pl.fee = Math.max(0, parseFloat(n.value) || 0); store.set('fees', PLACES.map(p => p.fee || 0)); memo.clear(); render(); }; s.append(n, 'øre/kWh'); l.append(`${pl.kind} i ${pl.name}`, s); $('fees').append(l); });

// ---------- Hentning ----------
async function json(url) { if (url.startsWith('null')) throw new Error('kræver server'); const c = new AbortController(), t = setTimeout(() => c.abort(), 45000); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error(r.status + ' ' + url); return await r.json(); } finally { clearTimeout(t); } }
const qs = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
let file = null; // data.json fornyes af GitHub Actions og bruges, når siden ikke kan nå Energi Data Service
const dataFile = () => file || (file = EDS ? json(new URL('data.json', location.href).href) : Promise.reject(new Error('kræver server')));
async function prices(from, to) {
  const r = await json(EDS + 'DayAheadPrices?' + qs({ start: Core.localStamp(from), end: Core.localStamp(to), filter: '{"PriceArea":["DK1"]}', columns: 'TimeUTC,DayAheadPriceDKK', sort: 'TimeUTC asc', limit: 0 }));
  return r.records.filter(x => x.DayAheadPriceDKK != null).map(x => [Date.parse(x.TimeUTC + 'Z'), +x.DayAheadPriceDKK, Q]);
}
async function backup(from, now) { // reservekilde uden server: timepriser, én fil pr. dag
  const start = Math.max(from, Core.midnight(now, -120)), days = []; for (let t = start; t < Core.midnight(now, 2); t = Core.midnight(t, 1)) days.push(t);
  const day = async t => { const [y, m, d] = Core.isoDay(t).split('-'); return (await json(`https://www.elprisenligenu.dk/api/v1/prices/${y}/${m}-${d}_DK1.json`)).map(x => [Date.parse(x.time_start), x.DKK_per_kWh * 1000, Date.parse(x.time_end) - Date.parse(x.time_start)]); };
  const out = []; for (let i = 0; i < days.length; i += 8) for (const x of await Promise.allSettled(days.slice(i, i + 8).map(day))) if (x.status === 'fulfilled') out.push(...x.value);
  return out;
}
const savePrices = () => store.set('prices', { t0: S.series.t0, v: S.series.v, at: S.fetched, coarse: S.coarse });
const WX = [[55.6, 7.6], [54.4, 9.0], [56.8, 9.8]]; // Horns Rev, Slesvig og Himmerland: repræsenterer vind og sol i DK1 og Nordtyskland
async function weather() {
  const r = await json('https://api.open-meteo.com/v1/forecast?' + qs({ latitude: WX.map(p => p[0]).join(), longitude: WX.map(p => p[1]).join(), hourly: 'wind_speed_80m,shortwave_radiation,temperature_2m', wind_speed_unit: 'ms', timezone: 'GMT', past_days: 88, forecast_days: 5 }));
  const m = new Map(); r[0].hourly.time.forEach((t, i) => { const w = r.map(p => p.hourly.wind_speed_80m[i]), s = r.map(p => p.hourly.shortwave_radiation[i]), c = r.map(p => p.hourly.temperature_2m[i]); if ([...w, ...s, ...c].every(x => x != null)) m.set(Date.parse(t + ':00Z'), { wind: w, sun: (s[1] + s[2]) / 2, temp: (c[1] + c[2]) / 2 }); });
  return m;
}
function computeForecast() {
  const wx = S.weather || (S.err.weather ? { get: () => ({ wind: [7, 7, 7], sun: 0, temp: 5, flat: true }) } : null);
  if (!wx || S.series.firstKnown() > Date.now() - 40 * D) return;
  const key = S.series.knownEnd() + '|' + (S.weather ? S.wxAt : 'rytme'); if (key === S.fcKey) return; S.fcKey = key;
  const f = Core.forecast(S.series, wx, Date.now() + 74 * H); S.fc = f && { wx: !!S.weather, mae: f.mae, map: new Map(f.rows.map(r => [r.t, r])) }; memo.clear(); render();
}
let busy = false;
async function load(force) {
  if (busy) return; busy = true; file = null; const now = Date.now();
  try {
    const jobs = [];
    if (force || now - S.tarAt > 12 * H || !S.tariffs.length) jobs.push((async () => {
      try { const r = await json(EDS + 'DatahubPricelist?' + qs({ filter: JSON.stringify({ GLN_Number: [Core.ENERGINET, ...PLACES.map(p => p.gln)], ChargeTypeCode: ['40000', '41000', 'EA-001', ...PLACES.map(p => p.code)] }), sort: 'ValidFrom desc', limit: 0 })); const lim = Core.isoDay(now - 370 * D), t = Core.parseTariffs(r.records).filter(x => x.to >= lim); if (!t.length) throw new Error('ingen tariffer'); S.tariffs = t; S.tarAt = now; S.err.tariffs = false; store.set('tariffs', { list: t, at: now }); }
      catch (e) { try { const f = await dataFile(); if (f.at > S.tarAt) { S.tariffs = f.tariffs; S.tarAt = f.at; store.set('tariffs', { list: f.tariffs, at: f.at }); } } catch { } console.warn(e); S.err.tariffs = !S.tariffs.some(t => t.from <= Core.isoDay(now) && t.to > Core.isoDay(now)); } memo.clear(); render(); })());
    if (force || now - S.wxAt > 3 * H) jobs.push(weather().then(m => { S.weather = m; S.wxAt = now; S.err.weather = false; }, e => { console.warn(e); S.err.weather = true; }));
    jobs.push((async () => {
      const oldest = Core.midnight(now, -366), kn = S.series.v.length ? S.series.knownEnd() : 0, from = kn ? Core.midnight(Math.min(kn, now, S.coarse || Infinity), -1) : Core.midnight(now, -31);
      try {
        const rows = await prices(from, Core.midnight(now, 3)); if (!rows.length) throw new Error('ingen priser'); S.series.add(rows); S.coarse = null; S.backup = false; S.err.prices = false; S.fetched = now;
      } catch (e) { console.warn(e); let kn0 = kn, fileAt = 0;
        try { const f = await dataFile(), s = new Core.Series(f.t0, f.v); S.series.add(f.v.map((v, i) => [f.t0 + i * Q, v, Q]).filter(x => x[1] != null)); kn0 = S.series.knownEnd(); fileAt = f.at; if (S.coarse && s.knownEnd() >= S.coarse) S.coarse = s.knownEnd() >= kn0 ? null : s.knownEnd(); } catch (e1) { console.warn(e1); }
        try { const kn1 = kn0 || Core.midnight(now, -31), rows = kn1 >= Core.midnight(now, 2) ? [] : await backup(kn1, now); S.series.add(rows.filter(x => S.series.at(x[0]) == null)); if (S.series.at(now) == null) throw new Error('ingen aktuel pris'); if (rows.length && !S.coarse) S.coarse = kn1; S.backup = S.coarse != null; S.err.prices = false; S.fetched = rows.length ? now : fileAt || S.fetched; } catch (e2) { console.warn(e2); S.err.prices = true; } }
      memo.clear(); render(); savePrices();
      if (S.series.firstKnown() > oldest + D && !S.backup && !S.err.prices) { try { S.series.add(await prices(oldest, S.series.firstKnown())); } catch (e) { console.warn(e); } }
      S.series.trim(oldest); S.yearReady = S.series.firstKnown() < Core.midnight(now, -360); S.err.year = !S.yearReady; memo.clear(); savePrices();
    })());
    await Promise.all(jobs); render(); computeForecast();
  } finally { busy = false; }
}
S.yearReady = S.series.v.length > 0 && S.series.firstKnown() < Core.midnight(Date.now(), -360);
$('reload').onclick = async e => { const b = e.target; b.disabled = true; b.textContent = 'Henter'; await load(true); b.disabled = false; b.textContent = 'Hent nye tal'; };
let lastTry = Date.now();
function tick() {
  const n = Date.now(), p = Core.dk(n); clock(); if (Math.floor(n / Q) !== lastQ) render();
  const missing = p.h * 60 + p.min >= 770 && S.series.knownEnd() < Core.midnight(n, 2); // morgendagens priser kommer omkring kl. 13
  if (n - lastTry > (missing || S.err.prices || S.err.tariffs || S.err.year || S.err.weather ? 5 : 60) * 6e4) { lastTry = n; load(); }
}
setInterval(tick, 5000); document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
addEventListener('online', () => { lastTry = Date.now(); load(); }); addEventListener('offline', render);
if ('serviceWorker' in navigator && EDS) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
let rw = innerWidth, rt; addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; clearTimeout(rt); rt = setTimeout(render, 120); } });
render(); load(); document.fonts && document.fonts.ready.then(render);
})();
