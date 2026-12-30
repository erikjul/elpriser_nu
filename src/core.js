/* Beregningskerne: ingen DOM, ingen netværk. Alle tider er UTC-millisekunder. */
const Core = (() => {
  const Q = 9e5, H = 36e5, D = 864e5;

  // ---- Dansk tid (EU's sommertidsregel) ----
  const lastSunday = (y, m) => { const d = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, d.getUTCDate() - d.getUTCDay(), 1); };
  const dstCache = {};
  function offset(ts) {
    const y = new Date(ts).getUTCFullYear();
    const c = dstCache[y] || (dstCache[y] = [lastSunday(y, 2), lastSunday(y, 9)]);
    return ts >= c[0] && ts < c[1] ? 2 * H : H;
  }
  function dk(ts) {
    const d = new Date(ts + offset(ts));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), wd: d.getUTCDay() };
  }
  // Midnat dansk tid, `add` dage fra den dag ts falder på
  function midnight(ts, add = 0) {
    const p = dk(ts), u = Date.UTC(p.y, p.m, p.d + add);
    return u - offset(u - H);
  }
  const yearStart = ts => Date.UTC(dk(ts).y, 0, 1) - H;
  const pad = n => String(n).padStart(2, '0');
  const isoDay = ts => { const p = dk(ts); return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`; };
  const localStamp = ts => { const p = dk(ts); return `${isoDay(ts)}T${pad(p.h)}:${pad(p.min)}`; };

  // ---- Prisserie: kvarterspriser i DKK/MWh ekskl. moms ----
  class Series {
    constructor(t0 = 0, v = []) { this.t0 = t0; this.v = v; }
    get end() { return this.t0 + this.v.length * Q; }
    at(ts) { const x = this.v[Math.floor((ts - this.t0) / Q)]; return x == null ? null : x; }
    add(rows) { // rows: [ts, pris, varighed]
      if (!rows.length) return;
      let lo = Infinity, hi = -Infinity;
      for (const r of rows) { lo = Math.min(lo, r[0]); hi = Math.max(hi, r[0] + r[2]); }
      if (!this.v.length) this.t0 = lo;
      if (lo < this.t0) { this.v = new Array((this.t0 - lo) / Q).fill(null).concat(this.v); this.t0 = lo; }
      while (this.end < hi) this.v.push(null);
      for (const [t, p, dur] of rows) for (let s = t; s < t + dur; s += Q) this.v[(s - this.t0) / Q] = Math.round(p * 10) / 10;
    }
    trim(from) { const n = Math.floor((from - this.t0) / Q); if (n > 0) { this.v = this.v.slice(n); this.t0 += n * Q; } }
    // Sidste tidspunkt med sammenhængende kendte priser
    knownEnd() { let i = this.v.length; while (i > 0 && this.v[i - 1] == null) i--; return this.t0 + i * Q; }
    firstKnown() { const i = this.v.findIndex(x => x != null); return i < 0 ? Infinity : this.t0 + i * Q; }
  }

  // ---- Tariffer (DatahubPricelist) ----
  // Tider i datasættet er dansk lokal dato; satserne er kr./kWh ekskl. moms.
  function parseTariffs(records) {
    return records.filter(r => r.ChargeType === 'D03').map(r => ({
      gln: String(r.GLN_Number), code: r.ChargeTypeCode,
      from: r.ValidFrom.slice(0, 10), to: r.ValidTo ? r.ValidTo.slice(0, 10) : '9999-12-31',
      p: Array.from({ length: 24 }, (_, i) => r['Price' + (i + 1)] ?? r.Price1)
    })).sort((a, b) => a.from < b.from ? 1 : -1);
  }
  const dayCache = new Map();
  function rate(tariffs, gln, code, ts) {
    const day = isoDay(ts), key = gln + code + day;
    let hit = dayCache.get(key);
    if (hit === undefined || hit.src !== tariffs) {
      hit = { src: tariffs, t: tariffs.find(t => t.gln === gln && t.code === code && t.from <= day && t.to > day) || null };
      dayCache.set(key, hit);
    }
    return hit.t ? hit.t.p[dk(ts).h] : null;
  }
  const ENERGINET = '5790000432752';
  function parts(tariffs, place, ts, spotMWh) {
    if (spotMWh == null) return null;
    const spot = spotMWh / 1000;
    const grid = rate(tariffs, place.gln, place.code, ts);
    const t = rate(tariffs, ENERGINET, '40000', ts), s = rate(tariffs, ENERGINET, '41000', ts), tax = rate(tariffs, ENERGINET, 'EA-001', ts);
    const fee = (place.fee || 0) / 100;
    const complete = grid != null && t != null && s != null && tax != null;
    const tso = complete ? t + s : null;
    const ex = complete ? spot + grid + tso + tax : null;
    return { spot, grid, tso, tax, vat: complete ? ex * .25 : null, fee, total: complete ? ex * 1.25 + fee : null, spotVat: spot * 1.25 };
  }

  // ---- Aggregering ----
  // price(ts) -> kr./kWh eller null. Returnerer timegennemsnit.
  function hourly(price, from, to) {
    const out = [];
    for (let t = from; t < to; t += H) {
      let s = 0, n = 0;
      for (let q = 0; q < 4; q++) { const x = price(t + q * Q); if (x != null) { s += x; n++; } }
      out.push({ t, v: n ? s / n : null });
    }
    return out;
  }
  function stats(rows) {
    let s = 0, n = 0, lo = null, hi = null;
    for (const r of rows) if (r.v != null) { s += r.v; n++; if (!lo || r.v < lo.v) lo = r; if (!hi || r.v > hi.v) hi = r; }
    return n ? { avg: s / n, lo, hi, n } : null;
  }
  function bestWindow(rows, k) {
    let best = null;
    for (let i = 0; i + k <= rows.length; i++) {
      const w = rows.slice(i, i + k); if (w.some(r => r.v == null)) continue;
      const v = w.reduce((a, r) => a + r.v, 0) / k;
      if (!best || v < best.v) best = { t: w[0].t, end: w[k - 1].t + H, v };
    }
    return best;
  }
  // Billig/middel/dyr ud fra døgnets eget prisspænd. Er døgnet næsten fladt, er alt middel.
  function level(v, day) {
    if (v == null || !day || day.hi.v - day.lo.v < .15) return 'mid';
    const p = (v - day.lo.v) / (day.hi.v - day.lo.v); return p <= 1 / 3 ? 'low' : p >= 2 / 3 ? 'high' : 'mid';
  }
  // Råd om tre timers forbrug: nu eller senere, kun ud fra kendte priser, der ikke er gået
  function advice(price, now, known) {
    const q0 = Math.floor(now / Q) * Q, end = Math.min(known, now + D); let s = 0, n = 0;
    for (let t = q0; t < q0 + 3 * H; t += Q) { const v = price(t); if (v != null) { s += v; n++; } }
    if (n < 12) return null;
    const cur = s / n, best = bestWindow(hourly(price, Math.floor(now / H) * H + H, end), 3);
    const save = best ? cur - best.v : 0;
    return { cur, best, save, wait: save >= Math.max(.1, cur * .1), until: end };
  }
  function quantile(a, p) { const s = [...a].sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * p, f = Math.floor(i); return s[f] + (s[Math.min(f + 1, s.length - 1)] - s[f]) * (i - f); }

  // ---- Prognose: de seneste tre døgns pris på samme tid, justeret for ændring i vind, sol, temperatur og ugedag ----
  const power = v => { const x = Math.max(3, Math.min(12, v)); return (x ** 3 - 27) / (1728 - 27); }; // m/s -> andel af fuld vindproduktion
  const LAGS = [.5, .3, .2], TAU = 24;
  function features(ts, w) {
    const p = dk(ts), we = !w.flat && (p.wd === 0 || p.wd === 6 || holiday(ts)) ? 1 : 0, peak = Math.exp(-((p.h - 18) ** 2) / 8);
    const wp = w.wind.reduce((a, v) => a + power(v), 0) / w.wind.length;
    return [wp, wp * wp, wp * peak, w.sun / 500, w.temp / 10, we, we * peak];
  }
  function easter(y) { const a = y % 19, b = y / 100 | 0, c = y % 100, d = b >> 2, e = b % 4, g = (8 * b + 13) / 25 | 0, h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 19 * l) / 433 | 0, n = (h + l - 7 * m + 90) / 25 | 0; return Date.UTC(y, n - 1, (h + l - 7 * m + 33 * n + 19) % 32); }
  function holiday(ts) {
    const p = dk(ts), md = (p.m + 1) * 100 + p.d; if ([101, 1224, 1225, 1226].includes(md)) return true;
    return [-3, -2, 1, 39, 50].includes(Math.round((Date.UTC(p.y, p.m, p.d) - easter(p.y)) / D));
  }
  function fit(rows, end) { // ridge-regression på døgn-til-døgn-ændringer; nyere timer vejer mest
    const n = 7, A = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n + 1); r[i] = 1; return r; });
    for (const [t, r] of rows) {
      if (t >= end) continue;
      const w = Math.pow(.5, (end - t) / (45 * D));
      for (const L of [1, 2]) {
        const o = rows.get(t - L * D); if (!o) continue;
        const g = r.f.map((x, i) => x - o.f[i]), e = r.v - o.v;
        for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += w * g[i] * g[j]; A[i][n] += w * g[i] * e; }
      }
    }
    for (let i = 0; i < n; i++) for (let r = 0; r < n; r++) if (r !== i) { const k = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= k * A[i][c]; }
    return A.map((r, i) => r[n] / r[i]);
  }
  function predictFrom(rows, weather, end, to) {
    const beta = fit(rows, end), out = [];
    const at = (t, f, back) => { let s = 0, ws = 0; LAGS.forEach((k, j) => { const o = rows.get(t - (back + j) * D); if (o) { ws += k; s += k * (o.v + f.reduce((a, x, i) => a + (x - o.f[i]) * beta[i], 0)); } }); return ws ? s / ws : null; };
    // Afvigelsen i de sidste kendte timer føres videre og klinger af, så overgangen ikke springer
    let gap = 0, n = 0; for (let t = end - 3 * H; t < end; t += H) { const o = rows.get(t), v = o && at(t, o.f, 1); if (v != null) { gap += o.v - v; n++; } }
    gap = n ? gap / n : 0;
    for (let t = end; t < to; t += H) {
      const w = weather.get(t); if (!w) continue;
      const v = at(t, features(t, w), Math.floor((t - end) / D) + 1); if (v != null) out.push({ t, v: v + gap * Math.exp(-(t - end + H) / (TAU * H)) });
    }
    return out;
  }
  // Returnerer {rows:[{t,v,lo,hi}], mae} i kr./kWh spot ekskl. moms, eller null hvis datagrundlaget er for tyndt
  function forecast(series, weather, to) {
    const end = series.knownEnd(), rows = new Map();
    for (const { t, v } of hourly(t => series.at(t), end - 85 * D, end)) { const w = weather.get(t); if (w && v != null) rows.set(t, { v: v / 1000, f: features(t, w) }); }
    if (rows.size < 24 * 28) return null;
    // Tilbagetest: forudsig 48 timer frem fra hver af 14 tidligere dage, kun med priser kendt på det tidspunkt
    const err = [];
    for (let k = 2; k < 16; k++) for (const p of predictFrom(rows, weather, end - k * D, end - (k - 2) * D)) { const x = rows.get(p.t); if (x) err.push(x.v - p.v); }
    const lo = Math.min(0, quantile(err, .1)), hi = Math.max(0, quantile(err, .9));
    return { mae: err.reduce((a, b) => a + Math.abs(b), 0) / err.length, rows: predictFrom(rows, weather, end, to).map(r => ({ ...r, lo: r.v + lo, hi: r.v + hi })) };
  }

  // Solens højde i grader (tilnærmet), til himlen på forsiden
  function sun(ts, lat, lon) {
    const r = Math.PI / 180, d = ts / D - 10957.5, g = (357.529 + .98560028 * d) * r, q = 280.459 + .98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = 23.439 * r;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const ha = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * r - ra;
    return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) / r;
  }
  return { Q, H, D, dk, midnight, yearStart, isoDay, localStamp, pad, Series, parseTariffs, parts, hourly, stats, bestWindow, level, advice, quantile, forecast, sun, ENERGINET };
})();
if (typeof module !== 'undefined') module.exports = Core;
