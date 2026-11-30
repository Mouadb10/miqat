/* Prayer time calculation (offline). Standard astronomical method (same formulas as PrayTimes.org).
   PT.times(date, {lat, lng, method, adj}) -> minutes after local midnight for fajr, sunrise, dhuhr, asr, maghrib, isha. */
(function () {
  'use strict';
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const sin = d => Math.sin(rad(d)), cos = d => Math.cos(rad(d)), tan = d => Math.tan(rad(d));
  const asin = x => deg(Math.asin(x)), acos = x => deg(Math.acos(Math.max(-1, Math.min(1, x)))), atan2 = (y, x) => deg(Math.atan2(y, x)), acot = x => deg(Math.atan(1 / x));
  const fix = (a, b) => { a = a - b * Math.floor(a / b); return a < 0 ? a + b : a; };
  const fixA = a => fix(a, 360), fixH = h => fix(h, 24);

  // fajr / isha angles (isha may be minutes after maghrib); adj = default minute adjustments
  const METHODS = {
    morocco: { fajr: 19, isha: 17, adj: { dhuhr: 5, maghrib: 5 } },     // وزارة الأوقاف المغربية
    mwl: { fajr: 18, isha: 17, adj: {} },
    egypt: { fajr: 19.5, isha: 17.5, adj: {} },
    makkah: { fajr: 18.5, isha: '90min', adj: {} },
    isna: { fajr: 15, isha: 15, adj: {} },
    algeria: { fajr: 18, isha: 17, adj: { maghrib: 3 } },
    tunisia: { fajr: 18, isha: 18, adj: {} },
    france: { fajr: 12, isha: 12, adj: {} },
    karachi: { fajr: 18, isha: 18, adj: {} }
  };

  function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }
  function sunPos(jd) {
    const D = jd - 2451545.0, g = fixA(357.529 + 0.98560028 * D), q = fixA(280.459 + 0.98564736 * D);
    const L = fixA(q + 1.915 * sin(g) + 0.020 * sin(2 * g)), e = 23.439 - 0.00000036 * D;
    const RA = atan2(cos(e) * sin(L), cos(L)) / 15;
    return { decl: asin(sin(e) * sin(L)), eqt: q / 15 - fixH(RA) };
  }

  function times(date, opt) {
    const lat = +opt.lat, lng = +opt.lng, M = METHODS[opt.method] || METHODS.morocco;
    const y = date.getFullYear(), mo = date.getMonth() + 1, d = date.getDate();
    const tz = -new Date(y, mo - 1, d, 12).getTimezoneOffset() / 60;
    const jd = julian(y, mo, d) - lng / (15 * 24);
    const mid = t => fixH(12 - sunPos(jd + t).eqt);
    const angleTime = (angle, t, ccw) => {
      const s = sunPos(jd + t), noon = mid(t);
      const T = acos((-sin(angle) - sin(s.decl) * sin(lat)) / (cos(s.decl) * cos(lat))) / 15;
      return noon + (ccw ? -T : T);
    };
    const asrTime = (factor, t) => { const s = sunPos(jd + t); return angleTime(-acot(factor + tan(Math.abs(lat - s.decl))), t); };
    // first guess in day-portions, then one refinement pass
    let r = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, sunset: 18, isha: 18 };
    for (let i = 0; i < 2; i++) {
      const p = k => r[k] / 24;
      r = {
        fajr: angleTime(M.fajr, p('fajr'), true),
        sunrise: angleTime(0.833, p('sunrise'), true),
        dhuhr: mid(p('dhuhr')),
        asr: asrTime(opt.asr === 'hanafi' ? 2 : 1, p('asr')),
        sunset: angleTime(0.833, p('sunset')),
        isha: typeof M.isha === 'number' ? angleTime(M.isha, p('isha')) : 0
      };
    }
    if (typeof M.isha !== 'number') r.isha = r.sunset + parseInt(M.isha) / 60;
    const adj = Object.assign({}, M.adj, opt.adj || {});
    const out = {};
    const map = { fajr: 'fajr', sunrise: 'sunrise', dhuhr: 'dhuhr', asr: 'asr', maghrib: 'sunset', isha: 'isha' };
    for (const k in map) {
      const h = r[map[k]] + tz - lng / 15;
      out[k] = Math.round(fixH(h) * 60) + (+adj[k] || 0);
    }
    return out;
  }
  window.PT = { times, METHODS };
})();
