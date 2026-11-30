/* ميقات (Miqat): a day planner built around the five prayers.
   Local-first: everything is saved on the device right away, and synced to Supabase when signed in with Google.
   Same Supabase project + Google account as "Your Love", so shared couple items can show up in the day. */
(() => {
'use strict';

// ---------- utils ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = dayOf(s); d.setDate(d.getDate() + n); return isoDay(d); };
const todayISO = () => isoDay(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const fm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- language ----------
const LANGS = { dar: 0, ar: 1, en: 2 };
let LANG = 'dar';
function T(key, ...vars) {
  let s = key;
  if (LANG !== 'dar') { const row = (window.MIQAT_I18N || {})[key]; if (row) s = row[LANGS[LANG] - 1] || key; }
  vars.forEach((v, i) => { s = s.split('{' + i + '}').join(v); });
  return s;
}
const isEN = () => LANG === 'en';
const locale = () => isEN() ? 'en-GB' : 'ar-MA';
function dur(d) {
  d = Math.round(d);
  if (isEN()) return d >= 60 ? Math.floor(d / 60) + 'h' + (d % 60 ? ' ' + d % 60 + 'm' : '') : d + 'm';
  return d >= 60 ? Math.floor(d / 60) + 'س' + (d % 60 ? ' ' + d % 60 + 'د' : '') : d + 'د';
}

// ---------- prayers ----------
const PRAYERS = [
  { id: 'fajr', n: 'الفجر', g: 'g-fajr', ic: 'moonrise', s: 'فج' },
  { id: 'dhuhr', n: 'الظهر', g: 'g-dhuhr', ic: 'sun', s: 'ظه' },
  { id: 'asr', n: 'العصر', g: 'g-asr', ic: 'sunhalf', s: 'عص' },
  { id: 'maghrib', n: 'المغرب', g: 'g-maghrib', ic: 'sunset', s: 'مغ' },
  { id: 'isha', n: 'العشاء', g: 'g-isha', ic: 'moon', s: 'عش' }
];
const pName = (id, date) => id === 'dhuhr' && date && dayOf(date).getDay() === 5 && settings().jumua !== false ? T('الجمعة') : T(PRAYERS.find(p => p.id === id).n);
const CITIES = [
  ['آسفي', 'Safi', 32.2994, -9.2372], ['الدار البيضاء', 'Casablanca', 33.5731, -7.5898], ['الرباط', 'Rabat', 34.0209, -6.8416],
  ['مراكش', 'Marrakech', 31.6295, -7.9811], ['فاس', 'Fes', 34.0181, -5.0078], ['طنجة', 'Tangier', 35.7595, -5.834],
  ['أكادير', 'Agadir', 30.4278, -9.5981], ['مكناس', 'Meknes', 33.8935, -5.5473], ['وجدة', 'Oujda', 34.6814, -1.9086],
  ['تطوان', 'Tetouan', 35.5785, -5.3684], ['الجديدة', 'El Jadida', 33.2316, -8.5007], ['القنيطرة', 'Kenitra', 34.261, -6.5802],
  ['بني ملال', 'Beni Mellal', 32.3373, -6.3498], ['العيون', 'Laayoune', 27.1253, -13.1625], ['الصويرة', 'Essaouira', 31.5085, -9.7595], ['الناظور', 'Nador', 35.1681, -2.9335]
];
const ptCache = {};
function prayerTimes(date) {
  const st = settings(), key = date + '|' + st.lat + '|' + st.lng + '|' + st.method + '|' + st.asr + '|' + JSON.stringify(st.adj || {});
  if (!ptCache[key]) ptCache[key] = window.PT.times(dayOf(date), { lat: st.lat, lng: st.lng, method: st.method, asr: st.asr, adj: st.adj });
  return ptCache[key];
}

// ---------- storage ----------
const KEY = 'miqat.v1';
const DEF_SETTINGS = { id: 'settings', type: 'settings', lang: 'dar', theme: 'auto', city: 'آسفي', lat: 32.2994, lng: -9.2372, method: 'morocco', asr: 'std', adj: {}, jumua: true,
  notify: false, prayAlert: 0, lists: ['شخصي', 'خدمة', 'الدار'], link: { tasks: true, pets: true, out: true, sess: true, occ: true }, updated_at: 0 };
const blank = () => ({ recs: {}, meta: { dirty: {}, lastPull: null, onboarded: false, localOnly: false } });
let DB = blank();
try { const raw = localStorage.getItem(KEY); if (raw) { const p = JSON.parse(raw); DB = { recs: p.recs || {}, meta: Object.assign(blank().meta, p.meta || {}) }; } } catch (e) { console.warn('load failed', e); }
let saveWarned = false;
function save() { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { if (!saveWarned) { saveWarned = true; toast(T('ما قدرتش نحفظ فالتلفون')); } } }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const live = r => r && !r.deleted;
const recs = type => Object.values(DB.recs).filter(r => r.type === type && live(r));
const rec = id => live(DB.recs[id]) ? DB.recs[id] : null;
function put(type, data, id) {
  id = id || type + ':' + uuid();
  const cur = DB.recs[id];
  const r = Object.assign(cur && !cur.deleted ? cur : { id, type, created_at: Date.now() }, data, { id, type, deleted: false, updated_at: Date.now() });
  DB.recs[id] = r; DB.meta.dirty[id] = 1; save(); scheduleSync();
  return r;
}
function del(id) { const r = DB.recs[id]; if (!r) return; r.deleted = true; r.updated_at = Date.now(); DB.meta.dirty[id] = 1; save(); scheduleSync(); }
const settings = () => Object.assign({}, DEF_SETTINGS, DB.recs.settings && !DB.recs.settings.deleted ? DB.recs.settings : {});
const setSettings = patch => { put('settings', Object.assign(settings(), patch), 'settings'); Object.keys(ptCache).forEach(k => delete ptCache[k]); };

// ---------- blocks (planned items) ----------
// block: {ti, e, c, mode:'prayer'|'time'|'allday'|'inbox', side:'before'|'after', a:prayerId, o:minutes, at:minutes, d:duration,
//         date, rep:'once'|'day'|'days'|'week'|'month', days:[0..6], until, alerts:[minutesBefore], notes, subs:[{t,done}], habit, skips:[date]}
function occurs(b, date) {
  if (b.mode === 'inbox') return false;
  if (date < b.date) return false;
  if (b.until && date > b.until) return false;
  if ((b.skips || []).includes(date)) return false;
  const d = dayOf(date), s = dayOf(b.date);
  switch (b.rep) {
    case 'day': return true;
    case 'days': return (b.days || []).includes(d.getDay());
    case 'week': return d.getDay() === s.getDay();
    case 'month': return d.getDate() === s.getDate();
    default: return date === b.date;
  }
}
function startOf(b, date) {
  if (b.mode === 'time') return b.at;
  if (b.mode === 'prayer') { const pt = prayerTimes(date); return pt[b.a] + (b.side === 'before' ? -b.o : b.o); }
  return null;
}
const doneId = (b, date) => `done:${b.id}:${date}`;
const isDone = (b, date) => !!rec(doneId(b, date));
function relText(b, date) {
  if (b.mode === 'prayer') return b.o === 0 ? (b.side === 'before' ? T('قبل {0} مباشرة', pName(b.a, date)) : T('مع {0}', pName(b.a, date))) : T(b.side === 'before' ? '{0} قبل {1}' : '{0} بعد {1}', dur(b.o), pName(b.a, date));
  if (b.mode === 'time') return T('ساعة محددة');
  return '';
}
const repText = b => ({ once: '', day: T('كل نهار'), days: (b.days || []).map(i => T(WD[i])).join('، '), week: T('كل سيمانة'), month: T('كل شهر') })[b.rep || 'once'];
const WD = ['الحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WD1 = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const WD1EN = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// ---------- colors & icons ----------
const ENERGY = [['○', 'بلا'], ['🔋', 'خفيفة'], ['⚡', 'متوسطة'], ['⚡⚡', 'تقيلة'], ['🔥', 'بزاف']];
const COLORS = ['coral', 'sun', 'lime', 'mint', 'teal', 'sky', 'indigo', 'violet', 'rose', 'red', 'brown', 'slate'];
const col = c => `var(--c-${c || 'sky'})`;
const ICONS = [
  ['عبادة', 'Worship', '📿 أذكار tasbih|📖 قرآن quran read|🕌 مسجد mosque|🤲 دعاء dua|🌙 قيام ليل night|☪️ إسلام islam|🕋 كعبة kaaba|📜 حديث hadith|💧 وضوء wudu|🌅 فجر dawn|🌇 مغرب sunset|⭐ نجمة star|🍽️ إفطار iftar|🫖 سحور suhoor|💝 صدقة charity|🎧 درس lesson'],
  ['صحة', 'Health', '🏃 جري run|🏋️ رياضة gym|🚴 بسكليت bike|🧘 يوغا stretch|🚶 مشي walk|🏊 عوم swim|⚽ كورة football|🥗 ماكلة صحية salad|💊 دوا medicine|🦷 سنان teeth|😴 نعاس sleep|🛌 راحة rest|💦 ما water|🩺 طبيب doctor|🧠 عقل mind|❤️‍🩹 علاج heal'],
  ['خدمة', 'Work', '💻 خدمة laptop work|📧 إيميل email|📞 تلفون call phone|👥 اجتماع meeting|📊 تقرير report|📝 كتابة write|📅 موعد appointment|💼 بيزنس business|🎯 هدف goal|📈 نمو growth|🧾 فاتورة invoice|🖨️ طباعة print|💡 فكرة idea|🛠️ صلاح fix|📦 كولي package|🚚 توصيل delivery'],
  ['قراية', 'Learning', '📚 كتاب book|🎓 دراسة study|✍️ ملاحظات notes|🧮 حساب math|🌍 لغة language|🔬 علوم science|🎨 رسم art|🎹 موسيقى music|🗣️ هضرة speak|🖥️ كورس course|📰 أخبار news|🧩 لغز puzzle'],
  ['الدار', 'Home', '🧹 تنقية clean|🧺 صابون laundry|🍳 طياب cook|🛒 تقضية shopping|🧽 ماعن dishes|🪴 نباتات plants|🛏️ فراش bed|🔧 بريكول repair|🗑️ زبل trash|💡 ضو light|🚿 دوش shower|🧴 عناية care|🍞 خبز bread|🥛 حليب milk|☕ قهوة coffee|🍵 أتاي tea'],
  ['عائلة', 'Family', '❤️ حب love|💑 زوج couple|👨‍👩‍👧 عائلة family|👵 جدة grandma|👶 دري baby|🎁 هدية gift|🎂 عيد ميلاد birthday|💍 زواج wedding|🐈 مشمش قط cat|🐾 حيوان pet|🍽️ عشا dinner|🚗 خرجة outing drive|✈️ سفر travel|🏖️ بحر beach|🎬 فيلم movie|🎮 لعب game'],
  ['فلوس', 'Money', '💰 فلوس money|💳 كارطة card|🏦 بنكة bank|🧾 خلاص bill|📒 حساب budget|💸 مصروف spend|🪙 ادخار save|📉 دين debt'],
  ['أخرى', 'Other', '✅ مهمة task|⏰ منبه alarm|📌 مهم pin|🔔 تذكير reminder|🧳 سفر trip|🗓️ يوم day|🌞 صباح morning|🌜 ليل night|🔥 تحدي challenge|🏆 إنجاز win|🎉 احتفال party|🙏 شكر thanks|✨ جديد new|🧭 اتجاه plan|🕰️ وقت time|📍 بلاصة place']
].map(([ar, en, list]) => ({ ar, en, items: list.split('|').map(s => { const [e, ...k] = s.split(' '); return { e, k: k.join(' ') }; }) }));
function guessIcon(title) {
  const t = String(title || '').toLowerCase(); if (!t) return null;
  for (const c of ICONS) for (const it of c.items) for (const w of it.k.split(' ')) if (w.length > 1 && t.includes(w.toLowerCase())) return it.e;
  return null;
}

// ---------- svg ----------
const IC = {
  moonrise: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 18h18M6 14a6 6 0 0 1 12 0"/><path d="M12 3v3M5.6 7.6l1.4 1.4M18.4 7.6 17 9"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  sunhalf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="4.5"/><path d="M12 3v2M4 13H2M22 13h-2M5.6 6.6 7 8M18.4 6.6 17 8M3 20h18"/></svg>',
  sunset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 17h18M7 17a5 5 0 0 1 10 0M12 4v6M9 7l3 3 3-3M3 21h18"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 3v18"/><rect x="9" y="4" width="11" height="5" rx="2.5"/><rect x="9" y="12" width="8" height="7" rx="2.5"/></svg>',
  habits: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c3 4 6 6.5 6 10.5A6 6 0 0 1 6 13.5C6 10 9 9 9 6c1.5 1 2.5 2.5 3 4 0-2.5 0-5 0-7z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>'
};

// ---------- UI state ----------
const S = { tab: 'today', date: todayISO(), listTab: 'all', user: null, sync: 'off', ed: null, icq: '' };
let sb = null;
const CFG = window.MIQAT_CONFIG || {};
const CLOUD = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);

function applyLang() {
  LANG = settings().lang || 'dar';
  document.documentElement.lang = isEN() ? 'en' : 'ar';
  document.documentElement.dir = isEN() ? 'ltr' : 'rtl';
  document.title = T('ميقات');
}
function applyTheme() {
  const t = settings().theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
}

// ---------- Your Love link (read couple items, write ticks) ----------
const LOVE = { couple: null, me: null, members: [], items: {}, ok: false };
const lv = kind => Object.values(LOVE.items).filter(i => i.kind === kind && !i.deleted && (!i.private || i.owner === LOVE.me));
const lget = id => { const i = LOVE.items[id]; return i && !i.deleted ? i : null; };
const weekNo = d => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5 + 3) / 7);
const periodKey = (rep, d) => rep === 'day' ? isoDay(d) : rep === 'week' ? 'w' + weekNo(d) : rep === 'month' ? 'm' + isoDay(d).slice(0, 7) : 'x';
const partner = () => LOVE.members.find(m => m.user_id !== LOVE.me);
const PCARE = [['am', '🍽️', 'ماكلة الصباح', 'fajr', 30], ['pm', '🍗', 'ماكلة العشية', 'asr', 30], ['water', '💧', 'الما', 'dhuhr', 20], ['poop', '🧹', 'الليتيير', 'maghrib', 30]];
function loveBlocks(date) {
  if (!LOVE.ok) return [];
  const L = settings().link || {}, out = [], d = dayOf(date), me = LOVE.me, isToday = date === todayISO();
  const p = partner(), pn = p ? p.name : T('الشريك');
  if (L.tasks && date >= todayISO()) {
    lv('task').forEach(x => {
      const t = x.data; if (t.ok === false) return;
      if (!(t.who === me || t.who === 'both')) return;
      if (t.rep === 'week' && d.getDay() !== (t.wd ?? d.getDay())) return;
      if (t.rep === 'month' && d.getDate() !== (t.md ?? d.getDate())) return;
      const did = lget(`td:${x.id}:${periodKey(t.rep, d)}`);
      if (t.rep === 'once' && did && !isToday) return;
      const [h, m] = String(t.time || '19:00').split(':').map(Number);
      out.push({ id: 'love-task:' + x.id, love: true, kind: 'task', ref: x, ti: t.t, e: '💌', c: 'rose', mode: 'time', at: h * 60 + (m || 0), d: 30,
        tag: x.owner === me ? T('مهمة مشتركة') : T('طلب من {0}', pn), done: !!did, note: t.why });
    });
  }
  if (L.pets) {
    lv('pet').forEach(pet => (PCARE).filter(([k]) => !(pet.data.off || []).includes(k)).forEach(([k, e, nm, a, o]) => {
      const did = lget(`pcare:${pet.id}:${date}:${k}`);
      out.push({ id: `love-pet:${pet.id}:${k}`, love: true, kind: 'pet', ref: pet, k, ti: `${T(nm)} · ${pet.data.name}`, e, c: 'rose', mode: 'prayer', side: 'after', a, o, d: 10,
        tag: did && did.data.by !== me ? T('دارها {0}', (LOVE.members.find(m => m.user_id === did.data.by) || {}).name || pn) : T('القطط'), done: !!did });
    }));
  }
  const st = (lget('settings') || { data: {} }).data, wd = (k, def) => st[k] === undefined || st[k] === '' ? def : +st[k];
  if (L.out && d.getDay() === wd('outDay', 5)) out.push({ id: 'love-out:' + date, love: true, kind: 'info', ti: T('الخرجة مع {0}', pn), e: '🚶', c: 'rose', mode: 'prayer', side: 'after', a: 'isha', o: 20, d: 120, tag: 'Your Love', noTick: true });
  if (L.sess && d.getDay() === wd('sessDay', 0)) out.push({ id: 'love-sess:' + date, love: true, kind: 'info', ti: T('الجلسة الأسبوعية'), e: '🗣️', c: 'rose', mode: 'prayer', side: 'after', a: 'maghrib', o: 30, d: 45, tag: 'Your Love', noTick: true });
  if (L.occ) lv('occ').forEach(x => { if (x.data.date && x.data.date.slice(5) === date.slice(5)) out.push({ id: 'love-occ:' + x.id, love: true, kind: 'info', ti: x.data.t, e: x.data.ic || '⭐', c: 'rose', mode: 'allday', tag: 'Your Love', noTick: true }); });
  return out;
}
async function loveTick(v) {
  if (!sb || !LOVE.ok) return;
  const d = dayOf(S.date), now = Date.now(), rows = [];
  let text = '';
  const meName = (LOVE.members.find(m => m.user_id === LOVE.me) || {}).name || '';
  if (v.kind === 'task') {
    const id = `td:${v.ref.id}:${periodKey(v.ref.data.rep, d)}`, cur = lget(id);
    rows.push({ id, kind: 'tdone', private: false, data: { ref: v.ref.id }, updated_at: now, deleted: !!cur });
    if (!cur) text = `✅ ${meName}: ${v.ref.data.t}`;
  } else if (v.kind === 'pet') {
    const id = `pcare:${v.ref.id}:${S.date}:${v.k}`, cur = lget(id);
    if (cur && cur.data.by !== LOVE.me) { toast(T('ديجا دارها الشريك ✓')); return; }
    rows.push({ id, kind: 'pcare', private: false, data: { by: LOVE.me, at: now, day: S.date, pet: v.ref.id, k: v.k }, updated_at: now, deleted: !!cur });
  }
  const p = partner();
  if (text && p) rows.push({ id: 'event:' + uuid(), kind: 'event', private: false, data: { to: p.user_id, text, at: now }, updated_at: now, deleted: false });
  rows.forEach(r => { LOVE.items[r.id] = Object.assign({ owner: LOVE.me }, r); }); render();
  const { error } = await sb.rpc('save_items', { p_rows: rows });
  if (error) { toast(T('ما وصلاتش لـ Your Love')); return; }
  if (text) { sb.functions.invoke('notify', { body: { text } }).catch(() => {}); toast(T('وصل الخبر لـ {0} ♥', p ? p.name : '')); }
}
async function loadLove() {
  if (!sb || !S.user) return;
  LOVE.loading = true;
  try {
    const { data: mem, error } = await sb.from('members').select('user_id,couple_id,name,gender');
    LOVE.loading = false;
    if (error || !mem || !mem.length) { LOVE.ok = false; render(); return; }
    const mine = mem.find(m => m.user_id === S.user.id); if (!mine) { LOVE.ok = false; return; }
    LOVE.couple = mine.couple_id; LOVE.me = S.user.id; LOVE.members = mem.filter(m => m.couple_id === mine.couple_id);
    const since = new Date(Date.now() - 400 * 864e5).toISOString();
    const { data, error: e2 } = await sb.from('items').select('id,kind,owner,private,data,updated_at,deleted')
      .eq('couple_id', LOVE.couple).in('kind', ['task', 'tdone', 'pet', 'pcare', 'settings', 'occ']).gt('server_ts', since).limit(5000);
    if (e2) throw e2;
    LOVE.items = {}; data.forEach(r => { LOVE.items[r.id] = r; }); LOVE.ok = true; render();
    if (!LOVE.ch) LOVE.ch = sb.channel('miqat-love-' + LOVE.couple).on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: 'couple_id=eq.' + LOVE.couple }, p => {
      const r = p.new; if (!r || !r.id || !['task', 'tdone', 'pet', 'pcare', 'settings', 'occ'].includes(r.kind)) return; LOVE.items[r.id] = r; if (!sheetOpen()) render();
    }).subscribe();
  } catch (e) { console.warn('love', e); LOVE.ok = false; }
}

// ---------- Islamic calendar (fasting days, Ramadan, Eid, Friday) ----------
function hijriParts(date) {
  try {
    const d = dayOf(date); d.setDate(d.getDate() + (+settings().hijriAdj || 0));
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(d);
    const g = k => +(f.find(x => x.type === k) || {}).value; return { d: g('day'), m: g('month'), y: parseInt((f.find(x => x.type === 'year') || {}).value) };
  } catch (e) { return null; }
}
function islamicDay(date) {
  if (settings().islamic === false) return { chips: [], blocks: [] };
  const h = hijriParts(date), wd = dayOf(date).getDay(), chips = [], blocks = [];
  if (!h) return { chips, blocks };
  const ramadan = h.m === 9;
  if (ramadan) {
    chips.push({ e: '🌙', ti: T('رمضان · النهار {0}', h.d) });
    blocks.push({ id: 'isl-suhoor:' + date, isl: true, ti: T('السحور'), e: '🫖', c: 'indigo', mode: 'prayer', side: 'before', a: 'fajr', o: 40, d: 30 });
    blocks.push({ id: 'isl-iftar:' + date, isl: true, ti: T('الفطور'), e: '🍽️', c: 'sun', mode: 'prayer', side: 'after', a: 'maghrib', o: 0, d: 30 });
    blocks.push({ id: 'isl-tarawih:' + date, isl: true, ti: T('التراويح'), e: '🕌', c: 'teal', mode: 'prayer', side: 'after', a: 'isha', o: 15, d: 60 });
    if (h.d >= 21 && h.d % 2 === 1) chips.push({ e: '✨', ti: T('ليلة وترية من العشر الأواخر') });
  } else {
    if (h.m === 10 && h.d === 1) chips.push({ e: '🎉', ti: T('عيد الفطر مبارك') });
    else if (h.m === 12 && h.d === 10) chips.push({ e: '🐑', ti: T('عيد الأضحى مبارك') });
    else if (h.m === 12 && h.d === 9) chips.push({ e: '🤲', ti: T('يوم عرفة · صيام') });
    else if (h.m === 1 && h.d === 10) chips.push({ e: '🌴', ti: T('عاشوراء · صيام') });
    else if (h.m === 1 && h.d === 9) chips.push({ e: '🌴', ti: T('تاسوعاء · صيام') });
    else if (h.m === 12 && h.d < 9) chips.push({ e: '🕋', ti: T('العشر من ذي الحجة') });
    else if ([13, 14, 15].includes(h.d) && !(h.m === 12 && h.d === 13)) chips.push({ e: '🌕', ti: T('الأيام البيض · صيام') });
    else if (wd === 1 || wd === 4) chips.push({ e: '🌿', ti: T(wd === 1 ? 'صيام الاثنين (سنة)' : 'صيام الخميس (سنة)') });
    if (h.m === 10 && h.d >= 2 && h.d <= 7) chips.push({ e: '🌿', ti: T('ست من شوال') });
  }
  if (wd === 5) chips.push({ e: '📜', ti: T('الجمعة: سورة الكهف و الصلاة على النبي ﷺ') });
  return { chips, blocks, h };
}

// ---------- day assembly ----------
function dayEvents(date) {
  const pt = prayerTimes(date), ev = [];
  PRAYERS.forEach(p => ev.push({ k: 'gate', m: pt[p.id], p }));
  ev.push({ k: 'minor', m: pt.sunrise, ic: '🌅', tx: T('الشروق · الضحى من {0}', fm(pt.sunrise + 15)) });
  const prevMaghrib = prayerTimes(addDays(date, -1)).maghrib, night = pt.fajr + 1440 - prevMaghrib, third = prevMaghrib + night * 2 / 3 - 1440;
  const blocks = recs('block').filter(b => occurs(b, date)), allday = [];
  const isl = islamicDay(date);
  blocks.concat(loveBlocks(date), isl.blocks).forEach(b => {
    if (b.mode === 'allday') { allday.push(b); return; }
    const m = startOf(b, date);
    ev.push({ k: 'item', m, b, done: b.love ? b.done : isDone(b, date) });
  });
  if (dayOf(date).getDay() === 5 && settings().islamic !== false) ev.push({ k: 'minor', m: pt.maghrib - 60, ic: '🤲', tx: T('آخر ساعة من الجمعة · ساعة الاستجابة') });
  if (third > 0 && ev.some(e => e.k === 'item' && e.m < pt.fajr)) ev.push({ k: 'minor', m: third, ic: '✨', tx: T('الثلث الأخير من الليل') });
  ev.sort((a, b) => a.m - b.m || (a.k === 'gate' ? -1 : b.k === 'gate' ? 1 : 0));
  return { ev, allday, pt, isl };
}
function nextPrayer() {
  const n = nowMin(), pt = prayerTimes(todayISO());
  const p = PRAYERS.find(p => pt[p.id] > n);
  if (p) return { p, m: pt[p.id] - n };
  return { p: PRAYERS[0], m: prayerTimes(addDays(todayISO(), 1)).fajr + 1440 - n };
}
const prayLog = (date, id) => { const r = rec(`pray:${date}:${id}`); return r ? r.st : null; };

// ---------- views ----------
function hijri(date) {
  try { const d0 = dayOf(date); d0.setDate(d0.getDate() + (+settings().hijriAdj || 0)); return d0.toLocaleDateString(isEN() ? 'en-u-ca-islamic-umalqura' : 'ar-MA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s?هـ$/, ''); } catch (e) { return ''; }
}
function header() {
  const d = dayOf(S.date), t = todayISO();
  const wdName = d.toLocaleDateString(locale(), { weekday: 'long' }), mName = d.toLocaleDateString(locale(), { month: 'long' });
  const start = addDays(S.date, -d.getDay());
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const st = settings();
  return `<div class="hd"><div><h1>${esc(wdName)} <span>${d.getDate()}</span> ${esc(mName)}</h1>
    <div class="sub">${esc(hijri(S.date))} · ${esc(isEN() ? (CITIES.find(c => c[0] === st.city) || [, st.city])[1] : T(st.city))}</div></div>
    <div class="hd-btns">${S.date !== t ? `<button class="iconbtn" data-act="gotoday">${T('اليوم')}</button>` : ''}</div></div>
  <div class="weekbar"><button class="arr" data-act="week" data-v="-7" aria-label="${T('السيمانة اللي فاتت')}">${isEN() ? IC.left : IC.right}</button>
    <div class="week">${days.map(x => { const dd = dayOf(x), n = PRAYERS.filter(p => prayLog(x, p.id) && prayLog(x, p.id) !== 'missed').length;
      return `<button class="day ${x === S.date ? 'sel' : ''} ${x === t ? 'today' : ''}" data-act="pickday" data-v="${x}"><span>${(isEN() ? WD1EN : WD1)[dd.getDay()]}</span><b>${dd.getDate()}</b><span class="dots">${PRAYERS.map((_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span></button>`; }).join('')}</div>
    <button class="arr" data-act="week" data-v="7" aria-label="${T('السيمانة الجاية')}">${isEN() ? IC.right : IC.left}</button></div>`;
}
function prayStrip() {
  const done = PRAYERS.filter(p => prayLog(S.date, p.id) && prayLog(S.date, p.id) !== 'missed').length;
  let lbl;
  if (S.date === todayISO()) { const n = nextPrayer(); lbl = T('{0} بعد {1}', `<b>${pName(n.p.id, n.m > nowMin() ? addDays(S.date, 1) : S.date)}</b>`, dur(n.m)); }
  else lbl = T('{0} صلوات', `<b>${done}/5</b>`);
  return `<div class="next"><span class="lbl">${lbl}</span><span class="prs">${PRAYERS.map(p => `<button class="pr ${prayLog(S.date, p.id) || ''}" data-act="pray" data-id="${p.id}" title="${pName(p.id)}">${isEN() ? p.id.slice(0, 2).toUpperCase() : p.s}</button>`).join('')}</span></div>`;
}
function itemRow(e) {
  const b = e.b, done = e.done, m = e.m, h = Math.max(50, Math.min(130, (b.d || 15) * 0.9));
  const subs = (b.subs || []), sd = rec(doneId(b, S.date)), subDone = (sd && sd.subs) || b._subs || {};
  const tags = [];
  if (b.love) tags.push(`<span class="tag love">♥ ${esc(b.tag)}</span>`);
  else tags.push(`<span class="tag">${esc(relText(b, S.date))}</span>`);
  if (b.habit) tags.push(`<span class="tag hb">${T('عادة')}</span>`);
  if (b.rep && b.rep !== 'once' && !b.habit) tags.push(`<span class="tag">↻ ${esc(repText(b))}</span>`);
  if (subs.length) tags.push(`<span class="tag">☑ ${subs.filter((s, i) => s.done || subDone[i]).length}/${subs.length}</span>`);
  const running = S.date === todayISO() && !done && b.d && nowMin() >= m && nowMin() < m + b.d;
  if (running) tags.unshift(`<span class="tag run" data-act="focus" data-id="${esc(b.id)}">▶ ${T('Focus · باقي {0}', dur(m + b.d - nowMin()))}</span>`);
  return `<div class="row ${done ? 'done' : ''} ${running ? 'running' : ''}" style="--cc:${col(b.c)}">
    <div class="t">${fm(m)}</div>
    <div class="rail"><div class="cap ${done ? 'done' : ''}" style="height:${h}px">${esc(b.e || '✅')}</div></div>
    <button class="body" data-act="open" data-id="${esc(b.id)}"><div class="tm">${fm(m)}${b.d ? ' – ' + fm(m + b.d) + ' (' + dur(b.d) + ')' : ''}</div><div class="ti">${esc(b.ti)}</div><div class="tags">${tags.join('')}</div></button>
    ${b.noTick ? '<span></span>' : `<button class="chk ${done ? 'on' : ''}" data-act="tick" data-id="${esc(b.id)}" aria-label="${T('كمّل')}">${IC.check}</button>`}</div>`;
}
function viewToday() {
  const { ev, allday, isl } = dayEvents(S.date), isToday = S.date === todayISO(), N = nowMin();
  let out = '', prevEnd = null, nowDone = !isToday;
  const nowRow = `<div class="now"><div class="t">${fm(N)}</div><div class="bar"></div></div>`;
  ev.forEach(e => {
    if (!nowDone && e.m > N) { out += nowRow; nowDone = true; }
    if (prevEnd !== null && e.k !== 'minor') {
      const gap = e.m - prevEnd;
      out += `<div class="conn"><div></div><div class="ln"></div><div class="gap">${gap >= 45 ? T('{0} خاوية', dur(gap)) + ` · <button data-act="addat" data-v="${prevEnd}">${T('زيد حاجة')}</button>` : ''}</div></div>`;
    }
    if (e.k === 'gate') {
      const p = e.p, st = prayLog(S.date, p.id), lab = { jamaa: T('فالجماعة ✓'), ontime: T('فالوقت ✓'), late: T('متأخر'), missed: T('فاتتني') }[st];
      const until = e.m - N, jum = p.id === 'dhuhr' && dayOf(S.date).getDay() === 5 && settings().jumua !== false;
      out += `<button class="gate ${jum ? 'g-jumua' : p.g}" data-act="pray" data-id="${p.id}">
        ${isToday && until > 0 && until <= 180 ? `<span class="soon">${T('بعد {0}', dur(until))}</span>` : ''}
        <div class="orb">${IC[p.ic]}</div><div><div class="nm">${pName(p.id, S.date)}</div><div class="meta">${fm(e.m)}</div></div>
        <span class="st ${st ? '' : 'empty'}">${st ? lab : T('سجّل')}</span></button>`;
      prevEnd = e.m + 15;
    } else if (e.k === 'minor') {
      out += `<div class="conn"><div></div><div class="ln"></div><div></div></div><div class="minor"><div class="t">${fm(e.m)}</div><div class="sun">${e.ic}</div><div>${esc(e.tx)}</div></div>`;
    } else {
      out += itemRow(e); prevEnd = Math.max(prevEnd || 0, e.m + (e.b.d || 0));
    }
  });
  if (!nowDone) out += nowRow;
  const islC = isl.chips.length ? `<div class="allday">${isl.chips.map(c => `<span class="adchip isl">${c.e} ${esc(c.ti)}</span>`).join('')}</div>` : '';
  const en = ev.filter(e => e.k === 'item' && !e.b.love && !e.b.isl).reduce((a, e) => a + (+e.b.en || 0), 0);
  const enC = en ? `<div class="energy ${en > 12 ? 'hi' : ''}"><span>⚡ ${T('طاقة النهار')}</span><span class="ebar"><i style="width:${Math.min(100, en / 14 * 100)}%"></i></span><b>${en}</b>${en > 12 ? `<small>${T('نهار عامر، خلي وقت للراحة')}</small>` : ''}</div>` : '';
  const ad = allday.length ? `<div class="allday">${allday.map(b => { const dn = b.love ? false : isDone(b, S.date); return `<button class="adchip ${dn ? 'done' : ''}" style="--cc:${col(b.c)}" data-act="${b.noTick ? 'open' : 'tick'}" data-id="${esc(b.id)}">${esc(b.e)} ${esc(b.ti)}</button>`; }).join('')}</div>` : '';
  const empty = !recs('block').length ? `<div class="empty-day">${T('النهار خاوي. ضغط على + و زيد أول حاجة، مثلا «أذكار الصباح» 10 دقايق بعد الفجر.')}</div>` : '';
  return header() + prayStrip() + islC + overdueCard() + ad + enC + `<div class="tl">${out}</div>` + empty;
}

function overdueCard() {
  if (S.date !== todayISO()) return '';
  const t = todayISO(), from = addDays(t, -14);
  const od = recs('block').filter(b => b.mode !== 'inbox' && (b.rep || 'once') === 'once' && b.date < t && b.date >= from && !isDone(b, b.date) && !b.habit);
  if (!od.length) return '';
  return `<div class="card overdue"><b>${T('{0} حوايج ما تكملوش', od.length)}</b><div class="muted" style="font-size:12px">${T('رجعهم لليوم، ولا كمّلهم، ولا حيدهم')}</div>
    ${od.slice(0, 6).map(b => `<div class="odrow" style="--cc:${col(b.c)}"><span class="odic">${esc(b.e)}</span><span class="odti">${esc(b.ti)}<small>${esc(dayOf(b.date).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' }))}</small></span>
      <button class="chip" data-act="odtoday" data-id="${b.id}">${T('لليوم')}</button><button class="chk" data-act="oddone" data-id="${b.id}" aria-label="${T('كمّل')}">${IC.check}</button><button class="x" data-act="oddel" data-id="${b.id}" aria-label="${T('حيد')}">×</button></div>`).join('')}</div>`;
}
function habitStats(b) {
  const t = todayISO(); let streak = 0, d = t, guard = 0;
  if (occurs(b, d) && !isDone(b, d)) d = addDays(d, -1);
  while (guard++ < 400 && d >= b.date) { if (occurs(b, d)) { if (isDone(b, d)) streak++; else break; } d = addDays(d, -1); }
  let sched = 0, done = 0; d = t;
  for (let i = 0; i < 30 && d >= b.date; i++, d = addDays(d, -1)) if (occurs(b, d)) { sched++; if (isDone(b, d)) done++; }
  const wk = Array.from({ length: 7 }, (_, i) => { const x = addDays(t, i - 6); return !occurs(b, x) ? 'na' : isDone(b, x) ? 'on' : ''; });
  return { streak, p: sched ? Math.round(done / sched * 100) : 0, wk };
}
function viewHabits() {
  const t = todayISO(), days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  let jam = 0, all = 0, ontime = 0;
  days.forEach(x => PRAYERS.forEach(p => { const s = prayLog(x, p.id); if (s && s !== 'missed') all++; if (s === 'jamaa') jam++; if (s === 'jamaa' || s === 'ontime') ontime++; }));
  const habits = recs('block').filter(b => b.habit).sort((a, b) => (startOf(a, t) ?? 9999) - (startOf(b, t) ?? 9999));
  return `<h2>${T('العادات')}</h2><div class="muted">${T('كل عادة مربوطة بوقت، و كتبان فالنهار بوحدها')}</div>
  <div class="card" style="margin-top:14px"><div style="display:flex;justify-content:space-between;align-items:center"><b>${T('تتبع الصلاة')}</b><span class="muted">${T('آخر 7 أيام')}</span></div>
    <div class="stats"><div class="stat"><b>${all}/35</b><small>${T('صليت')}</small></div><div class="stat"><b>${ontime}</b><small>${T('فالوقت')}</small></div><div class="stat"><b>${jam}</b><small>${T('جماعة')}</small></div></div>
    <div class="ptrack"><span></span>${days.map(x => `<span class="h">${(isEN() ? WD1EN : WD1)[dayOf(x).getDay()]}</span>`).join('')}
    ${PRAYERS.map(p => `<span class="n">${pName(p.id)}</span>${days.map(x => `<i class="${prayLog(x, p.id) || ''}"></i>`).join('')}`).join('')}</div>
    <div class="legend"><span style="--k:var(--accent)">${T('جماعة')}</span><span style="--k:color-mix(in srgb,var(--accent) 45%,var(--line))">${T('فالوقت')}</span><span style="--k:var(--warn)">${T('متأخر')}</span><span style="--k:var(--love)">${T('فاتتني')}</span></div></div>
  <div class="stack">${habits.map(b => { const s = habitStats(b); return `<button class="card hab" style="--cc:${col(b.c)}" data-act="edit" data-id="${b.id}">
    <div class="ic">${esc(b.e)}</div><div style="min-width:0"><div class="nm">${esc(b.ti)}</div><div class="an">${esc(relText(b, t))}${b.rep !== 'day' ? ' · ' + esc(repText(b)) : ''}</div><div class="streak">🔥 ${T('{0} مرة متتابعة', s.streak)}</div></div>
    <div class="ring" style="--p:${s.p}"><span>${s.p}%</span></div>
    <div class="wk">${s.wk.map(v => `<i class="${v}"></i>`).join('')}</div></button>`; }).join('') ||
    `<div class="card muted">${T('مازال ما عندك حتى عادة. زيد حاجة و فعّل «عادة»، ولا زيد شي وحدة من هنا:')}<div class="chips" style="margin-top:10px">${STARTERS.map((s, i) => `<button class="chip" data-act="starter" data-v="${i}">${s.e} ${T(s.ti)}</button>`).join('')}</div></div>`}</div>
  <button class="ghost" data-act="newhabit">+ ${T('عادة جديدة')}</button>`;
}

function viewTasks() {
  const st = settings(), lists = ['all'].concat(st.lists || []), t = todayISO();
  const todos = recs('block').filter(b => b.mode === 'inbox');
  const shown = todos.filter(x => S.listTab === 'all' || x.list === S.listTab).sort((a, b) => !!a.doneAt - !!b.doneAt || (b.created_at || 0) - (a.created_at || 0));
  const loveT = LOVE.ok && S.listTab === 'all' ? loveBlocks(t).filter(v => v.kind === 'task') : [];
  return `<h2>${T('المهام')}</h2><div class="muted">${T('{0} باقيين · حطهم فالنهار قبل ولا بعد شي صلاة', todos.filter(x => !x.doneAt).length)}</div>
  <div class="tabs">${lists.map(l => `<button class="pill ${S.listTab === l ? 'on' : ''}" data-act="list" data-v="${esc(l)}">${l === 'all' ? T('كلشي') : esc(T(l))}</button>`).join('')}<button class="pill" data-act="newlist">+ ${T('لائحة')}</button></div>
  <form class="addrow" data-form="quicktodo"><input class="inp" id="qt" placeholder="${T('مهمة جديدة...')}" autocomplete="off"><button class="sbtn" type="submit">${T('زيد')}</button></form>
  <div class="card" style="margin-top:12px;padding-block:4px">${shown.map(x => `<div class="todo ${x.doneAt ? 'done' : ''}" style="--cc:${col(x.c)}">
    <button class="chk ${x.doneAt ? 'on' : ''}" data-act="todo" data-id="${x.id}" aria-label="${T('كمّل')}">${IC.check}</button>
    <button class="ti" data-act="edit" data-id="${x.id}" style="min-width:0">${esc(x.e)} ${esc(x.ti)}<div class="sm">${esc(T(x.list || ''))}${(x.subs || []).length ? ' · ☑ ' + x.subs.filter(s => s.done).length + '/' + x.subs.length : ''}${x.notes ? ' · 📝' : ''}</div></button>
    ${x.doneAt ? '' : `<button class="place" data-act="place" data-id="${x.id}">${T('حطها فالنهار')}</button>`}</div>`).join('') || `<p class="muted" style="padding:16px 0">${T('ماكاين والو هنا')}</p>`}</div>
  ${loveT.length ? `<h4>♥ Your Love</h4><div class="card" style="padding-block:4px">${loveT.map(v => `<div class="todo ${v.done ? 'done' : ''}" style="--cc:var(--love)"><button class="chk ${v.done ? 'on' : ''}" data-act="tick" data-id="${esc(v.id)}">${IC.check}</button><div class="ti">${esc(v.ti)}<div class="sm">${esc(v.tag)} · ${fm(v.at)}</div></div><span></span></div>`).join('')}</div>` : ''}`;
}

function viewMore() {
  const st = settings(), L = st.link || {};
  const tg = (k, on, love) => `<button class="toggle ${love ? 'love' : ''} ${on ? 'on' : ''}" data-act="${k}" aria-pressed="${!!on}"></button>`;
  const row = (act, b, s, right) => `<button class="setrow" data-act="${act}"><div class="tx"><b>${b}</b>${s ? `<small>${s}</small>` : ''}</div>${right || ''}</button>`;
  const lrow = (k, b, s) => `<div class="setrow"><div class="tx"><b>${b}</b><small>${s}</small></div>${tg('lk-' + k, L[k], true)}</div>`;
  const methods = { morocco: 'وزارة الأوقاف المغربية', mwl: 'رابطة العالم الإسلامي', egypt: 'الهيئة المصرية', makkah: 'أم القرى', isna: 'ISNA', algeria: 'الجزائر', tunisia: 'تونس', france: 'فرنسا', karachi: 'كراتشي' };
  const acct = !CLOUD ? `<div class="muted">${T('الحساب مازال ما مفعّلش فهاد النسخة.')}</div>` : S.user
    ? `<div class="account"><div class="av">${esc((S.user.email || '?')[0].toUpperCase())}</div><div style="flex:1;min-width:0"><b>${esc(S.user.user_metadata?.full_name || S.user.email)}</b><div class="muted"><span class="syncdot ${S.sync}"></span> ${T({ ok: 'محفوظ فالسحاب', busy: 'كنحفظ...', err: 'مشكل فالحفظ', off: 'بلا أنترنت' }[S.sync] || '')}</div></div><button class="chip" data-act="signout">${T('خروج')}</button></div>`
    : `<div class="muted" style="margin-bottom:10px">${T('دخل بـ Google باش يتحفظ كلشي و تشوفو فالتلفون و الحاسوب، و باش تربط مع Your Love.')}</div><button class="primary" data-act="signin">${T('الدخول بـ Google')}</button>`;
  return `<h2>${T('المزيد')}</h2>
  <div class="card" style="margin-top:14px">${acct}</div>
  <h4>♥ Your Love</h4>
  ${LOVE.ok ? `<div class="linkhero"><b>Your Love ⟷ ${T('ميقات')}</b><span style="font-size:13px">${T('مربوط مع {0}. الحوايج المشتركة كتبان فالنهار ديالك بوحدها.', esc((partner() || {}).name || ''))}</span></div>
    <div class="card" style="margin-top:10px;padding-block:2px">${lrow('tasks', T('الطلبات و المهام المقبولة'), T('فالساعة اللي محددة فـ Your Love'))}${lrow('pets', T('اعتناء القطط'), T('الماكلة، الما، الليتيير'))}${lrow('out', T('نهار الخرجة'), T('بعد العشاء'))}${lrow('sess', T('الجلسة الأسبوعية'), T('بعد المغرب'))}${lrow('occ', T('المناسبات'), T('طول النهار'))}</div>`
    : `<div class="card">${S.user ? `<div class="muted">${LOVE.loading ? T('كنقلب على Your Love...') : T('ما لقيتش حساب Your Love بهاد الإيميل. دخل بنفس حساب Google اللي فـ Your Love.')}</div>`
      : `<div class="muted" style="margin-bottom:10px">${T('دخل بنفس الإيميل ديال Your Love و كيتربطو بوحدهم، بلا حتى كود.')}</div>${CLOUD ? `<button class="primary" data-act="signin">${T('الدخول بـ Google')}</button>` : ''}`}</div>`}
  <h4>${T('التطبيقات ديالي')}</h4>
  <div class="card" style="padding-block:2px">
    <div class="setrow"><span class="appic" style="background:#C8102E">♥</span><div class="tx"><b>Your Love</b><small>${LOVE.ok ? T('مربوط ✓') : S.user ? T('ماشي مربوط') : T('كيتربط بوحدو ملي تدخل')}</small></div><a class="chip" href="https://mouadb10.github.io/New-one/" target="_blank" rel="noopener">${T('فتح')}</a></div>
    <div class="setrow"><span class="appic" style="background:#0E6B66">د</span><div class="tx"><b>${T('الكنّاش')}</b><small>${T('الديون · نفس حساب Google')}</small></div><a class="chip" href="https://mouadb10.github.io/kunnash/" target="_blank" rel="noopener">${T('فتح')}</a></div>
  </div>
  ${S.dbMissing ? `<div class="card overdue" style="margin-top:12px"><b>${T('خاص الجدول ديال ميقات فـ Supabase')}</b><div class="muted">${T('الحفظ فالسحاب واقف حتى يتزاد الجدول. البيانات محفوظة فالتلفون.')}</div></div>` : ''}
  <h4>${T('أوقات الصلاة')}</h4>
  <div class="card" style="padding-block:2px">
    ${row('city', T('المدينة'), '', `<span class="val">${esc(isEN() ? (CITIES.find(c => c[0] === st.city) || [, st.city])[1] : T(st.city))}</span>`)}
    ${row('method', T('طريقة الحساب'), '', `<span class="val">${esc(T(methods[st.method] || st.method))}</span>`)}
    ${row('adjust', T('تعديل الدقايق'), T('باش يتطابق مع المسجد ديالك'), `<span class="val">${PRAYERS.filter(p => (st.adj || {})[p.id]).length ? '✓' : ''}</span>`)}
    <div class="setrow"><div class="tx"><b>${T('الأيام الإسلامية')}</b><small>${T('رمضان، الصيام، الأعياد، الجمعة')}</small></div>${tg('islamic', st.islamic !== false)}</div>
    ${row('hijri', T('التاريخ الهجري'), esc(hijri(todayISO())), `<span class="val">${(+st.hijriAdj || 0) > 0 ? '+' : ''}${+st.hijriAdj || 0}</span>`)}
    <div class="setrow"><div class="tx"><b>${T('صلاة الجمعة')}</b><small>${T('نهار الجمعة الظهر كيولي «الجمعة»')}</small></div>${tg('jumua', st.jumua !== false)}</div>
  </div>
  <h4>${T('التنبيهات')}</h4>
  <div class="card" style="padding-block:2px">
    <div class="setrow"><div class="tx"><b>${T('التنبيهات')}</b><small>${T('قبل المهام و الصلوات')}</small></div>${tg('notify', st.notify)}</div>
    ${row('prayalert', T('تنبيه الصلاة'), '', `<span class="val">${st.prayAlert === -1 ? T('بلا') : st.prayAlert ? T('{0} قبل', dur(st.prayAlert)) : T('فالوقت')}</span>`)}
  </div>
  <h4>${T('التطبيق')}</h4>
  <div class="card" style="padding-block:2px">
    ${row('lang', T('اللغة'), '', `<span class="val">${{ dar: 'الدارجة', ar: 'العربية', en: 'English' }[LANG]}</span>`)}
    ${row('theme', T('المظهر'), '', `<span class="val">${T({ auto: 'تلقائي', light: 'فاتح', dark: 'غامق' }[st.theme])}</span>`)}
    ${row('lists', T('اللوائح'), esc((st.lists || []).map(T).join('، ')))}
    ${row('export', T('نسخة احتياطية'), T('حمّل ملف فيه كلشي'))}
    ${row('import', T('رجّع نسخة'), T('من ملف'))}
    ${row('install', T('ثبّت التطبيق'), T('فالتلفون ولا الحاسوب'))}
  </div>
  ${(CFG.DONATE || {}).rib ? `<button class="card donate" data-act="donate"><span style="font-size:26px">🤲</span><span class="tx"><b>${T('ساند ميقات')}</b><small>${T('التطبيق بلا إشهار. إلا عجبك، تقدر تساهم باش يبقى و يتحسن.')}</small></span></button>` : ''}
  <p class="muted" style="text-align:center;margin-top:18px">${T('ميقات')} · v1</p>`;
}

function render() {
  applyLang();
  const app = $('app');
  if (!DB.meta.onboarded) { app.innerHTML = onboarding(); $('nav').hidden = true; $('fab').hidden = true; return; }
  $('nav').hidden = false; $('fab').hidden = S.tab === 'more';
  app.innerHTML = { today: viewToday, habits: viewHabits, tasks: viewTasks, more: viewMore }[S.tab]();
  const tabs = [['today', 'اليوم', 'today'], ['habits', 'العادات', 'habits'], ['tasks', 'المهام', 'list'], ['more', 'المزيد', 'more']];
  $('nav').innerHTML = `<div class="nav-in">${tabs.map(([k, l, i]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${IC[i]}<span>${T(l)}</span></button>`).join('')}</div>`;
  $('fab').innerHTML = IC.plus; $('fab').setAttribute('aria-label', T('زيد حاجة'));
}

// ---------- onboarding ----------
const STARTERS = [
  { ti: 'أذكار الصباح', e: '📿', c: 'mint', a: 'fajr', side: 'after', o: 5, d: 15 },
  { ti: 'ورد القرآن', e: '📖', c: 'sky', a: 'fajr', side: 'after', o: 20, d: 20 },
  { ti: 'أذكار المساء', e: '🌇', c: 'mint', a: 'asr', side: 'after', o: 15, d: 15 },
  { ti: 'قيام الليل', e: '🌙', c: 'violet', a: 'fajr', side: 'before', o: 60, d: 30 },
  { ti: 'سورة الملك قبل النعاس', e: '😴', c: 'indigo', a: 'isha', side: 'after', o: 120, d: 10 },
  { ti: 'رياضة', e: '🏃', c: 'coral', a: 'fajr', side: 'after', o: 60, d: 45 },
  { ti: 'قراءة كتاب', e: '📚', c: 'brown', a: 'maghrib', side: 'after', o: 30, d: 30 },
  { ti: 'سورة الكهف', e: '📜', c: 'teal', a: 'fajr', side: 'after', o: 30, d: 25, rep: 'week', fri: true }
];
function starterBlock(s) {
  let date = todayISO();
  if (s.fri) { const d = dayOf(date); date = addDays(date, (5 - d.getDay() + 7) % 7); }
  return { ti: T(s.ti), e: s.e, c: s.c, mode: 'prayer', a: s.a, side: s.side, o: s.o, d: s.d, date, rep: s.rep || 'day', days: [], habit: true, alerts: [0], subs: [], notes: '' };
}
const ONB = { step: 0, pick: new Set([0, 1, 2]) };
function onboarding() {
  const st = settings();
  if (ONB.step === 0) return `<div class="onb"><img class="logo" src="icons/icon.svg" alt=""><h1>${T('ميقات')}</h1>
    <div class="muted" style="font-size:15px">${T('نهارك منظم على حساب الصلاة. كل حاجة كتربطها بصلاة، و إلا تبدلات الأوقات كيتحرك معاها النهار بوحدو.')}</div>
    <div class="seg">${[['dar', 'الدارجة'], ['ar', 'العربية'], ['en', 'English']].map(([k, l]) => `<button class="${LANG === k ? 'on' : ''}" data-act="setlang" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="flabel">${T('فين ساكن؟')}</div>
    <button class="ghost" data-act="geo" style="margin-top:0">📍 ${T('استعمل البلاصة ديالي')}</button>
    <div class="city">${CITIES.map(c => `<button class="chip ${st.city === c[0] ? 'on' : ''}" data-act="setcity" data-v="${c[0]}">${isEN() ? c[1] : c[0]}</button>`).join('')}</div>
    <button class="primary" data-act="onb1">${T('التالي')}</button></div>`;
  return `<div class="onb"><h1>${T('نبداو بشي عادات؟')}</h1><div class="muted">${T('ختار اللي بغيتي، و تقدر تبدل الوقت و المدة ديالهم من بعد.')}</div>
    <div class="stack">${STARTERS.map((s, i) => `<button class="opt ${ONB.pick.has(i) ? 'on' : ''}" data-act="onbpick" data-v="${i}" style="--k:${col(s.c)}"><span style="font-size:22px">${s.e}</span><span><b>${T(s.ti)}</b><small>${T(s.side === 'before' ? '{0} قبل {1}' : '{0} بعد {1}', dur(s.o), pName(s.a))} · ${dur(s.d)}${s.fri ? ' · ' + T('الجمعة') : ''}</small></span></button>`).join('')}</div>
    <button class="primary" data-act="onbdone">${T('يلاه نبداو')}</button>
    ${CLOUD ? `<button class="ghost" data-act="signin">${T('عندي حساب، نتسجل بـ Google')}</button>` : ''}</div>`;
}

// ---------- sheets ----------
const layer = () => $('layer');
const sheetOpen = () => !!layer().firstChild;
function closeSheet() { layer().innerHTML = ''; S.ed = null; }
function sheet(html, cls = '') { layer().innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet ${cls}" role="dialog" aria-modal="true">${cls.includes('full') ? '' : '<div class="grab"></div>'}${html}</div></div>`; }
let toastT;
function toast(t) { document.querySelectorAll('.toast').forEach(x => x.remove()); const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); clearTimeout(toastT); toastT = setTimeout(() => d.remove(), 2200); }

function praySheet(id) {
  const p = PRAYERS.find(x => x.id === id), cur = prayLog(S.date, id);
  sheet(`<h3>${pName(id, S.date)} · ${fm(prayerTimes(S.date)[id])}</h3>
  ${[['jamaa', 'فالجماعة', 'فالمسجد ولا مع العائلة', 'var(--accent)'], ['ontime', 'فالوقت', 'بوحدي، فوقتها', 'color-mix(in srgb,var(--accent) 45%,var(--line))'], ['late', 'متأخر', 'صليتها من بعد الوقت', 'var(--warn)'], ['missed', 'فاتتني', 'غادي نقضيها', 'var(--love)']]
    .map(([k, b, s, c]) => `<button class="opt ${cur === k ? 'on' : ''}" data-act="setpray" data-id="${id}" data-v="${k}" style="--k:${c}"><i></i><span><b>${T(b)}</b><small>${T(s)}</small></span></button>`).join('')}
  ${cur ? `<button class="ghost" data-act="setpray" data-id="${id}" data-v="">${T('مسح التسجيل')}</button>` : ''}
  <button class="ghost" data-act="addprayer" data-id="${id}">+ ${T('زيد حاجة بعد {0}', pName(id, S.date))}</button>`);
}

// ----- editor (create / edit) -----
function newDraft(pre = {}) {
  return Object.assign({ id: null, ti: '', e: '', eAuto: true, c: 'sky', mode: 'prayer', side: 'after', a: 'asr', o: 15, at: 9 * 60, d: 30, date: S.date, rep: 'once', days: [], until: '',
    alerts: [0], notes: '', subs: [], habit: false, list: (settings().lists || [])[0] || '' }, pre);
}
function openEditor(draft) { S.ed = draft; drawEditor(); setTimeout(() => { const i = $('ed-ti'); if (i && !draft.id) i.focus(); }, 60); }
function edStart() { const D = S.ed; if (D.mode === 'prayer') return prayerTimes(D.date)[D.a] + (D.side === 'before' ? -D.o : D.o); if (D.mode === 'time') return D.at; return null; }
function edSummary() {
  const D = S.ed, m = edStart(), dt = dayOf(D.date).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  if (D.mode === 'inbox') return T('بلا وقت · فاللائحة «{0}»', esc(T(D.list)));
  if (D.mode === 'allday') return `${dt} · ${T('طول النهار')}`;
  return `${dt} · <b>${fm(m)} – ${fm(m + D.d)}</b> (${dur(D.d)})${D.mode === 'prayer' ? ' · ' + esc(relText(D, D.date)) : ''}`;
}
function stepper(key, val, label, unit) {
  return `<div class="stepper"><button type="button" class="st" data-step="${key}" data-dir="-1" aria-label="-">−</button>
    <div class="sv"><input id="ed-${key}" inputmode="numeric" value="${val}" aria-label="${esc(label)}"><small>${esc(unit)}</small></div>
    <button type="button" class="st" data-step="${key}" data-dir="1" aria-label="+">+</button></div>`;
}
function drawEditor() {
  const D = S.ed, icon = D.e || guessIcon(D.ti) || '✅', st = settings();
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button type="button" class="${D[k] === v ? 'on' : ''}" data-ed="${k}" data-v="${v}">${T(l)}</button>`).join('')}</div>`;
  const tomorrow = addDays(todayISO(), 1);
  let when = '';
  if (D.mode === 'prayer') when = `<div class="field">${seg('side', [['before', 'قبل'], ['after', 'بعد']])}
      <div class="chips" style="margin-top:8px">${PRAYERS.map(p => `<button type="button" class="chip ${D.a === p.id ? 'on' : ''}" data-ed="a" data-v="${p.id}">${pName(p.id, D.date)} <small style="opacity:.7">${fm(prayerTimes(D.date)[p.id])}</small></button>`).join('')}</div></div>
    <div class="field"><div class="flabel">${T('بشحال من دقيقة {0} الصلاة', D.side === 'before' ? T('قبل') : T('بعد'))}</div>${stepper('o', D.o, T('الدقايق'), T('دقيقة') + ' → ' + fm(edStart()))}
      <div class="quick">${[0, 5, 10, 15, 20, 30, 45, 60, 90, 120].map(v => `<button type="button" data-ed="o" data-v="${v}">${v ? dur(v) : T('مباشرة')}</button>`).join('')}</div></div>`;
  else if (D.mode === 'time') when = `<div class="field"><div class="flabel">${T('الساعة')}</div>${stepper('at', fm(D.at), T('الساعة'), T('ضغط مطول باش يمشي بالزربة'))}
      <input type="time" class="inp" id="ed-time" value="${fm(D.at)}" style="margin-top:8px"></div>`;
  else if (D.mode === 'inbox') when = `<div class="field"><div class="flabel">${T('اللائحة')}</div><div class="chips">${(st.lists || []).map(l => `<button type="button" class="chip ${D.list === l ? 'on' : ''}" data-ed="list" data-v="${esc(l)}">${esc(T(l))}</button>`).join('')}</div></div>`;
  const durF = D.mode === 'prayer' || D.mode === 'time' ? `<div class="field"><div class="flabel">${T('المدة')}</div>${stepper('d', D.d, T('المدة'), T('دقيقة') + (D.d >= 60 ? ' = ' + dur(D.d) : ''))}
      <div class="quick">${[1, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180].map(v => `<button type="button" data-ed="d" data-v="${v}">${dur(v)}</button>`).join('')}</div></div>` : '';
  const dateF = D.mode !== 'inbox' ? `<div class="field"><div class="flabel">${D.rep === 'once' ? T('النهار') : T('كتبدا من')}</div>
      <div class="chips"><button type="button" class="chip ${D.date === todayISO() ? 'on' : ''}" data-ed="date" data-v="${todayISO()}">${T('اليوم')}</button><button type="button" class="chip ${D.date === tomorrow ? 'on' : ''}" data-ed="date" data-v="${tomorrow}">${T('غدا')}</button>
      <input type="date" class="inp" id="ed-date" value="${D.date}" style="flex:1;min-width:140px;padding:8px 12px;font-size:16px"></div></div>
    <div class="field"><div class="flabel">${T('التكرار')}</div>
      <div class="chips">${[['once', 'مرة وحدة'], ['day', 'كل نهار'], ['days', 'أيام محددة'], ['week', 'كل سيمانة'], ['month', 'كل شهر']].map(([v, l]) => `<button type="button" class="chip ${D.rep === v ? 'on' : ''}" data-ed="rep" data-v="${v}">${T(l)}</button>`).join('')}</div>
      ${D.rep === 'days' ? `<div class="days7">${[6, 0, 1, 2, 3, 4, 5].map(i => `<button type="button" class="${D.days.includes(i) ? 'on' : ''}" data-edday="${i}">${(isEN() ? WD1EN : WD1)[i]}</button>`).join('')}</div>` : ''}
      ${D.rep !== 'once' ? `<div class="quick"><span class="muted" style="align-self:center">${T('حتى:')}</span><input type="date" class="inp" id="ed-until" value="${D.until || ''}" style="width:auto;padding:6px 10px;font-size:16px">${D.until ? `<button type="button" data-ed="until" data-v="">${T('بلا نهاية')}</button>` : ''}</div>` : ''}</div>` : '';
  const alertsF = D.mode === 'prayer' || D.mode === 'time' ? `<div class="field"><div class="flabel">${T('التنبيهات')}</div>
      <div class="chips">${[[0, 'فالبداية'], [5, '5د قبل'], [10, '10د قبل'], [15, '15د قبل'], [30, '30د قبل'], [60, 'ساعة قبل'], [-1, 'فالنهاية']].map(([v, l]) => `<button type="button" class="chip ${D.alerts.includes(v) ? 'on' : ''}" data-edalert="${v}">${T(l)}</button>`).join('')}
      ${D.alerts.filter(v => ![0, 5, 10, 15, 30, 60, -1].includes(v)).map(v => `<button type="button" class="chip on" data-edalert="${v}">${T('{0} قبل', dur(v))}</button>`).join('')}
      <button type="button" class="chip" data-act="customalert">+ ${T('وقت آخر')}</button></div>
      ${!st.notify ? `<div class="muted" style="margin-top:6px;font-size:12px">${T('التنبيهات طافية. شعلها من «المزيد».')}</div>` : ''}</div>` : '';
  const energyF = `<div class="field"><div class="flabel">${T('الطاقة اللي كتاخد')}</div><div class="chips">${ENERGY.map((x, i) => `<button type="button" class="chip ${(+D.en || 0) === i ? 'on' : ''}" data-ed="en" data-v="${i}">${x[0]} ${T(x[1])}</button>`).join('')}</div></div>`;
  layer().innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet full" role="dialog" aria-modal="true" style="--cc:${col(D.c)}">
    <div class="ed-top"><div class="grab" style="margin-top:10px"></div><div class="ed-head"><button type="button" class="ed-icon" data-act="icons" aria-label="${T('الأيقونة')}">${esc(icon)}<span class="ed-pen">✎</span></button>
      <div class="ed-texts"><input class="ed-title inp" id="ed-ti" value="${esc(D.ti)}" placeholder="${T('شنو غادي دير؟')}" autocomplete="off">
      <textarea class="ed-desc" id="ed-notes" rows="1" placeholder="${T('زيد وصف، رابط، دعاء...')}">${esc(D.notes)}</textarea></div></div>
      <div class="colors ed-colors">${COLORS.map(c => `<button type="button" class="${D.c === c ? 'on' : ''}" style="--cc:${col(c)}" data-ed="c" data-v="${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="ed-sum" id="ed-sum">${edSummary()}</div>
      <div class="muted ed-hint">${T('✨ تقدر تكتب: «قرآن 20د بعد الفجر لمدة 15د غدا»')}</div></div>
    <div class="ed-body">
      <div class="field"><div class="flabel">${T('الوقت')}</div>${seg('mode', [['prayer', 'مع صلاة'], ['time', 'ساعة'], ['allday', 'طول النهار'], ['inbox', 'بلا وقت']])}</div>
      ${when}${durF}${dateF}
      ${energyF}${alertsF}
      <div class="field"><div class="flabel">${T('مهام صغار')}</div><div class="subs">${D.subs.map((s, i) => `<div class="subt" style="--cc:${col(D.c)}"><button type="button" class="chk ${s.done ? 'on' : ''}" data-edsub="${i}">${IC.check}</button><input value="${esc(s.t)}" data-subin="${i}" aria-label="${T('مهمة صغيرة')}"><button type="button" class="x" data-edsubdel="${i}" aria-label="${T('حيد')}">×</button></div>`).join('')}
        <button type="button" class="chip" data-act="addsub" style="align-self:flex-start">+ ${T('زيد مهمة صغيرة')}</button></div></div>
      ${D.mode !== 'inbox' ? `<div class="setrow" style="border:0"><div class="tx"><b>${T('عادة')}</b><small>${T('تبان فصفحة العادات مع الـ streak')}</small></div><button type="button" class="toggle ${D.habit ? 'on' : ''}" data-act="edhabit" aria-pressed="${D.habit}"></button></div>` : ''}
      <button class="primary" data-act="edsave" style="margin-top:8px">${D.id ? T('حفظ') : T('زيد')}</button>
      ${D.id && D.mode !== 'inbox' && D.mode !== 'allday' ? `<button class="ghost" data-act="focus" data-id="${D.id}">▶ ${T('ابدا Focus')}</button>` : ''}
      ${D.id ? `<button class="ghost" data-act="eddup">${T('نسخ')}</button><button class="ghost danger" data-act="eddel">${T('حذف')}</button>` : `<button class="ghost" data-act="close">${T('إلغاء')}</button>`}
    </div></div></div>`;
}
// "Smart" typing: «قرآن 20د بعد الفجر لمدة 15د غدا» / "quran 20 min after fajr for 15m tomorrow"
const PWORDS = { fajr: ['الفجر', 'الصبح', 'fajr', 'sobh'], dhuhr: ['الظهر', 'الجمعة', 'dhuhr', 'zuhr', 'duhr'], asr: ['العصر', 'asr'], maghrib: ['المغرب', 'maghrib'], isha: ['العشاء', 'العشا', 'isha'] };
const UNIT = '(د|دقيقة|دقايق|دقائق|دق|min|mins|minutes|m|س|ساعة|ساعات|h|hour|hours)';
const toMin = (n, u) => /^(س|ساعة|ساعات|h|hour|hours)$/i.test(u || '') ? Math.round(n * 60) : Math.round(n);
function smartParse(D) {
  const t = ' ' + (D.ti || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)) + ' ';
  let hit = false;
  for (const [pid, ws] of Object.entries(PWORDS)) for (const w of ws) {
    const re = new RegExp(`(?:(\\d+(?:[.,]\\d+)?)\\s*${UNIT}?\\s*)?(بعد|قبل|after|before)\\s+(?:ال)?${w.replace(/^ال/, '')}`, 'i');
    const m = t.match(re);
    if (m) { D.mode = 'prayer'; D.a = pid; D.side = /قبل|before/i.test(m[3]) ? 'before' : 'after'; if (m[1]) D.o = clamp(toMin(parseFloat(m[1].replace(',', '.')), m[2]), 0, 720); hit = true; break; }
  }
  const dm = t.match(new RegExp(`(?:لمدة|مدة|for)\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT}`, 'i')) || (!hit ? null : null);
  if (dm) D.d = clamp(toMin(parseFloat(dm[1].replace(',', '.')), dm[2]), 1, 1440);
  const at = t.match(/(?:ف|على|at)\s*(\d{1,2}):(\d{2})/i);
  if (at && !hit) { D.mode = 'time'; D.at = clamp(+at[1] * 60 + +at[2], 0, 1439); }
  if (/\s(غدا|غدوة|tomorrow)\s/i.test(t)) D.date = addDays(todayISO(), 1);
  if (/\s(كل نهار|كل يوم|every ?day|daily)\s/i.test(t)) D.rep = 'day';
}
function cleanTitle(s) {
  let t = ' ' + s + ' ';
  for (const ws of Object.values(PWORDS)) for (const w of ws) t = t.replace(new RegExp(`(?:\\d+(?:[.,]\\d+)?\\s*${UNIT}?\\s*)?(بعد|قبل|after|before)\\s+(?:ال)?${w.replace(/^ال/, '')}`, 'ig'), ' ');
  t = t.replace(new RegExp(`(?:لمدة|مدة|for)\\s*\\d+(?:[.,]\\d+)?\\s*${UNIT}`, 'ig'), ' ').replace(/(?:ف|على|at)\s*\d{1,2}:\d{2}/ig, ' ').replace(/\s(غدا|غدوة|tomorrow|كل نهار|كل يوم|every ?day|daily)(?=\s)/ig, ' ');
  return t.replace(/\s+/g, ' ').trim() || s.trim();
}
function redrawKeepFocus() { const i = $('ed-ti'), pos = i ? i.selectionStart : 0; drawEditor(); const j = $('ed-ti'); if (j) { j.focus(); try { j.setSelectionRange(pos, pos); } catch (e) { } } }
function refreshSummary() { const s = $('ed-sum'); if (s) s.innerHTML = edSummary(); const ic = document.querySelector('.ed-icon'); if (ic && S.ed.eAuto) ic.textContent = S.ed.e || guessIcon(S.ed.ti) || '✅'; }
function saveEditor() {
  const D = S.ed; D.ti = cleanTitle(($('ed-ti').value || '').trim());
  if (!D.ti) { $('ed-ti').focus(); toast(T('كتب السمية')); return; }
  if (!D.e) D.e = guessIcon(D.ti) || '✅';
  if (D.rep === 'days' && !D.days.length) D.days = [dayOf(D.date).getDay()];
  D.subs = D.subs.filter(s => s.t.trim());
  const data = { ti: D.ti, e: D.e, c: D.c, mode: D.mode, side: D.side, a: D.a, o: clamp(+D.o || 0, 0, 720), at: clamp(+D.at || 0, 0, 1439), d: clamp(+D.d || 1, 1, 1440),
    date: D.date, rep: D.mode === 'inbox' ? 'once' : D.rep, days: D.days, until: D.until, alerts: D.alerts, notes: D.notes, subs: D.subs, habit: D.mode !== 'inbox' && D.habit, list: D.list, en: +D.en || 0 };
  if (D.fromTodo) { const t = rec(D.fromTodo); if (t) { put('block', Object.assign({}, t, data), t.id); } }
  else put('block', data, D.id || undefined);
  const wasNew = !D.id; closeSheet();
  if (data.mode !== 'inbox') { S.date = data.date; if (S.tab === 'tasks' && D.fromTodo) S.tab = 'today'; }
  render(); scheduleAlerts(); toast(wasNew ? T('تزادت ✓') : T('تحفظات ✓'));
}
function iconSheet() {
  const q = S.icq.trim().toLowerCase();
  const cats = ICONS.map(c => ({ c, items: c.items.filter(it => !q || it.k.toLowerCase().includes(q) || it.e === q) })).filter(x => x.items.length);
  const sug = guessIcon(S.ed.ti);
  layer().insertAdjacentHTML('beforeend', `<div class="scrim" data-act="icclose" id="icscrim" style="z-index:25"><div class="sheet" role="dialog"><div class="grab"></div><h3>${T('ختار أيقونة')}</h3>
    <input class="inp" id="icq" placeholder="${T('قلب: قرآن، رياضة، قهوة...')}" value="${esc(S.icq)}" autocomplete="off">
    <div id="icres">${iconGrid(cats, sug)}</div>
    <div class="field" style="margin-top:12px"><div class="flabel">${T('ولا كتب أي emoji')}</div><input class="inp" id="icown" maxlength="8" placeholder="🙂"></div></div></div>`);
  setTimeout(() => { const i = $('icq'); if (i) i.focus(); }, 60);
}
function iconGrid(cats, sug) {
  return (sug && !S.icq ? `<div class="iccat">${T('مقترحة')}</div><div class="icgrid"><button data-icon="${sug}">${sug}</button></div>` : '') +
    cats.map(x => `<div class="iccat">${isEN() ? x.c.en : T(x.c.ar)}</div><div class="icgrid">${x.items.map(it => `<button class="${S.ed.e === it.e ? 'on' : ''}" data-icon="${it.e}" title="${esc(it.k)}">${it.e}</button>`).join('')}</div>`).join('') || `<p class="muted">${T('ما لقيت والو')}</p>`;
}

// long-press steppers: one minute per tap, faster while held
let hold = null;
function stepOnce(key, dir) {
  const D = S.ed; if (!D) return;
  if (key === 'o') D.o = clamp((+D.o || 0) + dir, 0, 720);
  if (key === 'd') D.d = clamp((+D.d || 0) + dir, 1, 1440);
  if (key === 'at') D.at = ((+D.at || 0) + dir + 1440) % 1440;
  const inp = $('ed-' + key); if (inp) inp.value = key === 'at' ? fm(D.at) : D[key];
  const t = $('ed-time'); if (t && key === 'at') t.value = fm(D.at);
  const small = inp && inp.nextElementSibling;
  if (small && key === 'o') small.textContent = T('دقيقة') + ' → ' + fm(edStart());
  if (small && key === 'd') small.textContent = T('دقيقة') + (D.d >= 60 ? ' = ' + dur(D.d) : '');
  refreshSummary();
}
function startHold(btn) {
  const key = btn.dataset.step, dir = +btn.dataset.dir; let n = 0;
  stepOnce(key, dir);
  const tick = () => { n++; const step = n > 40 ? 10 : n > 15 ? 5 : 1; stepOnce(key, dir * step); hold = setTimeout(tick, n > 6 ? 70 : 140); };
  hold = setTimeout(tick, 420);
}
const stopHold = () => { clearTimeout(hold); hold = null; };

function placeTodo(id) { const t = rec(id); if (!t) return; openEditor(Object.assign(newDraft(), JSON.parse(JSON.stringify(t)), { id: t.id, mode: 'prayer', date: S.date >= todayISO() ? S.date : todayISO(), eAuto: !t.e, fromTodo: null })); }
function openBlock(id) {
  if (String(id).startsWith('isl-')) { const v = islamicDay(S.date).blocks.find(x => x.id === id); if (v) sheet(`<h3>${esc(v.e)} ${esc(v.ti)}</h3><div class="muted">${esc(relText(v, S.date))}</div><button class="primary" data-act="tick" data-id="${esc(id)}" style="margin-top:14px">${isDone(v, S.date) ? T('رجّعها ما مديراش') : T('كمّلتها ✓')}</button>`); return; }
  if (String(id).startsWith('love-')) { const v = loveBlocks(S.date).find(x => x.id === id); if (!v) return;
    sheet(`<h3>${esc(v.e)} ${esc(v.ti)}</h3><div class="muted">♥ ${esc(v.tag)}${v.note ? '<br>' + esc(v.note) : ''}</div><p class="muted">${T('هادي جاية من Your Love. بدلها تما.')}</p>${v.noTick ? '' : `<button class="primary" data-act="tick" data-id="${esc(id)}">${v.done ? T('رجّعها ما مديراش') : T('كمّلتها ✓')}</button>`}`); return; }
  const b = rec(id); if (!b) return;
  if (b.rep && b.rep !== 'once' && b.mode !== 'inbox') {
    const sd = rec(doneId(b, S.date)), subDone = (sd && sd.subs) || {};
    sheet(`<h3>${esc(b.e)} ${esc(b.ti)}</h3><div class="muted">${esc(relText(b, S.date))} · ${dur(b.d)} · ↻ ${esc(repText(b))}</div>
      ${b.notes ? `<p style="white-space:pre-wrap">${esc(b.notes)}</p>` : ''}
      ${(b.subs || []).length ? `<div class="subs" style="margin:12px 0">${b.subs.map((s, i) => `<div class="subt" style="--cc:${col(b.c)}"><button class="chk ${subDone[i] ? 'on' : ''}" data-act="occsub" data-id="${b.id}" data-v="${i}">${IC.check}</button><span>${esc(s.t)}</span><span></span></div>`).join('')}</div>` : ''}
      <button class="primary" data-act="focus" data-id="${b.id}" style="margin-top:12px">▶ ${T('ابدا Focus')}</button>
      <button class="ghost" data-act="edit" data-id="${b.id}">${T('بدّل (كل المرات)')}</button>
      <button class="ghost" data-act="skip" data-id="${b.id}">${T('حيدها غير هاد النهار')}</button>
      <button class="ghost danger" data-act="stoprep" data-id="${b.id}">${T('وقّف التكرار من هنا')}</button>`);
    return;
  }
  openEditor(Object.assign(newDraft(), JSON.parse(JSON.stringify(b)), { eAuto: false }));
}

function listSheet() {
  const st = settings();
  sheet(`<h3>${T('اللوائح')}</h3><div class="subs">${(st.lists || []).map((l, i) => `<div class="subt" style="grid-template-columns:1fr 30px"><span>${esc(T(l))}</span><button class="x" data-act="dellist" data-v="${i}" aria-label="${T('حيد')}">×</button></div>`).join('')}</div>
  <form class="addrow" data-form="newlist"><input class="inp" id="nl" placeholder="${T('لائحة جديدة')}"><button class="sbtn">${T('زيد')}</button></form>`);
}
function choiceSheet(title, opts, act, cur) {
  sheet(`<h3>${title}</h3>${opts.map(([v, l, s]) => `<button class="opt ${String(cur) === String(v) ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}"><span><b>${esc(l)}</b>${s ? `<small>${esc(s)}</small>` : ''}</span></button>`).join('')}`);
}
function adjustSheet() {
  const st = settings(), adj = st.adj || {}, pt = prayerTimes(todayISO()), base = window.PT.METHODS[st.method].adj || {};
  sheet(`<h3>${T('تعديل الدقايق')}</h3><p class="muted">${T('زيد ولا نقص دقايق لكل صلاة باش تطابق المسجد ديالك. (الطريقة كتزيد بوحدها: {0})', Object.entries(base).map(([k, v]) => pName(k) + ' +' + v).join('، ') || '0')}</p>
  ${PRAYERS.map(p => `<div class="setrow"><div class="tx"><b>${pName(p.id)}</b><small>${fm(pt[p.id])}</small></div>
    <div class="stepper" style="padding:3px;gap:4px"><button class="st" style="width:38px;height:38px;font-size:20px" data-act="adj" data-id="${p.id}" data-v="-1">−</button><span style="min-width:38px;text-align:center;font-weight:700">${adj[p.id] > 0 ? '+' : ''}${adj[p.id] || 0}</span><button class="st" style="width:38px;height:38px;font-size:20px" data-act="adj" data-id="${p.id}" data-v="1">+</button></div></div>`).join('')}
  <button class="ghost" data-act="adjreset">${T('رجّع كلشي لـ 0')}</button>`);
}

// ---------- events ----------
document.addEventListener('pointerdown', e => { const b = e.target.closest('[data-step]'); if (b) { e.preventDefault(); startHold(b); } });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => document.addEventListener(ev, stopHold));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sheetOpen()) { const ic = $('icscrim'); if (ic) ic.remove(); else closeSheet(); }
  const b = e.target.closest && e.target.closest('[data-step]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); stepOnce(b.dataset.step, +b.dataset.dir); }
});
document.addEventListener('input', e => {
  const id = e.target.id, D = S.ed;
  if (id === 'icq') { S.icq = e.target.value; const q = S.icq.trim().toLowerCase(); $('icres').innerHTML = iconGrid(ICONS.map(c => ({ c, items: c.items.filter(it => !q || it.k.toLowerCase().includes(q)) })).filter(x => x.items.length), guessIcon(D && D.ti)); return; }
  if (!D) return;
  if (id === 'ed-ti') { D.ti = e.target.value; const before = JSON.stringify([D.a, D.side, D.o, D.d, D.date, D.mode]); smartParse(D); refreshSummary(); if (JSON.stringify([D.a, D.side, D.o, D.d, D.date, D.mode]) !== before) redrawKeepFocus(); }
  if (id === 'ed-notes') { D.notes = e.target.value; e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }
  if (e.target.dataset.subin !== undefined) D.subs[+e.target.dataset.subin].t = e.target.value;
});
document.addEventListener('change', e => {
  const id = e.target.id, D = S.ed;
  if (id === 'icown' && e.target.value.trim()) { D.e = e.target.value.trim(); D.eAuto = false; $('icscrim').remove(); drawEditor(); return; }
  if (!D) return;
  if (id === 'ed-o' || id === 'ed-d') { const k = id.slice(3), v = parseInt(e.target.value, 10); if (!isNaN(v)) D[k] = clamp(v, k === 'd' ? 1 : 0, k === 'd' ? 1440 : 720); drawEditor(); }
  if (id === 'ed-at' || id === 'ed-time') { const [h, m] = String(e.target.value).split(':').map(Number); if (!isNaN(h)) D.at = clamp(h * 60 + (m || 0), 0, 1439); drawEditor(); }
  if (id === 'ed-date' && e.target.value) { D.date = e.target.value; drawEditor(); }
  if (id === 'ed-until') { D.until = e.target.value; drawEditor(); }
});
document.addEventListener('submit', e => {
  const f = e.target.dataset.form; if (!f) return; e.preventDefault();
  if (f === 'quicktodo') { const v = $('qt').value.trim(); if (!v) return; const list = S.listTab === 'all' ? (settings().lists || [''])[0] : S.listTab;
    put('block', { ti: v, e: guessIcon(v) || '✅', c: 'sky', mode: 'inbox', side: 'after', a: 'asr', o: 15, at: 540, d: 30, date: todayISO(), rep: 'once', days: [], alerts: [0], notes: '', subs: [], habit: false, list }); render(); setTimeout(() => { const q = $('qt'); if (q) q.focus(); }, 30); }
  if (f === 'newlist') { const v = $('nl').value.trim(); if (!v) return; const st = settings(); if (!(st.lists || []).includes(v)) setSettings({ lists: (st.lists || []).concat(v) }); listSheet(); render(); }
});
document.addEventListener('click', e => {
  const t = e.target;
  const ic = t.closest('[data-icon]'); if (ic) { S.ed.e = ic.dataset.icon; S.ed.eAuto = false; S.icq = ''; drawEditor(); return; }
  const ed = t.closest('[data-ed]');
  if (ed && S.ed) { let v = ed.dataset.v; const k = ed.dataset.ed; if (['o', 'd', 'en'].includes(k)) v = +v; S.ed[k] = v;
    if (k === 'rep' && v === 'days' && !S.ed.days.length) S.ed.days = [dayOf(S.ed.date).getDay()];
    if (k === 'mode' && v === 'time' && S.ed.at == null) S.ed.at = 540;
    if (k === 'mode' && v === 'time') { const m = edStartFor('prayer'); if (m != null) S.ed.at = ((m % 1440) + 1440) % 1440; }
    drawEditor(); return; }
  const dd = t.closest('[data-edday]'); if (dd) { const i = +dd.dataset.edday, a = S.ed.days; S.ed.days = a.includes(i) ? a.filter(x => x !== i) : a.concat(i); drawEditor(); return; }
  const al = t.closest('[data-edalert]'); if (al) { const v = +al.dataset.edalert, a = S.ed.alerts; S.ed.alerts = a.includes(v) ? a.filter(x => x !== v) : a.concat(v); drawEditor(); return; }
  const sd = t.closest('[data-edsub]'); if (sd) { const s = S.ed.subs[+sd.dataset.edsub]; s.done = !s.done; drawEditor(); return; }
  const sx = t.closest('[data-edsubdel]'); if (sx) { S.ed.subs.splice(+sx.dataset.edsubdel, 1); drawEditor(); return; }
  const b = t.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id, v = b.dataset.v;
  if (a === 'scrim') { if (t === b) closeSheet(); return; }
  if (a === 'icclose') { if (t === b) b.remove(); return; }
  if (a === 'close') { closeSheet(); return; }
  if (a === 'tab') { S.tab = v; render(); scrollTo(0, 0); if (v === 'today') scrollToNow(); return; }
  if (a === 'pickday') { S.date = v; render(); return; }
  if (a === 'week') { S.date = addDays(S.date, +v); render(); return; }
  if (a === 'gotoday') { S.date = todayISO(); render(); scrollToNow(); return; }
  if (a === 'pray') { praySheet(id); return; }
  if (a === 'setpray') { if (v) put('pray', { st: v, date: S.date, p: id }, `pray:${S.date}:${id}`); else del(`pray:${S.date}:${id}`); closeSheet(); render(); if (v && v !== 'missed') toast(T('تقبل الله')); return; }
  if (a === 'addprayer') { closeSheet(); openEditor(newDraft({ mode: 'prayer', a: id, side: 'after', o: 10 })); return; }
  if (a === 'add' || a === 'newhabit') { openEditor(newDraft(a === 'newhabit' ? { habit: true, rep: 'day' } : S.tab === 'tasks' ? { mode: 'inbox', list: S.listTab === 'all' ? (settings().lists || [''])[0] : S.listTab } : nearDraft())); return; }
  if (a === 'addat') { const m = +v, pt = prayerTimes(S.date), p = [...PRAYERS].reverse().find(p => pt[p.id] <= m) || PRAYERS[0]; openEditor(newDraft({ mode: 'prayer', a: p.id, side: pt[p.id] <= m ? 'after' : 'before', o: Math.abs(m - pt[p.id]) })); return; }
  if (a === 'open') { openBlock(id); return; }
  if (a === 'edit') { const r = rec(id); if (!r) return; closeSheet(); openEditor(Object.assign(newDraft(), JSON.parse(JSON.stringify(r)), { eAuto: false })); return; }
  if (a === 'tick') {
    if (String(id).startsWith('love-')) { const lvb = loveBlocks(S.date).find(x => x.id === id); if (lvb) loveTick(lvb); closeSheet(); return; }
    const r = rec(id) || (String(id).startsWith('isl-') ? { id } : null); if (!r) return; const did = doneId(r, S.date);
    if (rec(did)) del(did); else { put('done', { b: id, date: S.date, at: Date.now() }, did); if (navigator.vibrate) navigator.vibrate(15); }
    if (sheetOpen()) closeSheet(); render(); return;
  }
  if (a === 'occsub') { const r = rec(id), did = doneId(r, S.date), cur = rec(did), subs = Object.assign({}, (cur && cur.subs) || {}); subs[v] = !subs[v];
    put('done', Object.assign({ b: id, date: S.date }, cur ? { at: cur.at } : {}, { subs, partial: !cur }), did); if (!cur) DB.recs[did].deleted = false;
    openBlock(id); render(); return; }
  if (a === 'skip') { const r = rec(id); put('block', { skips: (r.skips || []).concat(S.date) }, id); closeSheet(); render(); toast(T('تحيدات غير اليوم')); return; }
  if (a === 'stoprep') { const r = rec(id); if (S.date <= r.date) del(id); else put('block', { until: addDays(S.date, -1) }, id); closeSheet(); render(); return; }
  if (a === 'odtoday') { put('block', { date: todayISO() }, id); render(); toast(T('ترجعات لليوم ✓')); return; }
  if (a === 'oddone') { const r = rec(id); put('done', { b: id, date: r.date, at: Date.now() }, doneId(r, r.date)); render(); return; }
  if (a === 'oddel') { del(id); render(); return; }
  if (a === 'focus') { closeSheet(); startFocus(id); return; }
  if (a === 'focusend') { endFocus(v === 'done'); return; }
  if (a === 'focuspause') { FOC.paused = !FOC.paused; if (!FOC.paused) FOC.end = Date.now() + FOC.left; drawFocus(); return; }
  if (a === 'todo') { const r = rec(id); put('block', { doneAt: r.doneAt ? null : Date.now() }, id); render(); return; }
  if (a === 'place') { placeTodo(id); return; }
  if (a === 'list') { S.listTab = v; render(); return; }
  if (a === 'newlist' || a === 'lists') { listSheet(); return; }
  if (a === 'dellist') { const st = settings(), l = (st.lists || []).slice(); l.splice(+v, 1); setSettings({ lists: l }); listSheet(); render(); return; }
  if (a === 'starter') { put('block', starterBlock(STARTERS[+v])); render(); toast(T('تزادت ✓')); return; }
  // editor
  if (a === 'icons') { S.icq = ''; iconSheet(); return; }
  if (a === 'addsub') { S.ed.subs.push({ t: '', done: false }); drawEditor(); const ins = document.querySelectorAll('[data-subin]'); if (ins.length) ins[ins.length - 1].focus(); return; }
  if (a === 'edhabit') { S.ed.habit = !S.ed.habit; if (S.ed.habit && S.ed.rep === 'once') S.ed.rep = 'day'; drawEditor(); return; }
  if (a === 'customalert') { const n = parseInt(window.prompt ? (prompt(T('شحال من دقيقة قبل؟')) || '') : '', 10); if (n > 0 && !S.ed.alerts.includes(n)) { S.ed.alerts.push(n); drawEditor(); } return; }
  if (a === 'edsave') { saveEditor(); return; }
  if (a === 'eddel') { if (b.dataset.sure) { del(S.ed.id); closeSheet(); render(); toast(T('تحذفات')); } else { b.dataset.sure = 1; b.textContent = T('متأكد؟ ضغط مرة أخرى'); } return; }
  if (a === 'eddup') { const D = S.ed; D.ti = $('ed-ti').value; D.id = null; D.fromTodo = null; saveEditor(); return; }
  // settings
  if (a === 'signin') { signIn(); return; }
  if (a === 'signout') { signOut(); return; }
  if (a === 'city') { sheet(`<h3>${T('المدينة')}</h3><button class="ghost" data-act="geo" style="margin-top:0">📍 ${T('استعمل البلاصة ديالي')}</button><div class="city" style="margin-top:10px">${CITIES.map(c => `<button class="chip ${settings().city === c[0] ? 'on' : ''}" data-act="setcity" data-v="${c[0]}">${isEN() ? c[1] : c[0]}</button>`).join('')}</div>`); return; }
  if (a === 'setcity') { const c = CITIES.find(x => x[0] === v); setSettings({ city: c[0], lat: c[2], lng: c[3] }); if (DB.meta.onboarded) { closeSheet(); toast(T('تبدلات الأوقات ✓')); } render(); return; }
  if (a === 'geo') { if (!navigator.geolocation) { toast(T('ما قدرتش نجيب البلاصة')); return; }
    navigator.geolocation.getCurrentPosition(p => { setSettings({ city: T('موقعي'), lat: +p.coords.latitude.toFixed(4), lng: +p.coords.longitude.toFixed(4) }); if (DB.meta.onboarded) closeSheet(); render(); toast(T('تبدلات الأوقات ✓')); }, () => toast(T('ما قدرتش نجيب البلاصة')), { timeout: 10000 }); return; }
  if (a === 'method') { choiceSheet(T('طريقة الحساب'), Object.keys(window.PT.METHODS).map(k => [k, T({ morocco: 'وزارة الأوقاف المغربية', mwl: 'رابطة العالم الإسلامي', egypt: 'الهيئة المصرية', makkah: 'أم القرى', isna: 'ISNA', algeria: 'الجزائر', tunisia: 'تونس', france: 'فرنسا', karachi: 'كراتشي' }[k]), `${T('الفجر')} ${window.PT.METHODS[k].fajr}° · ${T('العشاء')} ${window.PT.METHODS[k].isha}${typeof window.PT.METHODS[k].isha === 'number' ? '°' : ''}`]), 'setmethod', settings().method); return; }
  if (a === 'setmethod') { setSettings({ method: v }); closeSheet(); render(); return; }
  if (a === 'adjust') { adjustSheet(); return; }
  if (a === 'adj') { const st = settings(), adj = Object.assign({}, st.adj); adj[id] = clamp((adj[id] || 0) + +v, -30, 30); setSettings({ adj }); adjustSheet(); render(); return; }
  if (a === 'adjreset') { setSettings({ adj: {} }); adjustSheet(); render(); return; }
  if (a === 'islamic') { setSettings({ islamic: settings().islamic === false }); render(); return; }
  if (a === 'hijri') { choiceSheet(T('التاريخ الهجري'), [[-1, '-1', T('نهار قبل')], [0, '0', 'Umm al-Qura'], [1, '+1', T('نهار من بعد')]], 'sethijri', +settings().hijriAdj || 0); return; }
  if (a === 'sethijri') { setSettings({ hijriAdj: +v }); closeSheet(); render(); return; }
  if (a === 'jumua') { setSettings({ jumua: settings().jumua === false }); render(); return; }
  if (a === 'notify') { toggleNotify(); return; }
  if (a === 'prayalert') { choiceSheet(T('تنبيه الصلاة'), [[-1, T('بلا')], [0, T('فالوقت')], [5, T('{0} قبل', dur(5))], [10, T('{0} قبل', dur(10))], [15, T('{0} قبل', dur(15))], [30, T('{0} قبل', dur(30))]], 'setprayalert', settings().prayAlert); return; }
  if (a === 'setprayalert') { setSettings({ prayAlert: +v }); closeSheet(); render(); scheduleAlerts(); return; }
  if (a === 'lang') { choiceSheet(T('اللغة'), [['dar', 'الدارجة'], ['ar', 'العربية'], ['en', 'English']], 'setlang', LANG); return; }
  if (a === 'setlang') { setSettings({ lang: v }); closeSheet(); render(); return; }
  if (a === 'theme') { choiceSheet(T('المظهر'), [['auto', T('تلقائي')], ['light', T('فاتح')], ['dark', T('غامق')]], 'settheme', settings().theme); return; }
  if (a === 'settheme') { setSettings({ theme: v }); applyTheme(); closeSheet(); render(); return; }
  if (a.startsWith('lk-')) { const k = a.slice(3), L = Object.assign({}, settings().link); L[k] = !L[k]; setSettings({ link: L }); render(); return; }
  if (a === 'donate') { const D = CFG.DONATE || {}; const rib = String(D.rib).replace(/\s/g, '');
    sheet(`<h3>🤲 ${T('ساند ميقات')}</h3><p class="muted">${T('جزاك الله خيرا. أي مبلغ كيعاون التطبيق يبقى مجاني و بلا إشهار.')}</p>
      <div class="ribbox"><small>${esc(D.bank || 'CIH Bank')} · RIB</small><b dir="ltr">${esc(rib.replace(/(\d{3})(\d{3})(\d{16})(\d{2})/, '$1 $2 $3 $4'))}</b>${D.name ? `<small>${esc(D.name)}</small>` : ''}</div>
      <button class="primary" data-act="copyrib">${T('نسخ الـ RIB')}</button>`); return; }
  if (a === 'copyrib') { const rib = String((CFG.DONATE || {}).rib).replace(/\s/g, ''); (navigator.clipboard ? navigator.clipboard.writeText(rib) : Promise.reject()).then(() => toast(T('تنسخ ✓'))).catch(() => { const r = document.createRange(), el = document.querySelector('.ribbox b'); r.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast(T('ختار الرقم و نسخو')); }); return; }
  if (a === 'export') { exportData(); return; }
  if (a === 'import') { $('importFile').click(); return; }
  if (a === 'install') { installApp(); return; }
  if (a === 'onb1') { ONB.step = 1; render(); return; }
  if (a === 'onbpick') { const i = +v; ONB.pick.has(i) ? ONB.pick.delete(i) : ONB.pick.add(i); render(); return; }
  if (a === 'onbdone') { [...ONB.pick].forEach(i => put('block', starterBlock(STARTERS[i]))); DB.meta.onboarded = true; save(); render(); scrollToNow(); return; }
});
function edStartFor() { const D = S.ed; if (!D) return null; return prayerTimes(D.date)[D.a] + (D.side === 'before' ? -D.o : D.o); }
function nearDraft() {
  if (S.date !== todayISO()) return { mode: 'prayer', a: 'fajr', side: 'after', o: 15 };
  const n = nowMin(), pt = prayerTimes(S.date), p = [...PRAYERS].reverse().find(p => pt[p.id] <= n);
  if (!p) return { mode: 'prayer', a: 'fajr', side: 'before', o: 30 };
  return { mode: 'prayer', a: p.id, side: 'after', o: clamp(Math.ceil((n - pt[p.id] + 5) / 5) * 5, 0, 720) };
}
function scrollToNow() { setTimeout(() => { const n = document.querySelector('.now'); if (n) window.scrollTo({ top: Math.max(0, n.getBoundingClientRect().top + scrollY - innerHeight * 0.4), behavior: 'smooth' }); }, 60); }

// ---------- focus timer ----------
const FOC = { id: null, end: 0, left: 0, total: 0, paused: false, t: null };
function startFocus(id) {
  const b = rec(id) || islamicDay(S.date).blocks.find(x => x.id === id); if (!b) return;
  const m = startOf(b, S.date), n = nowMin(), rem = (S.date === todayISO() && n >= m && n < m + b.d) ? (m + b.d - n) : b.d;
  Object.assign(FOC, { id, b, total: b.d * 60000, left: rem * 60000, end: Date.now() + rem * 60000, paused: false });
  try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => FOC.lock = l).catch(() => {}); } catch (e) { }
  drawFocus(); clearInterval(FOC.t); FOC.t = setInterval(drawFocus, 1000);
}
function drawFocus() {
  if (!FOC.id) return;
  if (!FOC.paused) FOC.left = Math.max(0, FOC.end - Date.now());
  const b = FOC.b, p = 1 - FOC.left / FOC.total, s = Math.ceil(FOC.left / 1000);
  let el = $('focus'); if (!el) { el = document.createElement('div'); el.id = 'focus'; document.body.appendChild(el); }
  el.className = 'focus'; el.style.setProperty('--cc', col(b.c));
  el.innerHTML = `<div class="focus-in"><div class="muted">${T('Focus')}</div><div class="fring" style="--p:${(p * 100).toFixed(1)}"><div><div style="font-size:44px">${esc(b.e)}</div><b>${pad(Math.floor(s / 60))}:${pad(s % 60)}</b></div></div>
    <h2>${esc(b.ti)}</h2>${b.notes ? `<div class="muted" style="white-space:pre-wrap">${esc(b.notes)}</div>` : ''}
    <div class="focus-btns"><button class="ghost" data-act="focuspause">${FOC.paused ? '▶ ' + T('كمّل') : '⏸ ' + T('وقف شوية')}</button><button class="primary" data-act="focusend" data-v="done">✓ ${T('ساليت')}</button><button class="ghost" data-act="focusend" data-v="">${T('خرج')}</button></div></div>`;
  if (FOC.left <= 0 && !FOC.paused) { clearInterval(FOC.t); notifyNow(`${b.e} ${b.ti}`, T('سالا الوقت ✓')); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
}
function endFocus(done) {
  clearInterval(FOC.t); const el = $('focus'); if (el) el.remove(); try { FOC.lock && FOC.lock.release(); } catch (e) { }
  if (done && FOC.b && !isDone(FOC.b, S.date)) put('done', { b: FOC.id, date: S.date, at: Date.now() }, doneId(FOC.b, S.date));
  FOC.id = null; render(); if (done) toast(T('تبارك الله ✓'));
}

// ---------- export / import ----------
function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'miqat', v: 1, at: new Date().toISOString(), recs: DB.recs }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `miqat-${todayISO()}.json`; document.body.appendChild(a); a.click(); a.remove();
}
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); if (j.app !== 'miqat' || !j.recs) throw 0;
    Object.values(j.recs).forEach(r => { const cur = DB.recs[r.id]; if (!cur || (r.updated_at || 0) > (cur.updated_at || 0)) { DB.recs[r.id] = r; DB.meta.dirty[r.id] = 1; } });
    DB.meta.onboarded = true; save(); scheduleSync(); render(); toast(T('رجعات النسخة ✓'));
  } catch (err) { toast(T('هاد الملف ماشي ديال ميقات')); }
  e.target.value = '';
});

// ---------- install ----------
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
function installApp() {
  if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  sheet(`<h3>${T('ثبّت التطبيق')}</h3><p class="muted" style="line-height:1.9">${ios ? T('فـ Safari: ضغط على زر المشاركة ⬆️ ومن بعد «Add to Home Screen».') : T('فـ Chrome ولا Edge: ضغط على ⋮ ومن بعد «Install app» ولا «Add to Home screen». فالحاسوب كتلقى أيقونة التثبيت فآخر شريط العنوان.')}</p>`);
}

// ---------- notifications (while the app is open or recently backgrounded) ----------
let alertTimers = [];
async function toggleNotify() {
  const st = settings();
  if (st.notify) { setSettings({ notify: false }); render(); scheduleAlerts(); return; }
  if (!('Notification' in window)) { toast(T('هاد المتصفح ما كيدعمش التنبيهات')); return; }
  const p = await Notification.requestPermission();
  if (p !== 'granted') { toast(T('خاصك تسمح بالتنبيهات من إعدادات المتصفح')); return; }
  setSettings({ notify: true }); render(); scheduleAlerts(); notifyNow(T('ميقات'), T('التنبيهات خدامة ✓'));
}
async function notifyNow(title, body) {
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: title + body, lang: isEN() ? 'en' : 'ar', dir: isEN() ? 'ltr' : 'rtl' }); else new Notification(title, { body }); } catch (e) { }
}
function scheduleAlerts() {
  alertTimers.forEach(clearTimeout); alertTimers = [];
  const st = settings(); if (!st.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const t = todayISO(), now = Date.now(), base = dayOf(t).getTime(), list = [];
  const { ev } = dayEvents(t);
  ev.forEach(e => {
    if (e.k === 'gate' && st.prayAlert !== -1) list.push([e.m - (st.prayAlert || 0), st.prayAlert ? T('{0} بعد {1}', pName(e.p.id, t), dur(st.prayAlert)) : T('حان وقت {0}', pName(e.p.id, t)), fm(e.m)]);
    if (e.k === 'item' && !e.b.love && !e.done) (e.b.alerts || []).forEach(a => list.push([a === -1 ? e.m + e.b.d : e.m - a, `${e.b.e} ${e.b.ti}`, a === -1 ? T('سالات دابا') : a ? T('كتبدا بعد {0}', dur(a)) : T('دابا · {0}', dur(e.b.d))]));
  });
  list.forEach(([m, title, body]) => { const at = base + m * 60000 - now; if (at > 0 && at < 864e5) alertTimers.push(setTimeout(() => notifyNow(title, body), at)); });
}

// ---------- cloud sync (Supabase table planner_records) ----------
let syncTimer = null, syncing = false, again = false;
function scheduleSync() { if (!sb || !S.user) return; clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1200); }
function setSync(s) { S.sync = s; const d = document.querySelector('.syncdot'); if (d) d.className = 'syncdot ' + s; }
async function sync() {
  if (!sb || !S.user) return;
  if (syncing) { again = true; return; }
  if (!navigator.onLine) { setSync('off'); return; }
  syncing = true; setSync('busy');
  try {
    let from = 0, maxTs = DB.meta.lastPull, changed = false;
    for (;;) {
      let q = sb.from('planner_records').select('id,type,data,updated_at,deleted,server_ts').order('server_ts', { ascending: true }).range(from, from + 999);
      if (DB.meta.lastPull) q = q.gt('server_ts', DB.meta.lastPull);
      const { data, error } = await q; if (error) { if (/planner_records|42P01|PGRST20/.test((error.message || '') + error.code)) S.dbMissing = true; throw error; }
      S.dbMissing = false;
      data.forEach(r => { const cur = DB.recs[r.id]; if (!cur || r.updated_at >= (cur.updated_at || 0)) { DB.recs[r.id] = Object.assign({}, r.data, { id: r.id, type: r.type, updated_at: r.updated_at, deleted: r.deleted }); delete DB.meta.dirty[r.id]; changed = true; } maxTs = r.server_ts; });
      if (data.length < 1000) break; from += 1000;
    }
    const ids = Object.keys(DB.meta.dirty);
    for (let i = 0; i < ids.length; i += 300) {
      const rows = ids.slice(i, i + 300).map(id => DB.recs[id]).filter(Boolean).map(r => ({ id: r.id, type: r.type, data: r, updated_at: r.updated_at, deleted: !!r.deleted }));
      if (!rows.length) continue;
      const { error } = await sb.from('planner_records').upsert(rows, { onConflict: 'user_id,id' }); if (error) throw error;
      rows.forEach(r => { if (DB.recs[r.id] && DB.recs[r.id].updated_at === r.updated_at) delete DB.meta.dirty[r.id]; });
    }
    if (recs('block').length || recs('pray').length) DB.meta.onboarded = true;
    DB.meta.lastPull = maxTs; save(); setSync('ok');
    if (changed && !sheetOpen()) { Object.keys(ptCache).forEach(k => delete ptCache[k]); render(); applyTheme(); }
  } catch (e) { console.error('sync', e); setSync('err'); }
  finally { syncing = false; if (again) { again = false; scheduleSync(); } }
}
async function signIn() {
  if (!sb) { toast(T('الحساب مازال ما مفعّلش فهاد النسخة.')); return; }
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
  if (error) toast(error.message);
}
async function signOut() { await sb.auth.signOut(); S.user = null; LOVE.ok = false; DB.meta.lastPull = null; save(); render(); }
function initCloud() {
  if (!CLOUD) return;
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'miqat-auth' } });
  sb.auth.onAuthStateChange((ev, session) => {
    const was = S.user && S.user.id; S.user = session ? session.user : null;
    if (S.user && S.user.id !== was) {
      if (DB.meta.owner && DB.meta.owner !== S.user.id) DB.meta.lastPull = null;
      DB.meta.owner = S.user.id; Object.keys(DB.recs).forEach(id => { DB.meta.dirty[id] = 1; }); save();
      sync().then(loadLove);
    }
    render();
  });
  const errp = new URLSearchParams(location.hash.slice(1)).get('error_description') || new URLSearchParams(location.search).get('error_description');
  if (errp) setTimeout(() => toast(errp), 400);
  window.addEventListener('online', scheduleSync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sync(); loadLove(); render(); scheduleAlerts(); } });
}

// ---------- boot ----------
applyLang(); applyTheme();
if (settings().theme === 'auto') matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
render(); scrollToNow();
initCloud(); scheduleAlerts();
setInterval(() => { if (!sheetOpen() && S.tab === 'today' && document.visibilityState === 'visible') render(); }, 60000);
let lastDay = todayISO();
setInterval(() => { const t = todayISO(); if (t !== lastDay) { if (S.date === lastDay) S.date = t; lastDay = t; render(); scheduleAlerts(); } }, 30000);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
$('fab').addEventListener('click', () => { if (S.tab === 'tasks') openEditor(newDraft({ mode: 'inbox', list: S.listTab === 'all' ? (settings().lists || [''])[0] : S.listTab })); else openEditor(newDraft(S.tab === 'habits' ? { habit: true, rep: 'day' } : nearDraft())); });
document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
window.MIQAT = { DB, S, render };
})();
