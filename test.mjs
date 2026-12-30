// node test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('./src/core.js');
const u = s => Date.parse(s + 'Z');
// tidszone inkl. skift i begge retninger, holdt op mod Intl
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Copenhagen', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
for (let t = u('2025-12-01T00:00'); t < u('2028-01-05T00:00'); t += C.H) {
  const p = Object.fromEntries(fmt.formatToParts(t).map(x => [x.type, x.value]));
  assert.equal(C.localStamp(t), `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`);
  assert.equal(C.localStamp(C.midnight(t)), C.isoDay(t) + 'T00:00');
}
assert.equal((C.midnight(u('2026-03-29T10:00'), 1) - C.midnight(u('2026-03-29T10:00'))) / C.H, 23);
assert.equal((C.midnight(u('2026-10-25T10:00'), 1) - C.midnight(u('2026-10-25T10:00'))) / C.H, 25);
assert.equal(C.yearStart(u('2026-12-31T23:30')), u('2026-12-31T23:00'));
// prisopbygning
const rec = (g, c, p, x = {}) => ({ GLN_Number: g, ChargeType: 'D03', ChargeTypeCode: c, ValidFrom: '2026-01-01T00:00:00', ValidTo: '2027-01-01T00:00:00', Price1: p, ...x });
const tf = C.parseTariffs([rec('1', 'C', .1, { Price18: .4 }), rec('1', 'C', .2, { ValidFrom: '2026-12-01T00:00:00' }), rec(C.ENERGINET, '40000', .043), rec(C.ENERGINET, '41000', .072), rec(C.ENERGINET, 'EA-001', .008)]);
const pl = { gln: '1', code: 'C', fee: 5 };
let p = C.parts(tf, pl, u('2026-11-10T16:00'), 1000); // kl. 17 dansk tid = Price18
assert.ok(Math.abs(p.total - ((1 + .4 + .115 + .008) * 1.25 + .05)) < 1e-9);
assert.ok(Math.abs(C.parts(tf, pl, u('2026-12-10T16:00'), 1000).grid - .2) < 1e-9); // nyeste sats vinder
assert.equal(C.parts(tf, pl, u('2027-01-10T16:00'), 1000).total, null); // ingen sats = ingen gættet pris
// serie
const s = new C.Series(); s.add([[C.H * 10, 100, C.H]]); s.add([[C.H * 8, -5, C.Q]]);
assert.equal(s.at(C.H * 8), -5); assert.equal(s.at(C.H * 9), null); assert.equal(s.at(C.H * 10 + C.Q * 3), 100); assert.equal(s.knownEnd(), C.H * 11);
// billigste vindue
assert.equal(C.bestWindow([5, 1, 2, 1, 9].map((v, i) => ({ t: i * C.H, v })), 3).t, C.H);
// farver følger døgnets eget spænd
const day = { lo: { v: .4 }, hi: { v: 2.1 } };
assert.deepEqual([.5, 1.2, 2.0].map(v => C.level(v, day)), ['low', 'mid', 'high']); assert.equal(C.level(1, { lo: { v: 1 }, hi: { v: 1.1 } }), 'mid');
// råd: billige timer, der er gået, må aldrig foreslås
const T = u('2026-12-30T10:20'), pf = m => t => t < u('2026-12-30T23:00') ? m[C.dk(t).h] : null, K = u('2026-12-30T23:00');
let ad = C.advice(pf([.1, .1, .1, ...Array(18).fill(2), .9, .8, .9]), T, K); assert.ok(ad.wait && ad.best.t === u('2026-12-30T20:00') && ad.best.t > T);
ad = C.advice(pf([.1, .1, .1, ...Array(21).fill(1)]), T, K); assert.equal(ad.wait, false);
assert.equal(C.advice(pf(Array(24).fill(1)), u('2026-12-30T21:30'), K), null);
// prognosemodel genfinder en kendt sammenhæng
const w = new Map(), ss = new C.Series(), end = u('2026-12-29T23:00'); let x = 7; const rows = [];
const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
let wind = 7; for (let t = end - 86 * C.D; t < end + 3 * C.D; t += C.H) {
  wind = Math.max(1, Math.min(16, wind + (rnd() - .5) * 2)); w.set(t, { wind: [wind, wind, wind], sun: 0, temp: 4 });
  const pw = (Math.max(3, Math.min(12, wind)) ** 3 - 27) / 1701;
  if (t < end) rows.push([t, 1100 - 800 * pw + 150 * Math.cos(C.dk(t).h / 24 * 6.283 - 5), C.H]);
}
ss.add(rows); const fc = C.forecast(ss, w, end + 48 * C.H);
assert.equal(fc.rows.length, 48); assert.ok(fc.mae < .06, 'mae ' + fc.mae);
// sol: middag midsommer ~57°, midnat vinter under horisonten
assert.ok(Math.abs(C.sun(u('2026-06-21T11:22'), 55.7, 9.6) - 57.7) < .5); assert.ok(C.sun(u('2026-12-21T23:00'), 55.7, 9.6) < -50);
console.log('alle test ok, prognose-MAE på syntetiske data', fc.mae.toFixed(3));
