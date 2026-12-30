// node snapshot.mjs henter et års priser og alle tariffer til src/snapshot.json (indbygget startdata)
import { writeFileSync } from 'node:fs'; import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('./src/core.js'), B = 'https://api.energidataservice.dk/dataset/', now = Date.now();
const get = async (d, q) => (await (await fetch(B + d + '?' + new URLSearchParams(q))).json()).records;
const [p, t] = await Promise.all([
  get('DayAheadPrices', { start: C.localStamp(C.midnight(now, -366)), end: C.localStamp(C.midnight(now, 3)), filter: '{"PriceArea":["DK1"]}', columns: 'TimeUTC,DayAheadPriceDKK', sort: 'TimeUTC asc', limit: 0 }),
  get('DatahubPricelist', { filter: JSON.stringify({ GLN_Number: [C.ENERGINET, '5790000392261', '5790000681327'], ChargeTypeCode: ['40000', '41000', 'EA-001', 'C', 'RAH-C'] }), sort: 'ValidFrom desc', limit: 0 })]);
const s = new C.Series(); s.add(p.filter(x => x.DayAheadPriceDKK != null).map(x => [Date.parse(x.TimeUTC + 'Z'), +x.DayAheadPriceDKK, C.Q]));
const lim = C.isoDay(now - 370 * C.D), tariffs = C.parseTariffs(t).filter(x => x.to >= lim);
if (!s.v.length || !tariffs.length) throw new Error('tomt svar');
writeFileSync(new URL('src/snapshot.json', import.meta.url), JSON.stringify({ t0: s.t0, v: s.v, at: now, tariffs }));
console.log(s.v.length, 'kvarterer,', s.v.filter(x => x == null).length, 'huller,', tariffs.length, 'tariffer');
