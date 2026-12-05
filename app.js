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
const LANGS = { dar: 0, ar: 1, en: 2, fr: 3 };
const LANG_LIST = [['dar', 'الدارجة'], ['ar', 'العربية'], ['fr', 'Français'], ['en', 'English']];
let LANG = 'dar';
function T(key, ...vars) {
  let s = key;
  if (LANG !== 'dar') { const row = (window.MIQAT_I18N || {})[key]; if (row) s = row[LANGS[LANG] - 1] || (LANG === 'fr' ? row[1] : '') || key; }
  vars.forEach((v, i) => { s = s.split('{' + i + '}').join(v); });
  return s;
}
const isEN = () => LANG === 'en' || LANG === 'fr'; // = Latin script, left-to-right
const isFR = () => LANG === 'fr';
const locale = () => isFR() ? 'fr-FR' : isEN() ? 'en-GB' : 'ar-MA';
function dur(d) {
  d = Math.round(d);
  if (isFR()) return d >= 60 ? Math.floor(d / 60) + 'h' + (d % 60 ? pad(d % 60) : '') : d + ' min';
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
  if (b.mode === 'inbox' || b.paused) return false;
  if (date < b.date) return false;
  if (b.yearly) return date.slice(5) === b.date.slice(5) && (!b.until || date <= b.until) && !(b.skips || []).includes(date);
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
  if (b.moves && b.moves[date] != null) return b.moves[date];
  if (b.mode === 'time') return b.at;
  if (b.mode === 'prayer') { const pt = prayerTimes(date); return pt[b.a] + (b.side === 'before' ? -b.o : b.o); }
  return null;
}
const doneId = (b, date) => `done:${b.id}:${date}`;
const isDone = (b, date) => { const r = rec(doneId(b, date)); return !!r && !r.partial; };
function relText(b, date) {
  if (b.mode === 'prayer') return b.o === 0 ? (b.side === 'before' ? T('قبل {0} مباشرة', pName(b.a, date)) : T('مع {0}', pName(b.a, date))) : T(b.side === 'before' ? '{0} قبل {1}' : '{0} بعد {1}', dur(b.o), pName(b.a, date));
  if (b.mode === 'time') return T('ساعة محددة');
  return '';
}
const repText = b => ({ once: '', day: T('كل نهار'), days: (b.days || []).map(i => T(WD[i])).join('، '), week: T('كل سيمانة'), month: T('كل شهر') })[b.rep || 'once'];
const WD = ['الحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WD1 = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const WD1EN_ = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], WD1FR = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const WD1EN = new Proxy(WD1EN_, { get: (o, k) => (isFR() ? WD1FR : o)[k] });

// ---------- colors & icons ----------
const ENERGY = [['✨', 'تلقائي'], ['🔋', 'خفيفة'], ['⚡', 'متوسطة'], ['⚡⚡', 'تقيلة'], ['🔥', 'بزاف'], ['🌿', 'كترجع الطاقة']];
// energy cost of an item: chosen level, or auto from its length; rest/sleep items give energy back (Structured-like)
const isRest = b => +b.en === 5 || (!+b.en && (/😴|🛌|🧘|🌿/.test(b.e || '') || /راحة|نعاس|قيلولة|نعس|rest|nap|sleep/i.test(b.ti || '')));
function enCost(b) { const d = +b.d || 0; if (isRest(b)) return -Math.max(1, Math.round(d / 30)); if (+b.en >= 1 && +b.en <= 4) return +b.en; return d < 10 ? 0 : d < 30 ? 1 : d < 60 ? 2 : d < 120 ? 3 : 4; }
const COLORS = ['coral', 'sun', 'lime', 'mint', 'teal', 'sky', 'indigo', 'violet', 'rose', 'red', 'brown', 'slate'];
const col = c => `var(--c-${c || 'sky'})`;
// ---------- icons: one line-icon set shipped with the app (icons.js); old emoji values map onto it ----------
const ICO = window.MIQAT_ICONS || {}, EMAP = window.MIQAT_EMAP || {};
const toI = e => (e && EMAP[e] ? 'i:' + EMAP[e] : e);
function ie(e, cls = '') {
  if (!e) return '';
  const n = String(e).startsWith('i:') ? String(e).slice(2) : EMAP[e];
  return n && ICO[n] ? `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n]}</svg>` : esc(e);
}
// every emoji left in the interface becomes the matching line icon (one consistent set, like the nav bar)
const GLYPH = { '⇅': 'arrow-up-down', '＋': 'plus', '☰': 'menu', '✎': 'pencil', '♥': 'heart', '↻': 'repeat', '⚡⚡': 'zap', '○': 'circle' };
const EKEYS = Object.keys(Object.assign({}, GLYPH, EMAP)).flatMap(k => [k, k.replace(/️/g, '')]).filter((k, i, a) => k && a.indexOf(k) === i).sort((a, b) => b.length - a.length);
const ERE = new RegExp('(' + EKEYS.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')️?', 'g');
const enameOf = k => GLYPH[k] || EMAP[k] || EMAP[k + '️'];
function iconize(root) {
  if (!root || !EKEYS.length) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => { const p = n.parentElement; if (!p || /^(TEXTAREA|INPUT|SCRIPT|STYLE|OPTION)$/.test(p.tagName) || p.closest('.motiv,.dhikr,[contenteditable],.noico')) return NodeFilter.FILTER_REJECT; ERE.lastIndex = 0; return ERE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP; } });
  const L = []; while (w.nextNode()) L.push(w.currentNode);
  L.forEach(n => { const span = document.createElement('span'); span.innerHTML = esc(n.nodeValue).replace(ERE, (m, k) => { const nm = enameOf(k); return nm && ICO[nm] ? ie('i:' + nm) : m; }); n.replaceWith(...span.childNodes); });
}
['app', 'layer', 'nav'].forEach(id => { const el = document.getElementById(id); if (el) new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) iconize(n); else if (n.nodeType === 3 && n.parentElement) iconize(n.parentElement); }))).observe(el, { childList: true, subtree: true }); });
const eTxt = e => (!e || String(e).startsWith('i:') || EMAP[e] ? '' : e + ' '); // text-only places (notifications)
const ICONS = [
  ['عبادة', 'Worship', '📿 أذكار tasbih|📖 قرآن quran read|🕌 مسجد mosque|🤲 دعاء dua|🌙 قيام ليل night|☪️ إسلام islam|🕋 كعبة kaaba|📜 حديث hadith|💧 وضوء wudu|🌅 فجر dawn|🌇 مغرب sunset|⭐ نجمة star|🍽️ إفطار iftar|🫖 سحور suhoor|💝 صدقة charity|🎧 درس lesson'],
  ['صحة', 'Health', '🏃 جري run|🏋️ رياضة gym|🚴 بسكليت bike|🧘 يوغا stretch|🚶 مشي walk|🏊 عوم swim|⚽ كورة football|🥗 ماكلة صحية salad|💊 دوا medicine|🦷 سنان teeth|😴 نعاس sleep|🛌 راحة rest|💦 ما water|🩺 طبيب doctor|🧠 عقل mind|❤️‍🩹 علاج heal'],
  ['خدمة', 'Work', '💻 خدمة laptop work|📧 إيميل email|📞 تلفون call phone|👥 اجتماع meeting|📊 تقرير report|📝 كتابة write|📅 موعد appointment|💼 بيزنس business|🎯 هدف goal|📈 نمو growth|🧾 فاتورة invoice|🖨️ طباعة print|💡 فكرة idea|🛠️ صلاح fix|📦 كولي package|🚚 توصيل delivery'],
  ['قراية', 'Learning', '📚 كتاب book|🎓 دراسة study|✍️ ملاحظات notes|🧮 حساب math|🌍 لغة language|🔬 علوم science|🎨 رسم art|🎹 موسيقى music|🗣️ هضرة speak|🖥️ كورس course|📰 أخبار news|🧩 لغز puzzle'],
  ['الدار', 'Home', '🧹 تنقية clean|🧺 صابون laundry|🍳 طياب cook|🛒 تقضية shopping|🧽 ماعن dishes|🪴 نباتات plants|🛏️ فراش bed|🔧 بريكول repair|🗑️ زبل trash|💡 ضو light|🚿 دوش shower|🧴 عناية care|🍞 خبز bread|🥛 حليب milk|☕ قهوة coffee|🍵 أتاي tea'],
  ['عائلة', 'Family', '❤️ حب love|💑 زوج couple|👨‍👩‍👧 عائلة family|👵 جدة grandma|👶 دري baby|🎁 هدية gift|🎂 عيد ميلاد birthday|💍 زواج wedding|🐈 مشمش قط cat|🐾 حيوان pet|🍽️ عشا dinner|🚗 خرجة outing drive|✈️ سفر travel|🏖️ بحر beach|🎬 فيلم movie|🎮 لعب game'],
  ['فلوس', 'Money', '💰 فلوس money|💳 كارطة card|🏦 بنكة bank|🧾 خلاص bill|📒 حساب budget|💸 مصروف spend|🪙 ادخار save|📉 دين debt'],
  ['أخرى', 'Other', '✅ مهمة task|⏰ منبه alarm|📌 مهم pin|🔔 تذكير reminder|🧳 سفر trip|🗓️ يوم day|🌞 صباح morning|🌜 ليل night|🔥 تحدي challenge|🏆 إنجاز win|🎉 احتفال party|🙏 شكر thanks|✨ جديد new|🧭 اتجاه plan|🕰️ وقت time|📍 بلاصة place']
].map(([ar, en, list]) => ({ ar, en, items: list.split('|').map(s => { const [e, ...k] = s.split(' '); return { e: toI(e), k: k.join(' ') }; }) }));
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
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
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
  document.documentElement.lang = isFR() ? 'fr' : isEN() ? 'en' : 'ar';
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
  LOVE.petsOther = [];
  if (L.pets && ((lget('settings') || { data: {} }).data || {}).petOn !== false) {
    lv('pet').forEach(pet => (PCARE).filter(([k]) => !(pet.data.off || []).includes(k)).forEach(([k, e, nm, a, o]) => {
      const did = lget(`pcare:${pet.id}:${date}:${k}`);
      const carer = pet.data.carer || settings().petCarer || 'partner', mine = carer === 'both' || carer === 'me' || carer === me || !!rec('petme:' + date);
      if (!mine) { LOVE.petsOther.push({ pet, k, e, nm, did, a, o }); return; }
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
  if (wd === 5 && settings().jumua !== false && settings().jumuaPlan !== false) jumuaBlocks(date).forEach(b => blocks.push(b));
  return { chips, blocks, h };
}

// ---------- day assembly ----------
function dayEvents(date) {
  const pt = prayerTimes(date), ev = [];
  if (viewOpt().prayers) PRAYERS.forEach(p => ev.push({ k: 'gate', m: pt[p.id], p }));
  ev.push({ k: 'minor', m: pt.sunrise, ic: '🌅', tx: T('الشروق · الضحى من {0}', fm(pt.sunrise + 15)) });
  const prevMaghrib = prayerTimes(addDays(date, -1)).maghrib, night = pt.fajr + 1440 - prevMaghrib, third = prevMaghrib + night * 2 / 3 - 1440;
  const vo = viewOpt(), blocks = recs('block').filter(b => occurs(b, date) && (b.habit ? vo.habits : vo.tasks)), allday = [];
  if (vo.tasks) recs('block').filter(b => b.mode === 'inbox' && !b.doneAt && (b.plan === date || (b.due === date && date === todayISO()))).forEach(b => allday.push(Object.assign({}, b, { _task: true })));
  const isl = islamicDay(date);
  blocks.concat(vo.love ? loveBlocks(date) : [], isl.blocks).forEach(b => {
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
  try { const d0 = dayOf(date); d0.setDate(d0.getDate() + (+settings().hijriAdj || 0)); return d0.toLocaleDateString(isFR() ? 'fr-u-ca-islamic-umalqura' : isEN() ? 'en-u-ca-islamic-umalqura' : 'ar-MA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s?هـ$/, ''); } catch (e) { return ''; }
}
function header() {
  const d = dayOf(S.date), t = todayISO();
  const wdName = d.toLocaleDateString(locale(), { weekday: 'long' }), mName = d.toLocaleDateString(locale(), { month: 'long' });
  const start = addDays(S.date, -d.getDay());
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const st = settings();
  const pn = planItems(S.date).length, canArr = recs('block').some(b => occurs(b, S.date) && b.mode !== 'allday');
  const title = isEN() ? esc(d.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '')) : `${esc(wdName)} <span>${d.getDate()}</span> ${esc(mName)}`;
  return `<div class="hd"><div><h1>${title}</h1>
    <div class="sub">${esc(hijri(S.date))} · ${esc(isEN() ? (CITIES.find(c => c[0] === st.city) || [, st.city])[1] : T(st.city))}</div></div>
    <div class="hd-btns">${S.date !== t ? `<button class="iconbtn" data-act="gotoday">${T('اليوم')}</button>` : ''}
      ${S.date >= t ? `<button class="hib" data-act="tab" data-v="plan" aria-label="${T('خطط نهارك')}" title="${T('خطط نهارك')}">☀️${pn ? `<i>${pn}</i>` : ''}</button>` : ''}
      ${canArr ? `<button class="hib ${S.arrange ? 'on' : ''}" data-act="arrange" aria-label="${T('رتّب الجدول')}" title="${T('رتّب الجدول')}">↕</button>` : ''}</div></div>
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
  else tags.push(`<span class="tag">${b.moves && b.moves[S.date] != null ? '↕ ' + T('تبدلات غير اليوم') : esc(relText(b, S.date))}</span>`);
  if (b.habit) tags.push(`<span class="tag hb">${T('عادة')}</span>`);
  if (b.rep && b.rep !== 'once' && !b.habit) tags.push(`<span class="tag">↻ ${esc(repText(b))}</span>`);
  if (subs.length) tags.push(`<span class="tag">☑ ${subs.filter((s, i) => s.done || subDone[i]).length}/${subs.length}</span>`);
  const running = S.date === todayISO() && !done && b.d && nowMin() >= m && nowMin() < m + b.d;
  if (running) tags.unshift(`<span class="tag run" data-act="focus" data-id="${esc(b.id)}">▶ ${T('Focus · باقي {0}', dur(m + b.d - nowMin()))}</span>`);
  const dragId = !b.love && !b.isl && !String(b.id).startsWith('isl-') && rec(b.id) ? b.id : '';
  const future = !done && !running && (S.date > todayISO() || (S.date === todayISO() && m > nowMin()));
  return `<div class="row ${done ? 'done' : ''} ${running ? 'running' : ''} ${future ? 'future' : ''}" style="--cc:${col(b.c)}" data-m="${m}"${dragId ? ` data-drag="${esc(dragId)}"` : ''}>
    <div class="t">${fm(m)}</div>
    <div class="rail"><div class="cap ${done ? 'done' : ''}" style="height:${h}px">${ie(b.e || '✅')}</div></div>
    <button class="body" data-act="open" data-id="${esc(b.id)}"><div class="tm">${fm(m)}${b.d ? ' – ' + fm(m + b.d) + ' (' + dur(b.d) + ')' : ''}</div><div class="ti">${esc(b.ti)}</div><div class="tags">${tags.join('')}</div></button>
    ${b.noTick ? '<span></span>' : `<button class="chk ${done ? 'on' : ''}" data-act="tick" data-id="${esc(b.id)}" aria-label="${T('كمّل')}">${IC.check}</button>`}</div>`;
}
// colour of the time of day on the timeline (night, dawn, morning, noon, afternoon, sunset)
function tcol(m) {
  const pt = prayerTimes(S.date), st = [[0, '#27316A'], [pt.fajr, '#7D6BC4'], [pt.sunrise, '#F29AA0'], [pt.sunrise + 60, '#F6C453'], [pt.dhuhr, '#5BC1E8'], [pt.asr, '#F0AE45'], [pt.maghrib - 30, '#EE6D4F'], [pt.maghrib + 20, '#C2456B'], [pt.isha, '#4A3F86'], [1440, '#27316A']];
  m = clamp(m == null ? 0 : m, 0, 1439); let i = st.findIndex(x => x[0] > m); if (i < 1) i = 1;
  return st[i - 1][1];
}
function viewToday() {
  const { ev, allday, isl } = dayEvents(S.date), isToday = S.date === todayISO(), N = nowMin();
  let out = '', prevEnd = null, nowDone = !isToday;
  const nowRow = `<div class="now" data-m="${N}"><div class="t">${fm(N)}</div><div class="bar"></div></div>`;
  ev.forEach(e => {
    if (!nowDone && e.m > N) { out += nowRow; nowDone = true; }
    if (prevEnd !== null && e.k !== 'minor') {
      const gap = e.m - prevEnd;
      out += `<div class="conn"><div></div><div class="ln" style="--g1:${tcol(prevEnd)};--g2:${tcol(e.m)}"></div><div class="gap">${gap >= 45 ? T('{0} خاوية', dur(gap)) + ` · <button data-act="addat" data-v="${prevEnd}">${T('زيد حاجة')}</button>` : ''}</div></div>`;
    }
    if (e.k === 'gate') {
      const p = e.p, st = prayLog(S.date, p.id), lab = { jamaa: T('فالجماعة ✓'), ontime: T('فالوقت ✓'), late: T('متأخر'), missed: T('فاتتني') }[st];
      const until = e.m - N, jum = p.id === 'dhuhr' && dayOf(S.date).getDay() === 5 && settings().jumua !== false;
      out += `<button class="gate ${jum ? 'g-jumua' : p.g} ${(isToday && e.m > N + 30) || S.date > todayISO() ? 'future' : ''}" data-act="pray" data-id="${p.id}" data-m="${e.m}">
        ${isToday && until > 0 && until <= 180 ? `<span class="soon">${T('بعد {0}', dur(until))}</span>` : ''}
        <div class="orb">${IC[p.ic]}</div><div><div class="nm">${pName(p.id, S.date)}</div><div class="meta">${fm(e.m)}</div></div>
        <span class="st ${st ? '' : 'empty'}">${st ? lab : prayLocked(S.date, p.id) ? '🔒' : T('سجّل')}</span></button>`;
      prevEnd = e.m + 15;
    } else if (e.k === 'minor') {
      out += `<div class="conn"><div></div><div class="ln" style="--g1:${tcol(e.m - 20)};--g2:${tcol(e.m)}"></div><div></div></div><div class="minor" data-m="${e.m}"><div class="t">${fm(e.m)}</div><div class="sun">${ie(e.ic)}</div><div>${esc(e.tx)}</div></div>`;
    } else {
      out += itemRow(e); prevEnd = Math.max(prevEnd || 0, e.m + (e.b.d || 0));
    }
  });
  if (!nowDone) out += nowRow;
  const islC = isl.chips.length ? `<div class="allday">${isl.chips.map(c => `<span class="adchip isl">${ie(c.e)} ${esc(c.ti)}</span>`).join('')}</div>` : '';
  const items = ev.filter(e => e.k === 'item' && !e.b.love), costs = items.map(e => enCost(e.b)), used = costs.filter(c => c > 0).reduce((a, c) => a + c, 0), back = -costs.filter(c => c < 0).reduce((a, c) => a + c, 0);
  const emax = +settings().energyMax || 14, net = used - back, left = emax - net, nowUsed = items.filter(e => e.m <= N || e.done).reduce((a, e) => a + Math.max(0, enCost(e.b)), 0);
  const enC = settings().energy !== false && used ? `<button class="energy ${net > emax ? 'hi' : ''}" data-act="energymax"><span>⚡ ${T('طاقة النهار')}</span><span class="ebar"><i style="width:${Math.min(100, net / emax * 100)}%"></i>${isToday ? `<em style="inset-inline-start:${Math.min(100, nowUsed / emax * 100)}%"></em>` : ''}</span><b>${net}/${emax}</b>
    <small>${net > emax ? T('فايت الحد بـ {0}، زيد شي راحة ولا أجّل شي حاجة', net - emax) : back ? T('{0} كترجعها الراحة · باقي ليك {1}', back, left) : T('باقي ليك {0}', left)}</small></button>` : '';
  const ad = allday.length ? `<div class="allday">${allday.map(b => { const dn = b.love ? false : isDone(b, S.date); return `<button class="adchip ${dn ? 'done' : ''}" style="--cc:${col(b.c)}" data-act="${b._task ? 'tdone' : b.noTick ? 'open' : 'tick'}" data-id="${esc(b.id)}">${ie(b.e)} ${esc(b.ti)}</button>`; }).join('')}</div>` : '';
  const empty = !recs('block').length ? `<div class="empty-day">${T('النهار خاوي. ضغط على + و زيد أول حاجة، مثلا «أذكار الصباح» 10 دقايق بعد الفجر.')}</div>` : '';
  const pn = planItems(S.date).length, planB = S.date >= todayISO() ? `<button class="planbtn" data-act="tab" data-v="plan"><span style="font-size:20px">☀️</span><span style="flex:1"><b>${T('خطط نهارك')}</b><small>${pn ? T('{0} حوايج كتسناك تختار', pn) : T('كلشي مخطط ✓')}</small></span>${pn ? `<span class="pcount">${pn}</span>` : ''}<span class="sch">‹</span></button>` : '';
  const arrHint = S.arrange ? `<div class="arrbar on"><span>↕ ${T('سحب أي حاجة لوقت جديد')}</span><button class="chip on" data-act="arrange">${T('ساليت')}</button></div>` : '';
  return header() + prayerBar() + nudgeCard() + debtsCard() + petCard() + islC + ad + enC + arrHint + `<div class="tl ${S.arrange ? 'arr' : ''}">${out}</div>` + empty + motivCard('day');
}

function overdueCard() {
  if (S.date !== todayISO()) return '';
  const t = todayISO(), from = addDays(t, -14);
  const od = recs('block').filter(b => b.mode !== 'inbox' && (b.rep || 'once') === 'once' && b.date < t && b.date >= from && !isDone(b, b.date) && !b.habit);
  if (!od.length) return '';
  return `<div class="card overdue"><b>${T('{0} حوايج ما تكملوش', od.length)}</b><div class="muted" style="font-size:12px">${T('رجعهم لليوم، ولا كمّلهم، ولا حيدهم')}</div>
    ${od.slice(0, 6).map(b => `<div class="odrow" style="--cc:${col(b.c)}"><span class="odic">${ie(b.e)}</span><span class="odti">${esc(b.ti)}<small>${esc(dayOf(b.date).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' }))}</small></span>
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
    <div class="ic">${ie(b.e)}</div><div style="min-width:0"><div class="nm">${esc(b.ti)}</div><div class="an">${esc(relText(b, t))}${b.rep !== 'day' ? ' · ' + esc(repText(b)) : ''}</div><div class="streak">🔥 ${T('{0} مرة متتابعة', s.streak)}</div></div>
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
    <button class="ti" data-act="edit" data-id="${x.id}" style="min-width:0">${ie(x.e)} ${esc(x.ti)}<div class="sm">${esc(T(x.list || ''))}${(x.subs || []).length ? ' · ☑ ' + x.subs.filter(s => s.done).length + '/' + x.subs.length : ''}${x.notes ? ' · 📝' : ''}</div></button>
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
    <div class="card" style="margin-top:10px;padding-block:2px">${lrow('tasks', T('الطلبات و المهام المقبولة'), T('فالساعة اللي محددة فـ Your Love'))}${lrow('pets', T('اعتناء القطط'), T('الماكلة، الما، الليتيير'))}<button class="setrow" data-act="petcarer" style="width:100%;text-align:start"><div class="tx"><b>${T('شكون كيتكلف بالقطط؟')}</b><small>${T('اللي ماشي ليك كيبان فكارطة، وتقدر تديرها نتا إلا بغيتي')}</small></div><span class="val">${{ partner: esc((partner() || {}).name || T('الشريك')), me: T('أنا'), both: T('بجوج') }[st.petCarer || 'partner']}</span></button>${lrow('out', T('نهار الخرجة'), T('بعد العشاء'))}${lrow('sess', T('الجلسة الأسبوعية'), T('بعد المغرب'))}${lrow('occ', T('المناسبات'), T('طول النهار'))}</div>`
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
    <div class="setrow"><div class="tx"><b>${T('ديون قريبة من دين')}</b><small>${T('كارطة فالنهار: اللي خاصك تخلص ولا تقبض')}</small></div>${tg('debts', st.debts !== false)}</div>
    <div class="setrow"><div class="tx"><b>${T('برنامج نهار الجمعة')}</b><small>${T('راحة، غسل، خروج بكري، غدا العائلة، وقت حر')}</small></div>${tg('jumuaplan', st.jumuaPlan !== false)}</div>
    ${row('jumualeave', T('شحال قبل الجمعة تخرج؟'), '', `<span class="val">${dur(+st.jumuaLeave || 30)}</span>`)}
    <div class="setrow"><div class="tx"><b>${T('صلاة الجمعة')}</b><small>${T('نهار الجمعة الظهر كيولي «الجمعة»')}</small></div>${tg('jumua', st.jumua !== false)}</div>
  </div>
  <h4>${T('التنبيهات')}</h4>
  <div class="card" style="padding-block:2px">
    <div class="setrow"><div class="tx"><b>${T('التنبيهات')}</b><small>${T('قبل المهام و الصلوات')}</small></div>${tg('notify', st.notify)}</div>
    ${row('prayalert', T('تنبيه الصلاة'), '', `<span class="val">${st.prayAlert === -1 ? T('بلا') : st.prayAlert ? T('{0} قبل', dur(st.prayAlert)) : T('فالوقت')}</span>`)}
  </div>
  <h4>${T('التطبيق')}</h4>
  <div class="card" style="padding-block:2px">
    ${row('lang', T('اللغة'), '', `<span class="val">${Object.fromEntries(LANG_LIST)[LANG]}</span>`)}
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
  $('nav').hidden = false; $('fab').hidden = ['more', 'msettings', 'plan', 'ideas'].includes(S.tab);
  const V = { today: viewToday, habits: viewHabits2, habit: viewHabit, ideas: viewIdeas, tasks: viewTasks2, plan: viewPlan, cal: viewCal, more: viewSettings, msettings: viewMiqatSettings };
  app.innerHTML = (V[S.tab] || viewToday)();
  const tabs = [['today', 'اليوم', 'today'], ['habits', 'العادات', 'habits'], ['tasks', 'المهام', 'list'], ['cal', 'التقويم', 'cal'], ['more', 'الإعدادات', 'more']];
  const navOn = k => S.tab === k || (k === 'habits' && ['habit', 'ideas'].includes(S.tab)) || (k === 'today' && S.tab === 'plan') || (k === 'more' && S.tab === 'msettings');
  $('nav').innerHTML = `<div class="nav-in">${tabs.map(([k, l, i]) => `<button class="${navOn(k) ? 'on' : ''}" data-act="tab" data-v="${k}">${IC[i]}<span>${T(l)}</span></button>`).join('')}</div>`;
  $('fab').innerHTML = IC.plus; $('fab').setAttribute('aria-label', T('زيد حاجة'));
}

// ---------- onboarding ----------
const STARTERS = [
  { ti: 'أذكار الصباح', e: '📿', c: 'mint', a: 'fajr', side: 'after', o: 5, d: 1 },
  { ti: 'ورد القرآن', e: '📖', c: 'sky', a: 'fajr', side: 'after', o: 20, d: 20 },
  { ti: 'أذكار المساء', e: '🌇', c: 'mint', a: 'asr', side: 'after', o: 15, d: 1 },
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
    <div class="seg">${LANG_LIST.map(([k, l]) => `<button class="${LANG === k ? 'on' : ''}" data-act="setlang" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="flabel">${T('فين ساكن؟')}</div>
    <button class="ghost" data-act="geo" style="margin-top:0">📍 ${T('استعمل البلاصة ديالي')}</button>
    <div class="city">${CITIES.map(c => `<button class="chip ${st.city === c[0] ? 'on' : ''}" data-act="setcity" data-v="${c[0]}">${isEN() ? c[1] : c[0]}</button>`).join('')}</div>
    <button class="primary" data-act="onb1">${T('التالي')}</button></div>`;
  return `<div class="onb"><h1>${T('نبداو بشي عادات؟')}</h1><div class="muted">${T('ختار اللي بغيتي، و تقدر تبدل الوقت و المدة ديالهم من بعد.')}</div>
    <div class="stack">${STARTERS.map((s, i) => `<button class="opt ${ONB.pick.has(i) ? 'on' : ''}" data-act="onbpick" data-v="${i}" style="--k:${col(s.c)}"><span style="font-size:22px">${ie(s.e)}</span><span><b>${T(s.ti)}</b><small>${T(s.side === 'before' ? '{0} قبل {1}' : '{0} بعد {1}', dur(s.o), pName(s.a))} · ${dur(s.d)}${s.fri ? ' · ' + T('الجمعة') : ''}</small></span></button>`).join('')}</div>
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
  if (prayLocked(S.date, id)) { toast(T('{0} مازال ما دخلش وقتها · كتدخل {1}', pName(id, S.date), fm(prayerTimes(S.date)[id]))); return; }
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
  const energyF = `<div class="field"><div class="flabel">${T('الطاقة اللي كتاخد')}</div><div class="chips">${ENERGY.map((x, i) => `<button type="button" class="chip ${(+D.en || 0) === i ? 'on' : ''}" data-ed="en" data-v="${i}">${x[0]} ${T(x[1])}</button>`).join('')}</div><div class="muted" style="font-size:12px;margin-top:6px">${T('تلقائي = على حساب المدة ({0})', enCost(D) < 0 ? '+' + (-enCost(D)) : enCost(D))}</div></div>`;
  const edHTML = `
    <div class="ed-top"><div class="grab" style="margin-top:10px"></div><div class="ed-head"><button type="button" class="ed-icon" data-act="icons" aria-label="${T('الأيقونة')}">${ie(icon)}<span class="ed-pen">✎</span></button>
      <div class="ed-texts"><input class="ed-title inp" id="ed-ti" value="${esc(D.ti)}" placeholder="${T('شنو غادي دير؟')}" autocomplete="off">
      <textarea class="ed-desc" id="ed-notes" rows="1" placeholder="${T('زيد وصف، رابط، دعاء...')}">${esc(D.notes)}</textarea></div></div>
      <div class="colors ed-colors">${COLORS.map(c => `<button type="button" class="${D.c === c ? 'on' : ''}" style="--cc:${col(c)}" data-ed="c" data-v="${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="ed-sum" id="ed-sum">${edSummary()}</div>
      ${D.phone || D.link || D.loc ? `<div class="ed-links">${D.phone ? `<a href="tel:${esc(D.phone)}">📞 ${esc(D.phone)}</a>` : ''}${D.link ? `<a href="${esc(/^https?:/.test(D.link) ? D.link : 'https://' + D.link)}" target="_blank" rel="noopener">🔗 ${T('حل الرابط')}</a>` : ''}${D.loc ? `<a href="https://maps.google.com/?q=${encodeURIComponent(D.loc)}" target="_blank" rel="noopener">📍 ${esc(D.loc)}</a>` : ''}</div>` : ''}
      <div class="muted ed-hint">${T('✨ تقدر تكتب: «قرآن 20د بعد الفجر لمدة 15د غدا»')}</div></div>
    <div class="ed-body">
      <div class="field"><div class="flabel">${T('الوقت')}</div>${seg('mode', [['prayer', 'مع صلاة'], ['time', 'ساعة'], ['allday', 'طول النهار'], ['inbox', 'بلا وقت']])}</div>
      ${when}${durF}${dateF}
      ${energyF}${alertsF}
      <div class="field"><div class="flabel">${T('مهام صغار')}</div><div class="subs">${D.subs.map((s, i) => `<div class="subt" style="--cc:${col(D.c)}"><button type="button" class="chk ${s.done ? 'on' : ''}" data-edsub="${i}">${IC.check}</button><input value="${esc(s.t)}" data-subin="${i}" aria-label="${T('مهمة صغيرة')}"><button type="button" class="x" data-edsubdel="${i}" aria-label="${T('حيد')}">×</button></div>`).join('')}
        <button type="button" class="chip" data-act="addsub" style="align-self:flex-start">+ ${T('زيد مهمة صغيرة')}</button></div></div>
      ${D.mode !== 'inbox' ? `<div class="setrow" style="border:0"><div class="tx"><b>${T('عادة')}</b><small>${T('تبان فصفحة العادات مع الـ streak')}</small></div><button type="button" class="toggle ${D.habit ? 'on' : ''}" data-act="edhabit" aria-pressed="${D.habit}"></button></div>` : ''}
      ${D.habit ? `<div class="field"><div class="flabel">${T('نوع العادة')}</div>${seg('htype', [['build', 'نبني عادة'], ['quit', 'نتخلى عليها'], ['plain', 'عادية']])}<div class="flabel" style="margin-top:10px">${T('الهدف ديال كل مرة')}</div><div class="chips">${[1, 2, 3, 5, 8, 10, 12, 33, 100].map(n => `<button type="button" class="chip ${(+D.goal || 1) === n ? 'on' : ''}" data-ed="goal" data-v="${n}">${n}</button>`).join('')}</div><div class="chips" style="margin-top:6px">${['مرة', 'صفحات', 'دقايق', 'كيسان', 'خطوات', 'ركعات'].map(u => `<button type="button" class="chip ${(D.unit || 'مرة') === u ? 'on' : ''}" data-ed="unit" data-v="${u}">${T(u)}</button>`).join('')}</div></div>` : ''}
      <button class="primary" data-act="edsave" style="margin-top:8px">${D.id ? T('حفظ') : T('زيد')}</button>
      ${D.id && D.mode !== 'inbox' && D.mode !== 'allday' ? `<button class="ghost" data-act="focus" data-id="${D.id}">▶ ${T('ابدا Focus')}</button>` : ''}
      ${D.id ? `<button class="ghost" data-act="eddup">${T('نسخ')}</button><button class="ghost danger" data-act="eddel">${T('حذف')}</button>` : `<button class="ghost" data-act="close">${T('إلغاء')}</button>`}
    </div>`;
  const cur = layer().querySelector('.sheet.full');
  if (cur && !$('icscrim')) { const y = cur.scrollTop, fy = cur.querySelector('.ed-body') ? cur.querySelector('.ed-body').scrollTop : 0; cur.style.setProperty('--cc', col(D.c)); cur.innerHTML = edHTML; cur.scrollTop = y; const eb = cur.querySelector('.ed-body'); if (eb) eb.scrollTop = fy; return; }
  layer().innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet full" role="dialog" aria-modal="true" style="--cc:${col(D.c)}">${edHTML}</div></div>`;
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
    date: D.date, rep: D.mode === 'inbox' ? 'once' : D.rep, days: D.days, until: D.until, alerts: D.alerts, notes: D.notes, subs: D.subs, habit: D.mode !== 'inbox' && D.habit, list: D.list, en: +D.en || 0, phone: D.phone || '', link: D.link || '', loc: D.loc || '' };
  if (data.habit) Object.assign(data, { kind: 'habit', htype: D.htype || 'build', goal: +D.goal || 1, unit: D.unit || 'مرة' });
  if (D.fromTodo) { const t = rec(D.fromTodo); if (t) { put('block', Object.assign({}, t, data), t.id); } }
  else put('block', data, D.id || undefined);
  const wasNew = !D.id; closeSheet();
  if (data.mode !== 'inbox') { S.date = data.date; if (S.tab === 'tasks' && D.fromTodo) S.tab = 'today'; }
  render(); scheduleAlerts(); toast(wasNew ? T('تزادت ✓') : T('تحفظات ✓'));
  const sv = D.fromTodo || D.id || Object.values(DB.recs).filter(r => r.type === 'block').sort((x, y) => y.created_at - x.created_at)[0]?.id; if (sv && (data.mode === 'prayer' || data.mode === 'time')) checkConflict(sv);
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
  return (sug && !S.icq ? `<div class="iccat">${T('مقترحة')}</div><div class="icgrid"><button data-icon="${sug}">${ie(sug)}</button></div>` : '') +
    cats.map(x => `<div class="iccat">${isFR() ? ({ Worship: 'Adoration', Health: 'Santé', Work: 'Travail', Learning: 'Apprendre', Home: 'Maison', Family: 'Famille', Money: 'Argent', Other: 'Autre' }[x.c.en] || x.c.en) : isEN() ? x.c.en : T(x.c.ar)}</div><div class="icgrid">${x.items.map(it => `<button class="${S.ed.e === it.e ? 'on' : ''}" data-icon="${it.e}" title="${esc(it.k)}">${ie(it.e)}</button>`).join('')}</div>`).join('') || `<p class="muted">${T('ما لقيت والو')}</p>`;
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
  if (String(id).startsWith('isl-')) { const v = islamicDay(S.date).blocks.find(x => x.id === id); if (v) sheet(`<h3>${ie(v.e)} ${esc(v.ti)}</h3><div class="muted">${esc(relText(v, S.date))}</div><button class="primary" data-act="tick" data-id="${esc(id)}" style="margin-top:14px">${isDone(v, S.date) ? T('رجّعها ما مديراش') : T('كمّلتها ✓')}</button>${v.fri ? `<button class="ghost" data-act="friskip" data-v="${v.fri}">${v.fri === 'lunch' ? T('ماشي هاد السيمانة') : T('ماشي اليوم')}</button>` : ''}`); return; }
  if (String(id).startsWith('love-')) { const v = loveBlocks(S.date).find(x => x.id === id); if (!v) return;
    sheet(`<h3>${ie(v.e)} ${esc(v.ti)}</h3><div class="muted">♥ ${esc(v.tag)}${v.note ? '<br>' + esc(v.note) : ''}</div><p class="muted">${T('هادي جاية من Your Love. بدلها تما.')}</p>${v.noTick ? '' : `<button class="primary" data-act="tick" data-id="${esc(id)}">${v.done ? T('رجّعها ما مديراش') : T('كمّلتها ✓')}</button>`}`); return; }
  const b = rec(id); if (!b) return;
  if (b.rep && b.rep !== 'once' && b.mode !== 'inbox') {
    const sd = rec(doneId(b, S.date)), subDone = (sd && sd.subs) || {};
    sheet(`<h3>${ie(b.e)} ${esc(b.ti)}</h3><div class="muted">${esc(relText(b, S.date))} · ${dur(b.d)} · ↻ ${esc(repText(b))}</div>
      ${b.notes ? `<p style="white-space:pre-wrap">${esc(b.notes)}</p>` : ''}
      ${b.phone || b.link ? `<div class="ed-links">${b.phone ? `<a href="tel:${esc(b.phone)}">📞 ${esc(b.phone)}</a>` : ''}${b.link ? `<a href="${esc(/^https?:/.test(b.link) ? b.link : 'https://' + b.link)}" target="_blank" rel="noopener">🔗 ${T('حل الرابط')}</a>` : ''}</div>` : ''}
      ${(b.subs || []).length ? `<div class="subs" style="margin:12px 0">${b.subs.map((s, i) => `<div class="subt" style="--cc:${col(b.c)}"><button class="chk ${subDone[i] ? 'on' : ''}" data-act="occsub" data-id="${b.id}" data-v="${i}">${IC.check}</button><span>${esc(s.t)}</span><span></span></div>`).join('')}</div>` : ''}
      <button class="primary" data-act="focus" data-id="${b.id}" style="margin-top:12px">▶ ${T('ابدا Focus')}</button>
      <button class="ghost" data-act="edit" data-id="${b.id}">${T('بدّل (كل المرات)')}</button>
      ${isDhikr(b) ? dhikrCard() : ''}
      <button class="ghost" data-act="later" data-id="${b.id}">${T('حطها من بعد (غير اليوم)')}</button>
      <button class="ghost" data-act="skipday" data-id="${b.id}">${b.rep === 'week' ? T('ماشي هاد السيمانة') : T('ماشي اليوم')}</button>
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

// =====================================================================
// v2 redesign: prayer bar, plan-your-day, add chooser + step-by-step creation, conflicts,
// habits overview/detail/ideas, Any.do-style tasks, calendar (week/month), family settings + donate.
// =====================================================================
const PCOL = { fajr: 'linear-gradient(120deg,#33407A,#7D6BC4 55%,#F29AA0)', dhuhr: 'linear-gradient(120deg,#2B8FD9,#5BC1E8 60%,#8FD8CF)', asr: 'linear-gradient(120deg,#D97E25,#F0AE45 60%,#F5CD72)',
  maghrib: 'linear-gradient(120deg,#C2456B,#EE6D4F 55%,#F6A14D)', isha: 'linear-gradient(120deg,#0F1636,#27316A 60%,#4A3F86)', jumua: 'linear-gradient(120deg,#0E7C6B,#22A88E 55%,#7FD6B8)' };
const isFri = date => dayOf(date).getDay() === 5 && settings().jumua !== false;
const iqamaMin = () => +settings().iqama || 15;
const viewOpt = () => Object.assign({ prayers: true, tasks: true, habits: true, love: true }, settings().view || {});

// ---- prayer bar (top): next prayer, countdown when close, iqama timer, tap = all times ----
function prayerBar() {
  if (S.date !== todayISO()) {
    const done = PRAYERS.filter(p => prayLog(S.date, p.id) && prayLog(S.date, p.id) !== 'missed').length;
    return `<button class="pbar" data-act="pball" style="--pg:${PCOL.dhuhr}"><span class="pi">${IC.sun}</span><span class="pt"><b>${T('{0} صلوات', done + '/5')}</b><small>${T('ضغط تشوف أوقات النهار')}</small></span></button>${pallStrip()}`;
  }
  const t = todayISO(), pt = prayerTimes(t), n = nowMin(), q = iqamaMin();
  const cur = [...PRAYERS].reverse().find(p => pt[p.id] <= n && n < pt[p.id] + q);
  let p, title, sub, secs, soon = false;
  if (cur) { p = cur; secs = (pt[p.id] + q - n) * 60 - new Date().getSeconds(); title = T('الإقامة قربات · {0}', pName(p.id, t)); sub = T('سير توضا و صلي'); soon = true; }
  else {
    const np = nextPrayer(); p = np.p; secs = np.m * 60 - new Date().getSeconds();
    const jum = p.id === 'dhuhr' && isFri(t);
    if (np.m <= 30) { title = T('{0} قربات', pName(p.id, t)); sub = jum ? T('خرج للجامع دابا') : T('كتدخل {0}', fm(pt[p.id])); soon = true; }
    else { title = T('{0} من بعد', pName(p.id, t)); sub = jum ? T('خرج للجامع قبل {0}', fm(pt.dhuhr - 30)) : T('كتدخل {0} · ضغط تشوف كل الأوقات', fm(pt[p.id] != null ? pt[p.id] : 0)); }
  }
  const g = p.id === 'dhuhr' && isFri(t) ? PCOL.jumua : PCOL[p.id];
  return `<button class="pbar ${soon ? 'soon' : ''}" data-act="pball" style="--pg:${g}"><span class="pi">${IC[p.ic]}</span><span class="pt"><b>${title}</b><small>${sub}</small></span><span class="pc" id="pbc" data-s="${Math.max(0, secs)}">${clock(Math.max(0, secs))}</span></button>${pallStrip()}`;
}
const clock = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? pad(h) + ':' : '') + pad(m) + ':' + pad(x); };
function pallStrip() {
  const pt = prayerTimes(S.date);
  const items = [['fajr'], ['sunrise'], ['dhuhr'], ['asr'], ['maghrib'], ['isha']];
  return `<div class="pall ${S.pall ? 'open' : ''}" id="pall">${items.map(([k]) => k === 'sunrise' ? `<button disabled>${T('الشروق')}<b>${fm(pt.sunrise)}</b></button>` : `<button class="${prayLog(S.date, k) || ''}" data-act="pray" data-id="${k}">${pName(k, S.date)}<b>${fm(pt[k])}</b></button>`).join('')}</div>`;
}
setInterval(() => { const el = document.getElementById('pbc'); if (!el) return; let s = +el.dataset.s - 1; if (s < 0) { if (!sheetOpen()) render(); return; } el.dataset.s = s; el.textContent = clock(s); }, 1000);
// fard prayers can't be logged before their time
function prayLocked(date, id) { const t = todayISO(); if (date > t) return true; if (date < t) return false; return nowMin() < prayerTimes(t)[id]; }

// ---- "later today" moves + soft reminders for auto items (adhkar, wird) ----
const isSoft = b => b && b.habit && /📿|📖|🤲|🌇|📜|🕌/.test(b.e || '') || /أذكار|ورد|قرآن|الكهف|dhikr|quran/i.test((b && b.ti) || '');
function nudgeCard() {
  if (S.date !== todayISO()) return '';
  const t = todayISO(), sk = recs('block').filter(b => isSoft(b) && (b.skips || []).includes(t));
  if (!sk.length) return '';
  const b = sk[0];
  const q = /📖|📜/.test(b.e || '') || /ورد|قرآن|الكهف|quran|coran/i.test(b.ti || '');
  return `<div class="nudge"><span style="font-size:20px">🤍</span><span style="flex:1">${q ? T('ما تنساش {0} اليوم، ولو صفحة وحدة.', esc(b.ti)) : T('ما تنساش {0} اليوم، ولو دقيقة وحدة.', esc(b.ti))}</span><button class="chip" data-act="later" data-id="${b.id}">${T('من بعد')}</button><button class="chip" data-act="unskip" data-id="${b.id}">${T('رجعها')}</button></div>`;
}
function laterSheet(id) {
  const b = rec(id); if (!b) return;
  const pt = prayerTimes(S.date), n = S.date === todayISO() ? nowMin() : startOf(b, S.date);
  const opts = [[n + 30, T('من بعد 30 د')], [n + 60, T('من بعد ساعة')]];
  PRAYERS.forEach(p => { if (pt[p.id] > n + 10) opts.push([pt[p.id] + 20, T('بعد {0}', pName(p.id, S.date))]); });
  opts.push([21 * 60, '21:00']);
  sheet(`<h3>${T('حطها من بعد')}</h3><div class="muted" style="margin-bottom:10px">${esc(b.ti)} · ${T('غير اليوم')}</div>${opts.filter(o => o[0] < 1440).map(([m, l]) => `<button class="opt" data-act="movemin" data-id="${id}" data-v="${m}"><span><b>${l}</b><small>${fm(m)}</small></span></button>`).join('')}`);
}

// ---- daily dhikr (short, one new each day) + essentials every day ----
const DHIKR = [
  ['أصبحنا وأصبح الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له', 'أذكار الصباح'],
  ['أمسينا وأمسى الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له', 'أذكار المساء'],
  ['اللهم بك أصبحنا، وبك أمسينا، وبك نحيا، وبك نموت، وإليك النشور', ''],
  ['رضيت بالله ربا، وبالإسلام دينا، وبمحمد ﷺ نبيا', '3 مرات'],
  ['بسم الله الذي لا يضر مع اسمه شيء في الأرض ولا في السماء وهو السميع العليم', '3 مرات'],
  ['حسبي الله لا إله إلا هو، عليه توكلت وهو رب العرش العظيم', '7 مرات'],
  ['سبحان الله وبحمده، عدد خلقه، ورضا نفسه، وزنة عرشه، ومداد كلماته', '3 مرات'],
  ['اللهم عافني في بدني، اللهم عافني في سمعي، اللهم عافني في بصري', '3 مرات'],
  ['يا حي يا قيوم برحمتك أستغيث، أصلح لي شأني كله، ولا تكلني إلى نفسي طرفة عين', ''],
  ['لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير', '10 مرات'],
  ['أعوذ بكلمات الله التامات من شر ما خلق', '3 مرات فالمساء'],
  ['اللهم إني أسألك العافية في الدنيا والآخرة', ''],
  ['سبحان الله وبحمده', '100 مرة'],
  ['اللهم صل وسلم على نبينا محمد', '10 مرات']
];
const ESSENTIAL = [
  ['سيد الاستغفار', 'اللهم أنت ربي لا إله إلا أنت، خلقتني وأنا عبدك، وأنا على عهدك ووعدك ما استطعت، أعوذ بك من شر ما صنعت، أبوء لك بنعمتك علي، وأبوء بذنبي فاغفر لي، فإنه لا يغفر الذنوب إلا أنت'],
  ['آية الكرسي', 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَّهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ ۗ مَن ذَا الَّذِي يَشْفَعُ عِندَهُ إِلَّا بِإِذْنِهِ ۚ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ ۖ وَلَا يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلَّا بِمَا شَاءَ ۚ وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ ۖ وَلَا يَئُودُهُ حِفْظُهُمَا ۚ وَهُوَ الْعَلِيُّ الْعَظِيمُ'],
  ['المعوذات', 'قل هو الله أحد، قل أعوذ برب الفلق، قل أعوذ برب الناس · 3 مرات']
];
const isDhikr = b => /أذكار|ذكر|dhikr|adhkar/i.test((b && b.ti) || '') || (b && b.e === '📿');
function dhikrCard() {
  const doy = Math.floor((dayOf(S.date) - new Date(dayOf(S.date).getFullYear(), 0, 0)) / 864e5), d = DHIKR[doy % DHIKR.length];
  return `<div class="dhikr"><small>${T('ذكر اليوم')}${d[1] ? ' · ' + T(d[1]) : ''}</small><p>${d[0]}</p></div>
    <details class="dhikr" style="background:var(--card)"><summary style="cursor:pointer;font-weight:600">${T('الأساسيات ديال كل نهار')}</summary>${ESSENTIAL.map(e => `<small style="display:block;margin-top:10px">${e[0]}</small><p>${e[1]}</p>`).join('')}</details>`;
}

// ---- plan your day (Any.do style, own page) ----
const planRec = date => rec('plan:' + date) || { seen: [] };
function planItems(date) {
  const seen = planRec(date).seen || [], out = [];
  const tasks = recs('block').filter(b => b.mode === 'inbox' && !b.doneAt);
  tasks.filter(b => b.due === date && b.plan !== date).forEach(b => out.push({ g: 'today', b }));
  tasks.filter(b => !b.due && b.plan !== date).forEach(b => out.push({ g: 'nodate', b }));
  tasks.filter(b => b.due && b.due < date && b.plan !== date).forEach(b => out.push({ g: 'late', b }));
  recs('block').filter(b => b.mode !== 'inbox' && (b.rep || 'once') === 'once' && b.date < date && b.date >= addDays(date, -7) && !isDone(b, b.date) && !b.habit).forEach(b => out.push({ g: 'late', b, old: true }));
  recs('block').filter(b => b.habit && occurs(b, date) && !isDone(b, date) && !seen.includes(b.id)).forEach(b => out.push({ g: 'habit', b }));
  recs('block').filter(b => b.kind === 'event' && occurs(b, date) && !seen.includes(b.id)).forEach(b => out.push({ g: 'event', b }));
  return out;
}
function viewPlan() {
  const date = S.date, it = planItems(date), added = recs('block').filter(b => b.plan === date).length;
  const grp = (g, nm) => { const L = it.filter(x => x.g === g); return L.length ? `<div class="grp-h"><span>${nm}</span><span>${L.length}</span></div><div class="card" style="padding-block:2px">${L.map(x => { const b = x.b;
    const no = g === 'event' ? T('ماغاديش') : g === 'habit' ? T('نأجلها') : T('ماشي اليوم');
    return `<div class="tk"><span class="hli" style="--cc:${col(b.c)}">${ie(b.e || '✅')}</span><div class="tx"><b>${esc(b.ti)}</b><small>${g === 'habit' || g === 'event' ? esc(startOf(b, date) != null ? fm(startOf(b, date)) : T('طول النهار')) : b.list ? esc(T(b.list)) : ''}${b.pri ? ' · 🚩' : ''}</small></div>
      <button class="stb" data-act="plno" data-id="${b.id}" data-v="${g}">${no}</button><button class="stb" style="background:var(--accent-d);color:#fff" data-act="pladd" data-id="${b.id}" data-v="${g}">＋</button></div>`; }).join('')}</div>` : ''; };
  const body = grp('today', T('مهام ديال اليوم')) + grp('nodate', T('مهام بلا تاريخ')) + grp('late', T('فاتوك')) + grp('habit', T('عادات ديال اليوم')) + grp('event', T('أحداث'));
  return `<div class="hd2"><div class="back"><button class="ib" data-act="tab" data-v="today">${isEN() ? '←' : '→'}</button><div><h2 style="margin:0">${T('خطط نهارك')} ☀️</h2><div class="muted">${added ? T('{0} تزادو لنهارك', added) : T('ختار شنو غادي دير اليوم')}</div></div></div></div>${motivCard('plan')}
    ${body || `<div class="card muted" style="margin-top:14px;text-align:center">${T('كلشي مخطط ✓ نهار مبروك')}</div>`}
    <button class="primary" data-act="tab" data-v="today" style="margin-top:16px">${T('يلاه نشوفو النهار')}</button>`;
}

// ---- add chooser + step-by-step creation (renders only the step, no reload of the window) ----
function addChooser() {
  sheet(`<h3>${T('شنو بغيتي تزيد؟')}</h3>
    <button class="opt" data-act="newk" data-v="task"><span class="hli" style="--cc:var(--c-sky);width:44px;height:44px">✓</span><span><b>${T('مهمة جديدة')}</b><small>${T('كتبها بسرعة: وقت اختياري، أهمية، لائحة')}</small></span></button>
    <button class="opt" data-act="newk" data-v="habit"><span class="hli" style="--cc:var(--c-mint);width:44px;height:44px">🔁</span><span><b>${T('عادة جديدة')}</b><small>${T('النوع، الهدف، شحال من مرة، ومراحل')}</small></span></button>
    <button class="opt" data-act="newk" data-v="event"><span class="hli" style="--cc:var(--c-sun);width:44px;height:44px">📅</span><span><b>${T('حدث جديد')}</b><small>${T('تاريخ وساعة، مكان، ناس')}</small></span></button>`);
}
const SUGS = {
  task: [['📞', 'تصل بشي واحد', 'sky'], ['🧾', 'خلص فاتورة', 'red'], ['🛒', 'التقدية', 'sun'], ['📧', 'جاوب على الإيميل', 'violet'], ['🧹', 'تنقية الدار', 'teal']],
  event: [['🎉', 'عرس', 'rose', 1200, 210], ['🩺', 'موعد الطبيب', 'sky', 600, 60], ['👥', 'اجتماع', 'violet', 600, 60], ['✈️', 'سفر', 'sun', 480, 240], ['🎂', 'عيد ميلاد', 'coral', 1140, 120]]
};
const WZ = { k: null, step: 0, D: null };
function startWizard(k, pre = {}) {
  WZ.k = k; WZ.step = 0;
  const base = { ti: '', e: '', c: k === 'habit' ? 'mint' : k === 'event' ? 'sun' : 'sky', notes: '', subs: [], alerts: [0], date: S.date, rep: 'once', days: [], until: '' };
  if (k === 'habit') Object.assign(base, { kind: 'habit', habit: true, htype: 'build', goal: 1, unit: 'مرة', rep: 'day', mode: 'prayer', a: 'fajr', side: 'after', o: 10, d: 10, show: true, alerts: [0], gentle: true });
  if (k === 'event') Object.assign(base, { kind: 'event', mode: 'time', at: 18 * 60, d: 60, loc: '', people: '', link: '', alerts: [60] });
  WZ.D = Object.assign(base, pre);
  if (k === 'task') { taskSheet(); return; }
  layer().innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div><div id="wz"></div></div></div>`;
  drawWz(1);
}
function wzSteps() { return WZ.k === 'habit' ? 5 : 4; }
function drawWz(dir) {
  const D = WZ.D, k = WZ.k, n = wzSteps(), s = WZ.step, box = $('wz'); if (!box) return;
  const nm = k === 'habit' ? T('عادة جديدة') : T('حدث جديد');
  let h = '';
  if (s === 0) {
    const sug = k === 'habit' ? IDEAS.flatMap(c => c.items.slice(0, 2).map(x => [x[0], x[1], 'mint', x[2]])).slice(0, 7) : SUGS.event;
    h = `<div class="bigname"><button class="ed-icon" style="--cc:${col(D.c)}" data-act="wzicon">${ie(D.e || guessIcon(D.ti) || (k === 'habit' ? '🔁' : '📅'))}</button><input id="wz-ti" value="${esc(D.ti)}" placeholder="${k === 'habit' ? T('سمية العادة') : T('سمية الحدث')}" autocomplete="off"></div>
      <div class="colors ed-colors" id="wzcol">${COLORS.map(c => `<button type="button" class="${D.c === c ? 'on' : ''}" style="--cc:${col(c)}" data-act="wzc" data-v="${c}"></button>`).join('')}</div>
      <div class="flabel" style="margin-top:14px">${T('اقتراحات جاهزين')}</div>${sug.map((x, i) => `<button class="sug" data-act="wzsug" data-v="${i}"><span class="si" style="background:${col(x[2])}">${x[0]}</span><span><b>${esc(T(x[1]))}</b><small>${esc(T(x[3] && typeof x[3] === 'string' ? x[3] : (x[3] != null ? fm(x[3]) : '')))}</small></span></button>`).join('')}`;
  } else if (k === 'habit') {
    if (s === 1) h = `<h3>${T('نوع العادة')}</h3>${[['build', '🌱', 'نبني عادة', 'المراحل: 7، 21، 40، 100 نهار'], ['quit', '🚫', 'نتخلى على عادة', 'عداد "أيام بلا": 1، 7، 30، 90'], ['plain', '🔁', 'حاجة كنديرها وصافي', 'المراحل: 10، 50، 100 مرة']].map(([v, e, l, sm]) => `<button class="opt ${D.htype === v ? 'sel' : ''}" data-act="wzset" data-k="htype" data-v="${v}"><span style="font-size:24px">${e}</span><span><b>${T(l)}</b><small>${T(sm)}</small></span></button>`).join('')}`;
    if (s === 2) h = `<h3>${T('الهدف ديال كل مرة')}</h3>
      <div class="stepper"><button type="button" class="st" data-act="wzgoal" data-v="-1">−</button><div class="sv"><input id="wz-goal" inputmode="numeric" value="${D.goal}"><small>${esc(T(D.unit))}</small></div><button type="button" class="st" data-act="wzgoal" data-v="1">+</button></div>
      <div class="chips" style="margin-top:8px">${['مرة', 'صفحات', 'دقايق', 'كيسان', 'خطوات', 'ركعات'].map(u => `<button class="chip ${D.unit === u ? 'on' : ''}" data-act="wzset" data-k="unit" data-v="${u}">${T(u)}</button>`).join('')}</div>
      <div class="flabel" style="margin-top:16px">${T('شحال من مرة؟')}</div><div class="chips">${[['day', 'كل نهار'], ['days', 'أيام محددة'], ['week', 'كل سيمانة']].map(([v, l]) => `<button class="chip ${D.rep === v ? 'on' : ''}" data-act="wzset" data-k="rep" data-v="${v}">${T(l)}</button>`).join('')}</div>
      ${D.rep === 'days' ? `<div class="days7">${[6, 0, 1, 2, 3, 4, 5].map(i => `<button type="button" class="${D.days.includes(i) ? 'on' : ''}" data-act="wzday" data-v="${i}">${(isEN() ? WD1EN : WD1)[i]}</button>`).join('')}</div>` : ''}`;
    if (s === 3) h = `<h3>${T('إمتى فالنهار؟')}</h3><div class="chips">${PRAYERS.map(p => `<button class="chip ${D.mode === 'prayer' && D.a === p.id ? 'on' : ''}" data-act="wzwhen" data-v="${p.id}">${T('بعد {0}', pName(p.id, D.date))}</button>`).join('')}<button class="chip ${D.mode === 'time' ? 'on' : ''}" data-act="wzwhen" data-v="time">🕐 ${T('ساعة محددة')}</button><button class="chip ${D.mode === 'allday' ? 'on' : ''}" data-act="wzwhen" data-v="any">${T('أي وقت')}</button></div>
      ${D.mode === 'time' ? `<div style="display:flex;gap:8px;margin-top:12px"><div class="field" style="flex:1"><div class="flabel">${T('كيبدا')}</div><input type="time" class="inp" id="wz-at" value="${fm(D.at != null ? D.at : 480)}"></div><div class="field" style="flex:1"><div class="flabel">${T('كيسالي')}</div><input type="time" class="inp" id="wz-end" value="${fm((D.at != null ? D.at : 480) + (+D.d || 10))}"></div></div>` : ''}
      ${D.mode === 'prayer' ? `<div class="flabel" style="margin-top:14px">${T('بشحال من دقيقة بعد الصلاة')}</div><div class="quick">${[0, 5, 10, 15, 20, 30, 45, 60].map(v => `<button class="${D.o === v ? 'sel' : ''}" data-act="wzset" data-k="o" data-v="${v}" data-n="1">${v ? dur(v) : T('مباشرة')}</button>`).join('')}</div>
      <div class="flabel" style="margin-top:12px">${T('شحال كتاخد')}</div><div class="quick">${[1, 5, 10, 15, 20, 30, 45, 60].map(v => `<button class="${D.d === v ? 'sel' : ''}" data-act="wzset" data-k="d" data-v="${v}" data-n="1">${dur(v)}</button>`).join('')}</div>` : ''}
      <div class="flabel" style="margin-top:14px">${T('التذكير')}</div>${wzAlerts(D)}<div class="chips" style="margin-top:6px"><button class="chip ${D.gentle ? 'on' : ''}" data-act="wzset" data-k="gentle" data-v="${D.gentle ? '' : '1'}">🤍 ${T('تذكير لطيف إلا فاتتني')}</button></div>`;
    if (s === 4) h = `<h3>${T('إعدادات متقدمة (اختياري)')}</h3>
      <div class="setrow"><div class="tx"><b>${T('تبان فالجدول')}</b><small>${T('كتاخد بلاصتها فالنهار')}</small></div><button class="toggle ${D.mode !== 'allday' ? 'on' : ''}" data-act="wzwhen" data-v="${D.mode !== 'allday' ? 'any' : 'fajr'}"></button></div>
      <div class="field" style="margin-top:10px"><div class="flabel">${T('كتبدا من')}</div><input type="date" class="inp" id="wz-date" value="${D.date}"></div>
      <div class="field"><div class="flabel">${T('علاش بغيت هاد العادة؟')}</div><textarea class="inp" id="wz-notes" rows="2">${esc(D.notes)}</textarea></div>${wzDetails(D, false)}
      <div class="setrow"><div class="tx"><b>Health Connect</b><small>${T('قريبا فالتطبيق ديال الأندرويد')}</small></div><span class="sval">${T('قريبا')}</span></div>
      <div class="setrow"><div class="tx"><b>Google Calendar</b><small>${T('قريبا')}</small></div><span class="sval">${T('قريبا')}</span></div>`;
  } else {
    if (s === 1) h = `<h3>${T('التاريخ والوقت')}</h3><div class="field"><div class="flabel">${T('النهار')}</div><input type="date" class="inp" id="wz-date" value="${D.date}"></div>
      <div class="setrow"><div class="tx"><b>${T('النهار كامل')}</b></div><button class="toggle ${D.mode === 'allday' ? 'on' : ''}" data-act="wzset" data-k="mode" data-v="${D.mode === 'allday' ? 'time' : 'allday'}"></button></div>
      ${D.mode === 'time' ? `<div style="display:flex;gap:8px;margin-top:10px"><div class="field" style="flex:1"><div class="flabel">${T('كيبدا')}</div><input type="time" class="inp" id="wz-at" value="${fm(D.at)}"></div><div class="field" style="flex:1"><div class="flabel">${T('كيسالي')}</div><input type="time" class="inp" id="wz-end" value="${fm(D.at + D.d)}"></div></div>` : ''}`;
    if (s === 2) h = `<h3>${T('فين و مع من؟')}</h3><div class="field"><div class="flabel">📍 ${T('المكان')}</div><input class="inp" id="wz-loc" value="${esc(D.loc)}"></div>
      <div class="field"><div class="flabel">👤 ${T('الناس')}</div><input class="inp" id="wz-people" value="${esc(D.people)}"></div>
      ${wzDetails(D, true)}`;
    if (s === 3) h = `<h3>${T('التكرار و التنبيه')}</h3><div class="chips">${[['once', 'مرة وحدة'], ['week', 'كل سيمانة'], ['month', 'كل شهر'], ['year', 'كل عام']].map(([v, l]) => `<button class="chip ${D.rep === v ? 'on' : ''}" data-act="wzset" data-k="rep" data-v="${v}">${T(l)}</button>`).join('')}</div>
      <div class="flabel" style="margin-top:14px">${T('التنبيهات')}</div>${wzAlerts(D)}
      <div class="field" style="margin-top:12px"><div class="flabel">📝 ${T('ملاحظة')}</div><textarea class="inp" id="wz-notes" rows="2">${esc(D.notes)}</textarea></div>`;
  }
  const last = s === n - 1;
  box.innerHTML = `<div class="wz-head"><b>${nm}</b><small>${s + 1} / ${n}</small></div><div class="steps">${Array.from({ length: n }, (_, i) => `<i class="${i <= s ? 'on' : ''}"></i>`).join('')}</div>
    <div class="wz-body" style="--dir:${dir || 1}">${h}</div>
    <div class="wz-nav">${s ? `<button class="ghost" data-act="wzback">${T('رجع')}</button>` : `<button class="ghost" data-act="close">${T('إلغاء')}</button>`}<button class="primary" data-act="wznext">${last ? (k === 'habit' ? T('زيد العادة ✓') : T('زيد الحدث ✓')) : T('التالي')}</button></div>`;
  if (s === 0) setTimeout(() => { const i = $('wz-ti'); if (i && !D.ti) i.focus(); }, 60);
}
function wzRead() {
  const D = WZ.D, v = id => { const el = $(id); return el ? el.value : null; };
  if (v('wz-ti') != null) D.ti = v('wz-ti').trim();
  if (v('wz-goal') != null) D.goal = clamp(parseInt(v('wz-goal'), 10) || 1, 1, 9999);
  if (v('wz-date')) D.date = v('wz-date');
  if (v('wz-notes') != null) D.notes = v('wz-notes');
  ['loc', 'people', 'link', 'phone'].forEach(k => { if (v('wz-' + k) != null) D[k] = v('wz-' + k).trim(); });
  document.querySelectorAll('[data-wzsub]').forEach(el => { const s = D.subs[+el.dataset.wzsub]; if (s) s.t = el.value; });
  if (v('wz-at')) { const [h, m] = v('wz-at').split(':').map(Number); D.at = h * 60 + m; }
  if (v('wz-end')) { const [h, m] = v('wz-end').split(':').map(Number); let e = h * 60 + m; if (e <= D.at) e += 1440; D.d = clamp(e - D.at, 5, 1440); }
}
function wzSave() {
  const D = WZ.D; if (!D.ti) { WZ.step = 0; drawWz(-1); toast(T('كتب السمية')); return; }
  if (!D.e) D.e = guessIcon(D.ti) || (WZ.k === 'habit' ? '🔁' : '📅');
  if (D.rep === 'days' && !D.days.length) D.days = [dayOf(D.date).getDay()];
  if (D.rep === 'year') { D.rep = 'once'; D.yearly = true; }
  D.subs = (D.subs || []).filter(x => x.t.trim());
  const r = put('block', D); closeSheet(); S.date = D.date; if (WZ.k === 'event') S.tab = 'today';
  render(); scheduleAlerts(); toast(WZ.k === 'habit' ? T('العادة تزادت ✓') : T('الحدث تزاد ✓'));
  checkConflict(r.id);
}

// Any.do-style quick task: type it, then small icons for date / time / list / priority / note
function taskSheet() {
  const D = WZ.D; D.due = D.due === undefined ? (S.tab === 'tasks' && S.smart === 'nodate' ? '' : S.date) : D.due; D.pri = D.pri || 0; D.list = D.list || (S.listTab && S.listTab !== 'all' ? S.listTab : (settings().lists || [''])[0]);
  layer().innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
    <input class="qt-in" id="qt-ti" placeholder="${T('شنو غادي دير؟')}" autocomplete="off" value="${esc(D.ti)}">
    <div class="qt-bar" id="qtbar"></div><div id="qtpane"></div>
    <button class="primary" data-act="qtsave" style="margin-top:12px">${T('زيد')}</button></div></div>`;
  drawQtBar(); setTimeout(() => { const i = $('qt-ti'); if (i) i.focus(); }, 60);
}
function drawQtBar() {
  const D = WZ.D, dl = !D.due ? T('بلا تاريخ') : D.due === todayISO() ? T('اليوم') : D.due === addDays(todayISO(), 1) ? T('غدا') : dayOf(D.due).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  const tl = D.mode === 'prayer' ? relText(D, D.due || todayISO()) : D.mode === 'time' ? fm(D.at) : T('بلا وقت');
  $('qtbar').innerHTML = [['date', '📅', dl], ['time', '⏰', tl], ['list', '🏷️', T(D.list || 'لائحة')], ['pri', '🚩', ['بلا', 'عادية', 'مهمة', 'مستعجلة'][D.pri]], ['note', '📝', D.notes ? '✓' : '']]
    .map(([k, e, l]) => `<button class="${S.qtp === k ? 'on' : ''}" data-act="qtp" data-v="${k}">${e} ${esc(T(l))}</button>`).join('');
  const p = S.qtp; let h = '';
  if (p === 'date') h = `<div class="chips">${[[todayISO(), 'اليوم'], [addDays(todayISO(), 1), 'غدا'], [addDays(todayISO(), 7), 'السيمانة الجاية'], ['', 'بلا تاريخ']].map(([v, l]) => `<button class="chip ${D.due === v ? 'on' : ''}" data-act="qtset" data-k="due" data-v="${v}">${T(l)}</button>`).join('')}<input type="date" class="inp" id="qt-date" value="${D.due || ''}" style="width:auto;padding:7px 10px"></div>`;
  if (p === 'time') h = `<div class="chips"><button class="chip ${!D.mode || D.mode === 'inbox' ? 'on' : ''}" data-act="qtset" data-k="mode" data-v="inbox">${T('بلا وقت')}</button>${PRAYERS.map(x => `<button class="chip ${D.mode === 'prayer' && D.a === x.id ? 'on' : ''}" data-act="qtpray" data-v="${x.id}">${T('بعد {0}', pName(x.id))}</button>`).join('')}<input type="time" class="inp" id="qt-time" value="${D.mode === 'time' ? fm(D.at) : ''}" style="width:auto;padding:7px 10px"></div>`;
  if (p === 'list') h = `<div class="chips">${(settings().lists || []).map(l => `<button class="chip ${D.list === l ? 'on' : ''}" data-act="qtset" data-k="list" data-v="${esc(l)}">${esc(T(l))}</button>`).join('')}</div>`;
  if (p === 'pri') h = `<div class="chips">${[[3, '🔴 مستعجلة'], [2, '🟠 مهمة'], [1, '🔵 عادية'], [0, '⚪ بلا']].map(([v, l]) => `<button class="chip ${D.pri === v ? 'on' : ''}" data-act="qtset" data-k="pri" data-v="${v}" data-n="1">${T(l)}</button>`).join('')}</div>`;
  if (p === 'note') h = `<textarea class="inp" id="qt-notes" rows="3" placeholder="${T('ملاحظة، رابط، رقم الهاتف...')}">${esc(D.notes)}</textarea>`;
  $('qtpane').innerHTML = h ? `<div class="qt-pane">${h}</div>` : '';
}
function qtSave() {
  const D = WZ.D; D.ti = ($('qt-ti').value || '').trim(); const n = $('qt-notes'); if (n) D.notes = n.value;
  if (!D.ti) { $('qt-ti').focus(); return; }
  D.ti = cleanTitle(D.ti); D.e = D.e || guessIcon(D.ti) || '✅';
  const timed = D.mode === 'prayer' || D.mode === 'time';
  const data = Object.assign({ kind: 'task', status: 'todo', side: 'after', a: D.a || 'asr', o: D.o || 15, at: D.at || 540, d: D.d || 30, rep: 'once', days: [], habit: false }, D,
    timed ? { date: D.due || todayISO() } : { mode: 'inbox', date: todayISO() });
  const r = put('block', data); closeSheet(); S.qtp = null; render(); toast(T('تزادت ✓'));
  if (timed) checkConflict(r.id);
}

// ---- conflicts: tiny overlaps are trimmed silently, bigger ones ask ----
function checkConflict(id) {
  const b = rec(id); if (!b || !(b.mode === 'prayer' || b.mode === 'time')) return;
  const date = b.date, s = startOf(b, date), e = s + b.d, pt = prayerTimes(date);
  const others = [];
  PRAYERS.forEach(p => others.push({ s: pt[p.id], e: pt[p.id] + 15, ti: pName(p.id, date), prayer: true }));
  recs('block').filter(x => x.id !== id && (x.mode === 'prayer' || x.mode === 'time') && occurs(x, date)).forEach(x => { const xs = startOf(x, date); others.push({ s: xs, e: xs + x.d, ti: x.ti, b: x }); });
  const hit = others.filter(o => o.s < e && o.e > s && o.s >= s).sort((a, c) => a.s - c.s)[0];
  if (!hit) return;
  const over = e - hit.s;
  if (over <= Math.max(3, Math.round(b.d * 0.05))) { put('block', { d: Math.max(1, hit.s - s) }, id); render(); toast(T('نقصت {0} باش ما تدخلش فـ {1}', dur(over), hit.ti)); return; }
  const fits = hit.s - s;
  const after = others.filter(o => o.e > hit.e).reduce((m, o) => o.s - m >= over + 10 || m >= o.e ? m : Math.max(m, o.e), hit.e) + 5;
  S.conf = { id, cut: fits, over, push: hit.b && (hit.b.rep || 'once') === 'once' ? hit.b.id : null, later: after };
  sheet(`<h3>${T('كاين تداخل')} ⚠️</h3><div class="conf">${T('«{0}» ({1} – {2}) كتدخل فـ «{3}» ({4}).', esc(b.ti), fm(s), fm(e), esc(hit.ti), fm(hit.s))}</div>
    ${fits >= 5 ? `<button class="opt" data-act="cf" data-v="cut"><span><b>${T('نقصها لـ {0}', dur(fits))}</b><small>${T('تسالي {0}', fm(hit.s))}</small></span></button>
    <button class="opt" data-act="cf" data-v="cutlater"><span><b>${T('نقصها و نعوض {0} من بعد', dur(over))}</b><small>${T('مع {0}', fm(after))}</small></span></button>` : ''}
    ${S.conf.push ? `<button class="opt" data-act="cf" data-v="push"><span><b>${T('نزحم «{0}» شوية لقدام', esc(hit.ti))}</b><small>${T('تولي {0}', fm(e + 5))}</small></span></button>` : ''}
    <button class="opt" data-act="cf" data-v="move"><span><b>${T('بدل بلاصتها فالنهار')}</b><small>${T('نفتح التعديل')}</small></span></button>
    <button class="ghost" data-act="close">${T('خليها هكا')}</button>`);
}
function resolveConflict(v) {
  const c = S.conf, b = rec(c.id); if (!b) return closeSheet();
  if (v === 'cut') put('block', { d: c.cut }, c.id);
  if (v === 'cutlater') { put('block', { d: c.cut }, c.id); put('block', Object.assign({}, b, { id: undefined, created_at: undefined, ti: b.ti + ' (' + T('تكملة') + ')', mode: 'time', at: c.later, d: c.over, rep: 'once' })); }
  if (v === 'push') { const o = rec(c.push), st = startOf(b, b.date); put('block', { mode: 'time', at: st + b.d + 5 }, c.push); }
  closeSheet(); render(); toast(T('الجدول تقاد ✓'));
  if (v === 'move') { const r = rec(c.id); openEditor(Object.assign(newDraft(), JSON.parse(JSON.stringify(r)), { eAuto: false })); }
}

// ---- habits v2 ----
const IDEAS = [
  { c: 'الروح', items: [['📖', 'ورد يومي', 'صفحة وحدة كتكفي', 'fajr', 15, 1, 'صفحات'], ['🌙', 'قيام الليل', 'ركعتين قبل الفجر', 'fajr', 15, 2, 'ركعات', 'before'], ['📿', 'أذكار الصباح', 'دقيقة وحدة', 'fajr', 1], ['🌇', 'أذكار المساء', 'دقيقة وحدة', 'asr', 1], ['🕋', 'صيام الاثنين و الخميس', 'سنة', null, 0], ['📿', 'الاستغفار 100', 'وانت فالطريق', 'dhuhr', 5, 100, 'مرة'], ['💝', 'صدقة يومية', 'ولو بدرهم', 'dhuhr', 1], ['🤲', 'دعاء للوالدين', 'بعد كل صلاة', 'isha', 1], ['🕌', 'السنن الرواتب', '12 ركعة', 'dhuhr', 10, 12, 'ركعات'], ['🌅', 'صلاة الضحى', 'ركعتين', 'fajr', 10, 2, 'ركعات'], ['📜', 'سورة الملك', 'قبل النعاس', 'isha', 5], ['☀️', 'الصلاة على النبي', '10 مرات', 'maghrib', 2, 10, 'مرة']] },
  { c: 'العقل', items: [['📚', 'قراءة 10 صفحات', 'كتاب', 'maghrib', 20, 10, 'صفحات'], ['🧠', 'حفظ آية', 'عادة صغيرة', 'fajr', 10], ['🌍', 'تعلم لغة', '10 دقايق', 'asr', 10, 10, 'دقايق'], ['✍️', 'اليوميات', '3 سطور', 'isha', 5], ['🎧', 'درس ولا بودكاست', '20 دقيقة', 'dhuhr', 20], ['🧩', 'تعلم مهارة', '15 دقيقة', 'asr', 15], ['📵', 'بلا تيليفون ساعة', 'تركيز', 'fajr', 60]] },
  { c: 'الجسد', items: [['🚶', 'المشي', '6000 خطوة', 'asr', 30, 6000, 'خطوات'], ['💪', 'ضغط 10', 'عادة صغيرة', 'fajr', 2, 10, 'مرة'], ['🏃', 'رياضة', '30 دقيقة', 'asr', 30], ['🧘', 'تمدد', '5 دقايق', 'fajr', 5], ['🛌', 'نعس بكري', 'قبل 23:00', 'isha', 0], ['🦷', 'السواك', 'قبل كل صلاة', 'fajr', 1, 5, 'مرة'], ['☀️', 'شمس 10 دقايق', 'فيتامين D', 'dhuhr', 10]] },
  { c: 'التغذية', items: [['💧', 'الما', '8 كيسان', 'fajr', 1, 8, 'كيسان'], ['🥗', 'خضرة فكل ماكلة', '', 'dhuhr', 1], ['🍯', 'تمر على الريق', 'سنة', 'fajr', 1], ['🍎', 'فاكهة', 'وحدة فالنهار', 'asr', 1], ['🍽️', 'ما تشبعش بزاف', 'ثلث للماكلة', 'maghrib', 1], ['☕', 'قهوة وحدة', 'ماشي بزاف', 'fajr', 1]] },
  { c: 'نمط الحياة', items: [['🧹', 'ترتيب 5 دقايق', '', 'maghrib', 5], ['👨‍👩‍👦', 'صلة الرحم', 'مكالمة', 'maghrib', 15], ['📒', 'سجل المصاريف', '2 دقايق', 'isha', 2], ['🌿', 'نباتات', 'سقي', 'asr', 5], ['😊', 'كلمة زوينة لشي واحد', '', 'dhuhr', 1], ['🛏️', 'رتب الفراش', 'ملي تفيق', 'fajr', 2]] },
  { c: 'عادات نتخلى عليها', quit: true, items: [['🚭', 'التدخين', 'عداد الأيام'], ['📱', 'السوشل ميديا', 'أقل من 30 د'], ['🍬', 'السكر', ''], ['😠', 'الغضب', 'عدّ الأيام'], ['🌙', 'السهر', 'من بعد 00:00'], ['🗣️', 'الغيبة', ''], ['🥤', 'المشروبات الغازية', '']] },
  { c: 'عادات صغيرة', items: [['👣', 'خطوة وحدة', 'بعد العصر، دير 10 خطوات', 'asr', 1], ['📖', 'آية وحدة', 'من بعد الفجر', 'fajr', 1], ['💧', 'كاس ما', 'ملي تفيق', 'fajr', 1], ['🤲', 'دعاء واحد', 'بعد كل صلاة', 'dhuhr', 1], ['🧘', 'نفس عميق', '3 مرات', 'asr', 1], ['📿', 'سبحان الله 33', 'بعد الصلاة', 'dhuhr', 1]] }
];
const hCount = (b, date) => { const r = DB.recs[doneId(b, date)]; return r && !r.deleted ? (r.n != null ? r.n : (b.goal || 1)) : 0; };
function hTap(id) {
  const b = rec(id); if (!b) return; const date = S.tab === 'habits' ? todayISO() : S.date, goal = +b.goal || 1, did = doneId(b, date);
  if (b.htype === 'quit') { if (rec(did)) del(did); else put('done', { b: id, date, at: Date.now(), n: 1 }, did); render(); return; }
  let n = hCount(b, date) + 1; if (n > goal) { del(did); n = 0; }
  else put('done', { b: id, date, at: Date.now(), n, partial: n < goal }, did);
  if (n >= goal && navigator.vibrate) navigator.vibrate(15);
  render(); if (n === goal) toast(T('مبروك! كملتيها اليوم ✨'));
}
function hStats(b) {
  const t = todayISO(); let streak = 0, best = 0, run = 0, total = 0, missed = 0, d = b.date, guard = 0;
  const yStart = t.slice(0, 4) + '-01-01';
  while (d <= t && guard++ < 800) { if (occurs(b, d)) { if (isDone(b, d)) { run++; total++; if (d >= yStart) best = Math.max(best, run); } else if (d < t) { missed++; run = 0; } } d = addDays(d, 1); }
  d = t; if (occurs(b, d) && !isDone(b, d)) d = addDays(d, -1); guard = 0;
  while (guard++ < 800 && d >= b.date) { if (occurs(b, d)) { if (isDone(b, d)) streak++; else break; } d = addDays(d, -1); }
  if (b.htype === 'quit') { const last = Object.values(DB.recs).filter(r => r.type === 'slip' && r.b === b.id && !r.deleted).map(r => r.date).sort().pop(); streak = Math.round((dayOf(t) - dayOf(last && last > b.date ? last : b.date)) / 864e5); best = Math.max(best, streak); }
  let sched = 0, dn = 0; d = t; for (let i = 0; i < 30 && d >= b.date; i++, d = addDays(d, -1)) if (occurs(b, d)) { sched++; if (isDone(b, d)) dn++; }
  return { streak, best: Math.max(best, streak), p: sched ? Math.round(dn / sched * 100) : 0, total, missed };
}
const MS = { build: [3, 7, 21, 40, 100, 365], quit: [1, 3, 7, 30, 90, 365], plain: [10, 50, 100, 250, 500, 1000] };
function habitsSorted() {
  const t = todayISO(), L = recs('block').filter(b => b.habit), m = settings().hsort || 'time';
  const k = { time: b => startOf(b, t) ?? 9999, name: b => b.ti, streak: b => -hStats(b).streak, progress: b => hCount(b, t) / (+b.goal || 1) };
  return L.sort((a, b) => { const x = k[m](a), y = k[m](b); return x < y ? -1 : x > y ? 1 : 0; });
}
function viewHabits2() {
  const t = todayISO(), L = habitsSorted(), act = L.filter(b => !b.paused && occurs(b, t)), done = act.filter(b => isDone(b, t)).length, pct = act.length ? Math.round(done / act.length * 100) : 0;
  const stats = L.map(b => [b, hStats(b)]), best = Math.max(0, ...stats.map(x => x[1].best)), cons = stats.length ? Math.round(stats.reduce((a, x) => a + x[1].p, 0) / stats.length) : 0;
  const wk = Array.from({ length: 12 }, (_, i) => { let s = 0, d = 0; for (let j = 0; j < 7; j++) { const x = addDays(t, -(11 - i) * 7 - j); L.forEach(b => { if (occurs(b, x) && x >= b.date) { s++; if (isDone(b, x)) d++; } }); } return s ? d / s : 0; });
  const W = 120, H = 26, pts = wk.map((v, i) => `${(i * W / 11).toFixed(1)},${(H - 2 - v * (H - 4)).toFixed(1)}`).join(' ');
  const trend = Math.round((wk[11] - wk[7]) * 100);
  const ring = (v, c) => `<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--bg3)" stroke-width="3.5"/><circle cx="18" cy="18" r="15" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${(v * 94.2).toFixed(1)} 200" transform="rotate(-90 18 18)"/></svg>`;
  const days7 = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const bars = days7.map(x => { const a = L.filter(b => occurs(b, x) && x >= b.date), d = a.filter(b => isDone(b, x)).length; return [x, a.length ? d / a.length : 0]; });
  const month = L.reduce((a, b) => { let d = t.slice(0, 8) + '01'; while (d <= t) { if (occurs(b, d) && d >= b.date) { if (isDone(b, d)) a.d++; else if (d < t) a.m++; } d = addDays(d, 1); } return a; }, { d: 0, m: 0 });
  const wdScore = [0, 0, 0, 0, 0, 0, 0], wdN = [0, 0, 0, 0, 0, 0, 0]; for (let i = 1; i <= 56; i++) { const x = addDays(t, -i); L.forEach(b => { if (occurs(b, x) && x >= b.date) { wdN[dayOf(x).getDay()]++; if (isDone(b, x)) wdScore[dayOf(x).getDay()]++; } }); }
  const bestWd = wdN.some(n => n) ? wdScore.map((s, i) => wdN[i] ? s / wdN[i] : -1).reduce((bi, v, i, a) => v > a[bi] ? i : bi, 0) : null;
  const weak = stats.filter(x => !x[0].paused && x[0].htype !== 'quit').sort((a, b) => a[1].p - b[1].p)[0];
  const nextMs = stats.map(([b, s]) => { const m = (MS[b.htype || 'build'] || MS.build).find(v => v > (b.htype === 'plain' ? s.total : s.streak)); return m ? [b, m - (b.htype === 'plain' ? s.total : s.streak), m] : null; }).filter(Boolean).sort((a, b) => a[1] - b[1])[0];
  let pj = 0, pall = 0; days7.forEach(x => PRAYERS.forEach(p => { const s = prayLog(x, p.id); if (s && s !== 'missed') pall++; if (s === 'jamaa') pj++; }));
  return `<div class="hd2"><div><h2>${T('العادات')}</h2><div class="muted">${esc(dayOf(t).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</div></div><div style="display:flex;gap:6px"><button class="ib" data-act="hsort" aria-label="${T('رتب')}">⇅</button><button class="ib" data-act="ideas" aria-label="${T('أفكار')}">＋</button></div></div>
  <button class="hov" data-act="hov"><span class="hov1"><span class="hring" style="--p:${pct}"><b>${pct}%</b></span><span><b>${done} / ${act.length}</b><small>${T('كملتي اليوم')}</small></span></span>
    <span class="hov2"><span><b>🔥 ${best}</b><small>${T('أحسن سلسلة')}</small></span><span><b>${cons}%</b><small>${T('الالتزام')}</small></span><span class="spk"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/></svg><small>${trend >= 0 ? '+' : ''}${trend}%</small></span></span><span class="hch">${S.hov ? '⌃' : '⌄'}</span></button>
  <div class="hmore ${S.hov ? 'open' : ''}"><div class="hmi">
    <div class="hmh">${T('هاد السيمانة')}</div><div class="wbars">${bars.map(([x, v]) => `<div><i class="${v >= 1 ? 'full' : ''}" style="height:${Math.round(v * 52) + 4}px"></i><small>${(isEN() ? WD1EN : WD1)[dayOf(x).getDay()]}</small></div>`).join('')}</div>
    <div class="hgrid"><div><b>${month.d}</b><small>${T('مرة كملتي هاد الشهر')}</small></div><div><b>${month.m}</b><small>${T('فاتوك')}</small></div><div><b>${bestWd != null ? T(WD[bestWd]) : '—'}</b><small>${T('أحسن نهار')}</small></div><div><b>${pall}/35</b><small>${T('صلوات هاد السيمانة · {0} جماعة', pj)}</small></div></div>
    ${stats.length ? `<div class="hmh">${T('أحسن السلاسل')}</div>${stats.slice().sort((a, b) => b[1].streak - a[1].streak).slice(0, 3).map(([b, s]) => `<div class="hrow"><span>${ie(b.e)} ${esc(b.ti)}</span><b>🔥 ${s.streak}</b></div>`).join('')}` : ''}
    ${weak && weak[1].p < 70 ? `<div class="hmh">${T('خاصها شوية الاهتمام')}</div><div class="hrow"><span>${ie(weak[0].e)} ${esc(weak[0].ti)}</span><small style="color:var(--love)">${T('{0}% هاد الشهر', weak[1].p)}</small></div>` : ''}
    ${nextMs ? `<div class="hmh">${T('المرحلة الجاية')}</div><div class="hrow"><span>${ie(nextMs[0].e)} ${esc(nextMs[0].ti)}</span><small>${T('باقي {0} وتوصل {1} 🏅', nextMs[1], nextMs[2])}</small></div>` : ''}
  </div></div>
  ${L.length ? `<div class="hlist">${L.map(b => { const n = hCount(b, t), g = +b.goal || 1, ok = isDone(b, t), s = hStats(b), today = occurs(b, t);
    const sub = b.htype === 'quit' ? T('{0} نهار بلا', s.streak) : (g > 1 ? `${n} / ${g} ${T(b.unit || '')}` : (startOf(b, t) != null ? esc(relText(b, t)) : T('أي وقت'))) + (s.streak ? ` · 🔥 ${s.streak}` : '');
    return `<div class="hl ${ok ? 'ok' : ''} ${b.paused || !today ? 'paused' : ''}" style="--cc:${col(b.c)}"><button class="hli" data-act="hopen" data-id="${b.id}">${ie(b.e)}</button><button class="hlt" data-act="hopen" data-id="${b.id}"><b>${esc(b.ti)}</b><small>${sub}</small></button>
      ${b.paused ? `<span class="sval">${T('موقوفة')}</span>` : !today ? `<span class="sval">${T('ماشي اليوم')}</span>` : `<button class="hlr" data-act="htap" data-id="${b.id}" aria-label="${T('زيد مرة')}">${ring(b.htype === 'quit' ? (ok ? 1 : 0) : Math.min(1, n / g), col(b.c))}<span>${ok ? '✓' : '＋'}</span></button>`}</div>`; }).join('')}</div>`
  : `<div class="card muted" style="margin-top:12px">${T('مازال ما عندك حتى عادة.')} <button class="chip" data-act="ideas">${T('شوف الأفكار')}</button></div>`}${motivCard('habits')}`;
}
function viewHabit() {
  const b = rec(S.hid); if (!b) { S.tab = 'habits'; return viewHabits2(); }
  const s = hStats(b), t = todayISO(), ty = b.htype || 'build';
  const start = addDays(t, -(14 * 7) - dayOf(t).getDay());
  let heat = ''; for (let i = 0; i < 105; i++) { const x = addDays(start, i); heat += `<i class="${x > t || x < b.date || !occurs(b, x) ? 'na' : isDone(b, x) ? 'on' : hCount(b, x) ? 'part' : ''}" title="${x}"></i>`; }
  const val = ty === 'plain' ? s.total : s.streak, unitMs = ty === 'plain' ? T('مرة') : ty === 'quit' ? T('نهار بلا') : T('نهار');
  const log = Object.values(DB.recs).filter(r => r.type === 'done' && r.b === b.id && !r.deleted).sort((a, c) => c.date.localeCompare(a.date)).slice(0, 8);
  return `<div class="hd2"><div class="back"><button class="ib" data-act="tab" data-v="habits">${isEN() ? '←' : '→'}</button><div style="min-width:0"><h2 style="margin:0;font-size:24px">${ie(b.e)} ${esc(b.ti)}</h2><div class="muted">${T({ build: 'نبني عادة', quit: 'نتخلى عليها', plain: 'عادة عادية' }[ty])} · ${esc(repText(b) || T('كل نهار'))}${(+b.goal || 1) > 1 ? ' · ' + b.goal + ' ' + esc(T(b.unit || '')) : ''}</div></div></div><button class="ib" data-act="hedit" data-id="${b.id}" aria-label="${T('بدّل')}">✎</button></div>
  <div class="stat3"><div><b>🔥 ${s.streak}</b><small>${ty === 'quit' ? T('أيام بلا') : T('السلسلة دابا')}</small></div><div><b>${s.best}</b><small>${T('أحسن سلسلة')}</small></div><div><b>${s.p}%</b><small>${T('الالتزام')}</small></div></div>
  <div class="stat3"><div><b>${s.total}</b><small>${T('مرة كملتيها')}</small></div><div><b>${s.missed}</b><small>${T('فاتتك')}</small></div><div><b>${Math.round((dayOf(t) - dayOf(b.date)) / 864e5) + 1}</b><small>${T('نهار من البداية')}</small></div></div>
  ${ty === 'quit' ? `<button class="ghost" data-act="slip" data-id="${b.id}">${T('طحت اليوم، نعاود من الصفر')}</button>` : ''}
  <h4>${T('آخر 15 سيمانة')}</h4><div class="card" style="--cc:${col(b.c)}"><div class="heat">${heat}</div></div>
  <h4>${T('المراحل')}</h4><div class="ms">${MS[ty].map(m => `<div class="${val >= m ? 'got' : ''}"><b>${val >= m ? '🏅' : '○'}</b>${m} ${unitMs}</div>`).join('')}</div>
  <h4>${T('السجل')}</h4><div class="card" style="padding-block:2px">${log.map(r => `<div class="hrow"><span>${esc(dayOf(r.date).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }))}</span><small>${r.n != null && (+b.goal || 1) > 1 ? r.n + ' / ' + b.goal : '✓'}</small></div>`).join('') || `<p class="muted">${T('مازال والو')}</p>`}</div>
  ${b.notes ? `<h4>${T('علاش')}</h4><div class="card muted" style="white-space:pre-wrap">${esc(b.notes)}</div>` : ''}`;
}
function habitSettings(id) {
  const b = rec(id); if (!b) return;
  const r = (act, t, v) => `<button class="sr" data-act="${act}" data-id="${id}"><span class="st2"><b>${t}</b></span><span class="sval">${v}</span><span class="sch">‹</span></button>`;
  sheet(`<h3>${T('إعدادات العادة')}</h3>
    <div class="sgrp">${r('hset-type', T('النوع'), T({ build: 'نبني عادة', quit: 'نتخلى عليها', plain: 'عادية' }[b.htype || 'build']))}${r('hset-goal', T('الهدف'), (b.goal || 1) + ' ' + esc(T(b.unit || 'مرة')))}${r('edit', T('السمية، الوقت، التكرار، التنبيهات'), esc(relText(b, todayISO()) || T('أي وقت')))}</div>
    <div class="sgrp" style="margin-top:10px">${r('hset-pause', b.paused ? T('رجعها تخدم') : T('نوقفها مؤقتا'), b.paused ? T('موقوفة') : '')}</div>
    <button class="ghost danger" data-act="hset-del" data-id="${id}">${T('نحيدها')}</button>`);
}
function viewIdeas() {
  const cat = S.icat || IDEAS[0].c, C = IDEAS.find(x => x.c === cat) || IDEAS[0], mine = recs('block').filter(b => b.habit).map(b => b.ti);
  return `<div class="hd2"><div class="back"><button class="ib" data-act="tab" data-v="habits">${isEN() ? '←' : '→'}</button><div><h2 style="margin:0">${T('أفكار عادات')}</h2><div class="muted">${T('زيد ولا حيد من اللائحة ديالك')}</div></div></div></div>
    <div class="cat">${IDEAS.map(x => `<button class="pill ${x.c === cat ? 'on' : ''}" data-act="icat" data-v="${esc(x.c)}">${T(x.c)}</button>`).join('')}</div>
    <div class="card" style="padding-block:2px">${C.items.map((x, i) => { const has = mine.includes(T(x[1])); return `<div class="idea"><span class="si">${ie(x[0])}</span><div><b>${esc(T(x[1]))}</b><small>${esc(T(x[2]))}</small></div><button class="${has ? 'on' : ''}" data-act="${has ? 'idel' : 'iadd'}" data-v="${i}">${has ? '✓' : '＋'}</button></div>`; }).join('')}</div>`;
}
function ideaBlock(cat, i) {
  const C = IDEAS.find(x => x.c === cat), x = C.items[i], quit = !!C.quit;
  const [e, ti, , a, d, goal, unit, side] = x;
  const fasting = /صيام/.test(ti);
  return { ti: T(ti), e, c: quit ? 'red' : 'mint', kind: 'habit', habit: true, htype: quit ? 'quit' : 'build', goal: goal || 1, unit: unit || 'مرة', mode: quit || !a ? 'allday' : 'prayer', a: a || 'fajr', side: side || 'after', o: side ? 30 : 10, d: d || 5,
    date: todayISO(), rep: fasting ? 'days' : 'day', days: fasting ? [1, 4] : [], alerts: [0], gentle: true, notes: '', subs: [] };
}

// ---- tasks v2 (Any.do style) ----
function taskGroups() {
  const t = todayISO(), wk = addDays(t, 7);
  const all = recs('block').filter(b => b.mode === 'inbox' || (b.kind === 'task' && (b.rep || 'once') === 'once'));
  const st = b => b.doneAt || (b.mode !== 'inbox' && isDone(b, b.date)) ? 'done' : (b.status === 'doing' ? 'doing' : 'todo');
  const due = b => b.mode === 'inbox' ? b.due : b.date;
  return { all, st, due, smart: { today: b => due(b) && due(b) <= t, week: b => due(b) && due(b) <= wk, pri: b => (+b.pri || 0) >= 2, nodate: b => !due(b) } };
}
function viewTasks2() {
  const G = taskGroups(), sm = S.smart || '', lt = S.listTab || 'all';
  let L = G.all.filter(b => (!sm || G.smart[sm](b)) && (lt === 'all' || b.list === lt));
  const srt = settings().tsort || 'due';
  const key = { due: b => G.due(b) || '9999', pri: b => -(+b.pri || 0), name: b => b.ti, added: b => -(b.created_at || 0), list: b => b.list || '' }[srt];
  L.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
  const cnt = k => G.all.filter(b => G.st(b) !== 'done' && G.smart[k](b)).length;
  const row = b => { const s = G.st(b), d = G.due(b);
    return `<div class="tk ${s === 'done' ? 'done' : ''}"><button class="c ${s === 'done' ? 'on' : s === 'doing' ? 'doing' : ''}" data-act="tdone" data-id="${b.id}" aria-label="${T('كمّل')}">${IC.check}</button>
      <button class="tx" data-act="edit" data-id="${b.id}"><b>${b.e && b.e !== '✅' ? ie(b.e) + ' ' : ''}${esc(b.ti)}</b><small>${[d ? (d === todayISO() ? T('اليوم') : d < todayISO() ? T('فاتت · {0}', esc(dayOf(d).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }))) : esc(dayOf(d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' }))) : '', b.mode !== 'inbox' ? fm(startOf(b, b.date)) : '', b.list ? esc(T(b.list)) : '', (b.subs || []).length ? '☑ ' + b.subs.filter(x => x.done).length + '/' + b.subs.length : '', b.notes ? '📝' : ''].filter(Boolean).join(' · ')}</small></button>
      ${(+b.pri || 0) ? `<i class="prio p${b.pri}"></i>` : ''}${s !== 'done' ? `<button class="stb" data-act="tstat" data-id="${b.id}">${s === 'doing' ? T('كنديرها') : T('بديت')}</button>` : ''}${b.mode === 'inbox' && s !== 'done' ? `<button class="stb" data-act="place" data-id="${b.id}">⏰</button>` : ''}</div>`; };
  const sect = (k, nm) => { const R = L.filter(b => G.st(b) === k); return R.length || k !== 'doing' ? `<div class="grp-h"><span>${nm}</span><span>${R.length}</span></div><div class="card" style="padding-block:2px">${R.map(row).join('') || `<p class="muted" style="padding:10px 0;margin:0">${T('ماكاين والو')}</p>`}</div>` : ''; };
  const loveT = LOVE.ok && !sm ? loveBlocks(todayISO()).filter(v => v.kind === 'task') : [];
  return `<div class="hd2"><div><h2>${T('المهام')}</h2><div class="muted">${T('{0} باقيين', G.all.filter(b => G.st(b) !== 'done').length)}</div></div><div style="display:flex;gap:6px"><button class="ib" data-act="tsort">⇅</button><button class="ib" data-act="tab" data-v="plan">☀️</button></div></div>
    <div class="smart">${[['today', 'اليوم', '#23B07F'], ['week', 'هاد السيمانة', '#4B9BF5'], ['pri', 'مهمين', '#F59E0B'], ['nodate', 'بلا تاريخ', '#8B5CF6']].map(([k, l, c]) => `<button class="${sm === k ? 'on' : ''}" style="background:${c}" data-act="smart" data-v="${k}"><b>${cnt(k)}</b>${T(l)}</button>`).join('')}</div>
    <div class="tabs">${['all'].concat(settings().lists || []).map(l => `<button class="pill ${lt === l ? 'on' : ''}" data-act="list" data-v="${esc(l)}">${l === 'all' ? T('كلشي') : esc(T(l))}</button>`).join('')}<button class="pill" data-act="newlist">+ ${T('لائحة')}</button></div>
    <button class="quickadd" data-act="newk" data-v="task"><span>${T('شنو بغيتي دير؟')}</span><span style="flex:none;font-size:16px">📅 ⏰ 🏷️ 🚩</span></button>
    ${motivCard('tasks')}${sect('todo', T('للدير'))}${sect('doing', T('كنديرها دابا'))}${sect('done', T('ساليتها'))}
    ${loveT.length ? `<div class="grp-h"><span>♥ ${T('حب')}</span></div><div class="card" style="padding-block:2px">${loveT.map(v => `<div class="tk ${v.done ? 'done' : ''}"><button class="c ${v.done ? 'on' : ''}" data-act="tick" data-id="${esc(v.id)}">${IC.check}</button><div class="tx"><b>${esc(v.ti)}</b><small>${esc(v.tag)} · ${fm(v.at)}</small></div></div>`).join('')}</div>` : ''}`;
}

// ---- calendar (week / month) + view menu ----
function dayDots(date) {
  const v = viewOpt(), out = [];
  recs('block').filter(b => occurs(b, date) || (b.mode === 'inbox' && b.due === date)).forEach(b => {
    if (b.habit && !v.habits) return; if (!b.habit && !v.tasks) return;
    out.push(b.kind === 'event' ? 'var(--c-sun)' : b.habit ? 'var(--accent)' : 'var(--c-sky)');
  });
  return [...new Set(out)].slice(0, 3);
}
function viewCal() {
  const mode = S.cal || 'month', t = todayISO(), sel = S.date, st = settings(), hm = st.hijriMain;
  const items = date => { const v = viewOpt(), L = [];
    if (v.prayers && mode === 'week') PRAYERS.forEach(p => L.push([prayerTimes(date)[p.id], pName(p.id, date), 'var(--ink3)']));
    recs('block').filter(b => occurs(b, date)).forEach(b => { if (b.habit && !v.habits) return; if (!b.habit && !v.tasks) return; L.push([startOf(b, date), b.ti, col(b.c), b.e]); });
    recs('block').filter(b => b.mode === 'inbox' && b.due === date && !b.doneAt && v.tasks).forEach(b => L.push([null, b.ti, 'var(--c-sky)', 'i:circle-check']));
    if (v.love) loveBlocks(date).forEach(x => L.push([x.mode === 'allday' ? null : startOf(x, date), x.ti, 'var(--love)', x.e]));
    return L.sort((a, b) => (a[0] ?? -1) - (b[0] ?? -1)); };
  const dl = date => { const g = dayOf(date).getDate(), h = hijriParts(date); return hm && h ? [h.d, g] : [g, h ? h.d : '']; };
  let body = '';
  if (mode === 'month') {
    const d0 = dayOf(sel), first = new Date(d0.getFullYear(), d0.getMonth(), 1), start = addDays(isoDay(first), -first.getDay());
    const wdh = [0, 1, 2, 3, 4, 5, 6].map(i => `<span class="h">${(isEN() ? WD1EN : WD1)[i]}</span>`).join('');
    body = `<div class="cal">${wdh}${Array.from({ length: 42 }, (_, i) => { const x = addDays(start, i), [a, b] = dl(x), dots = dayDots(x);
      return `<button class="${x.slice(0, 7) !== sel.slice(0, 7) ? 'out' : ''} ${x === t ? 'today' : ''} ${x === sel ? 'sel' : ''}" data-act="calday" data-v="${x}"><b>${a}</b><small>${b}</small><span class="dots">${dots.map(c => `<i style="background:${c}"></i>`).join('')}</span></button>`; }).join('')}</div>
      <div class="grp-h"><span>${esc(dayOf(sel).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</span><button class="chip" data-act="opend" data-v="${sel}">${T('حل النهار')}</button></div>
      <div class="card" style="padding-block:6px">${items(sel).map(([m, l, c, e]) => `<div class="wki"><i style="background:${c}"></i><span>${m != null ? fm(m) : '—'}</span>${e ? ie(e) + ' ' : ''}${esc(l)}</div>`).join('') || `<p class="muted" style="margin:6px 0">${T('ماكاين والو')}</p>`}</div>`;
  } else {
    const start = addDays(sel, -dayOf(sel).getDay());
    body = `<div class="wkv">${Array.from({ length: 7 }, (_, i) => { const x = addDays(start, i), L = items(x);
      return `<button class="wkd ${x === t ? 'today' : ''}" data-act="opend" data-v="${x}"><div class="wh"><b>${esc(dayOf(x).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric' }))}</b><span>${esc(hijri(x).split(' ').slice(0, 2).join(' '))}</span></div>${L.slice(0, 8).map(([m, l, c, e]) => `<div class="wki"><i style="background:${c}"></i><span>${m != null ? fm(m) : '—'}</span>${e ? ie(e) + ' ' : ''}${esc(l)}</div>`).join('') || `<small class="muted">${T('خاوي')}</small>`}${L.length > 8 ? `<small class="muted">+${L.length - 8}</small>` : ''}</button>`; }).join('')}</div>`;
  }
  const d0 = dayOf(sel), title = hm ? hijri(sel).split(' ').slice(1).join(' ') : d0.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  const sub = hm ? d0.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) : hijri(sel).split(' ').slice(1).join(' ');
  return `<div class="hd2"><div><h2>${esc(title)}</h2><div class="muted">${esc(sub)}</div></div><div style="display:flex;gap:6px"><button class="ib" data-act="calnav" data-v="-1">${isEN() ? IC.left : IC.right}</button><button class="ib" data-act="calnav" data-v="1">${isEN() ? IC.right : IC.left}</button><button class="ib" data-act="vmenu">☰</button></div></div>
    <div class="seg tabs" style="margin-top:12px"><button data-act="tab" data-v="today">${T('الجدول')}</button><button class="${mode === 'week' ? 'on' : ''}" data-act="calmode" data-v="week">${T('السيمانة')}</button><button class="${mode === 'month' ? 'on' : ''}" data-act="calmode" data-v="month">${T('الشهر')}</button></div>${body}`;
}
function viewMenu() {
  const v = viewOpt(), st = settings(), tg = (k, on) => `<button class="toggle ${on ? 'on' : ''}" data-act="vopt" data-v="${k}"></button>`;
  sheet(`<h3>${T('العرض')}</h3>
    <div class="seg" style="margin-bottom:12px"><button class="${S.tab === 'today' ? 'on' : ''}" data-act="vgo" data-v="today">${T('الجدول')}</button><button class="${S.tab === 'cal' && S.cal === 'week' ? 'on' : ''}" data-act="vgo" data-v="week">${T('السيمانة')}</button><button class="${S.tab === 'cal' && S.cal !== 'week' ? 'on' : ''}" data-act="vgo" data-v="month">${T('الشهر')}</button></div>
    <div class="setrow"><div class="tx"><b>${T('الصلوات')}</b></div>${tg('prayers', v.prayers)}</div><div class="setrow"><div class="tx"><b>${T('المهام و الأحداث')}</b></div>${tg('tasks', v.tasks)}</div>
    <div class="setrow"><div class="tx"><b>${T('العادات')}</b></div>${tg('habits', v.habits)}</div><div class="setrow"><div class="tx"><b>${T('حاجات حب')}</b></div>${tg('love', v.love)}</div>
    <div class="setrow"><div class="tx"><b>${T('الهجري هو التاريخ الرئيسي')}</b><small>${T('الميلادي كيولي تحتو')}</small></div><button class="toggle ${st.hijriMain ? 'on' : ''}" data-act="hijrimain"></button></div>
    <div class="setrow"><div class="tx"><b>Google Calendar</b><small>${T('قريبا')}</small></div><span class="sval">${T('قريبا')}</span></div>`);
}
function sortSheet(kind) {
  const opts = kind === 'h' ? [['time', 'الوقت'], ['name', 'السمية'], ['streak', 'السلسلة'], ['progress', 'التقدم']] : [['due', 'التاريخ'], ['pri', 'الأهمية'], ['list', 'اللائحة'], ['name', 'السمية'], ['added', 'تاريخ الإضافة']];
  const cur = settings()[kind === 'h' ? 'hsort' : 'tsort'] || opts[0][0];
  sheet(`<h3>${T('رتب حسب')}</h3>${opts.map(([v, l]) => `<button class="opt ${cur === v ? 'on' : ''}" data-act="setsort" data-id="${kind}" data-v="${v}"><span><b>${T(l)}</b></span></button>`).join('')}`);
}

// ---- settings (family pattern) + Miqat settings + donate ----
function viewSettings() {
  const st = settings();
  const r = (act, e, t, sm, right) => `<button class="sr" data-act="${act}"><span class="se">${e}</span><span class="st2"><b>${t}</b>${sm ? `<small>${sm}</small>` : ''}</span>${right != null ? right : '<span class="sch">‹</span>'}</button>`;
  const prof = S.user ? `<div class="sprof"><div class="sav">${esc((S.user.user_metadata?.full_name || S.user.email || '?')[0].toUpperCase())}</div><div style="flex:1;min-width:0"><b>${esc(S.user.user_metadata?.full_name || S.user.email)}</b><small><span class="syncdot ${S.sync}"></span> ${T('متزامن · نفس الحساب فكل التطبيقات')}</small></div><button class="chip" data-act="signout">${T('خروج')}</button></div>`
    : `<div class="sprof"><div class="sav">م</div><div style="flex:1"><b>${T('ما داخلش')}</b><small>${T('دخل بـ Google باش يتحفظ كلشي و يتربطو التطبيقات')}</small></div>${CLOUD ? `<button class="chip on" data-act="signin">Google</button>` : ''}</div>`;
  const A = CFG.APPS || {};
  return `<h2>${T('الإعدادات')}</h2>${prof}
    ${S.dbMissing ? `<div class="card overdue" style="margin-top:12px"><b>${T('خاص الجدول ديال ميقات فـ Supabase')}</b></div>` : ''}
    <div class="ssec">${T('الحساب')}</div><div class="sgrp">${r(S.user ? 'noop' : 'signin', '👤', T('الحساب و المزامنة'), S.user ? 'Google · ' + T({ ok: 'محفوظ فالسحاب', busy: 'كنحفظ...', err: 'مشكل فالحفظ', off: 'بلا أنترنت' }[S.sync] || '') : T('ما داخلش'))}${r('export', '⬇️', T('نسخة احتياطية'), T('حمّل ملف فيه كلشي'))}${r('import', '⬆️', T('رجّع نسخة'), T('من ملف'))}</div>
    <div class="ssec">${T('الشكل')}</div><div class="sgrp">${r('theme', '🌗', T('الوضع'), T({ auto: 'تلقائي', light: 'فاتح', dark: 'غامق' }[st.theme]))}${r('lang', '🔤', T('اللغة'), Object.fromEntries(LANG_LIST)[LANG])}${r('notifs', '🔔', T('التنبيهات'), st.notify ? T('خدامين') : T('طافيين'))}${r('motiv', '📖', T('آيات و أحاديث محفزة'), T('فالعادات، المهام، و الشاشة الأولى'), `<span class="toggle ${st.motiv !== false ? 'on' : ''}"></span>`)}</div>
    <div class="ssec">${T('خاص بهاد التطبيق')}</div><div class="sgrp">${r('msettings', '⚙️', T('إعدادات ميقات'), T('الصلاة، الجمعة، الطاقة، حب، اللوائح'))}${r('install', '📲', T('ثبّت التطبيق'), T('فالتلفون ولا الحاسوب'))}</div>
    <div class="ssec">${T('تطبيقاتي')}</div><div class="sapps"><a href="./" data-act="noop"><img src="icons/app-miqat.png" alt=""><b>${T('ميقات')}</b><small>${T('مفتوح')}</small></a><a href="${esc(A.dayn || '#')}" target="_blank" rel="noopener"><img src="icons/app-dayn.png?v=2" alt=""><b>${T('دين')}</b><small>${T('حلّ')}</small></a><a href="${esc(A.hob || '#')}" target="_blank" rel="noopener"><img src="icons/app-hob.png" alt=""><b>${T('حب')}</b><small>${LOVE.ok ? T('مربوط ✓') : T('حلّ')}</small></a></div>
    ${(CFG.DONATE || {}).rib ? `<button class="sdon" data-act="donate"><span style="font-size:26px">🤲</span><span style="flex:1"><b>${T('ساهم فاستمرار التطبيقات')}</b><small>${T('بلا إشهارات، بفضل دعمكم')}</small></span><span class="gbtn">${T('تبرّع')}</span></button>` : ''}
    <div class="ssec">${T('حول')}</div><div class="sgrp">${r('noop', 'ℹ️', T('الإصدار'), '2.0', '')}</div>`;
}
function viewMiqatSettings() {
  return `<div class="hd2"><div class="back"><button class="ib" data-act="tab" data-v="more">${isEN() ? '←' : '→'}</button><h2 style="margin:0">${T('إعدادات ميقات')}</h2></div></div>` + viewMore().replace(/^<h2>[^<]*<\/h2>/, '').replace(/<div class="card" style="margin-top:14px">[\s\S]*?<h4>♥ Your Love<\/h4>/, '<h4>♥ ' + T('حب') + '</h4>');
}
function donateSheet() {
  const D = CFG.DONATE || {}, rib = String(D.rib || '').replace(/\s/g, ''), ribF = rib.replace(/(\d{3})(\d{3})(\d{16})(\d{2})/, '$1 $2 $3 $4');
  const cp = (v, l) => `<button class="lk" data-act="cpy" data-v="${esc(v)}">${l || T('نسخ')}</button>`;
  sheet(`<div style="text-align:center"><span style="font-size:34px">🤲</span><h3 style="margin:4px 0">${T('شكرا على دعمك')}</h3><small class="muted">${T('ختار الطريقة اللي ساهلة عليك')}</small></div>
    <div class="amts">${['20', '50', '100', T('شحال بغيتي')].map((x, i) => `<button class="${i === 1 ? 'on' : ''}" data-act="amt">${x}</button>`).join('')}</div>
    <div class="dm on" data-act="dm"><b>🏦 ${T('تحويل بنكي (RIB)')}</b><small>${esc(D.bank || '')}</small><div class="cpx"><span>${esc(ribF)}</span>${cp(rib)}</div>${D.cihAccount ? `<small>${T('زبناء CIH: رقم الحساب')} <span dir="ltr">${esc(D.cihAccount)}</span> ${cp(D.cihAccount)}</small>` : ''}</div>
    ${D.cashplus ? `<div class="dm" data-act="dm"><b>💵 Cash Plus</b><small><span dir="ltr">${esc(D.cashplus.replace(/(\d{2})(?=\d)/g, '$1 '))}</span> · ${cp(D.cashplus)}</small></div>` : ''}
    ${D.paypal ? `<details class="oth"><summary>${T('طرق أخرى')} ⌄</summary><div class="dm"><b>PayPal</b><small><span dir="ltr">${esc(D.paypal)}</span> · ${cp(D.paypal)}</small></div></details>` : ''}
    <small class="muted" style="display:block;text-align:center;margin-top:10px">${T('نفس النافذة فميقات، دين، و حب')}</small>`);
}
function copyText(v) {
  (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast(T('تنسخ ✓'))).catch(() => toast(v));
}

// ---- v2 click actions; returns true when handled ----
function v2act(a, id, v, b, t) {
  switch (a) {
    case 'pball': S.pall = !S.pall; const pa = $('pall'); if (pa) pa.classList.toggle('open', S.pall); return true;
    case 'unskip': { const r = rec(id); put('block', { skips: (r.skips || []).filter(x => x !== todayISO()) }, id); render(); return true; }
    case 'later': closeSheet(); laterSheet(id); return true;
    case 'movemin': { const r = rec(id), mv = Object.assign({}, r.moves || {}); mv[S.date] = +v; put('block', { moves: mv, skips: (r.skips || []).filter(x => x !== S.date) }, id); closeSheet(); render(); toast(T('تحطات فـ {0} غير اليوم', fm(+v))); return true; }
    case 'skipday': { const r = rec(id); put('block', { skips: (r.skips || []).concat(S.date) }, id); closeSheet(); render(); toast(isSoft(r) ? T('تخبات لليوم. غادي نفكرك بلطف') : T('تحيدات غير اليوم')); return true; }
    case 'pladd': { const r = rec(id); if (v === 'habit' || v === 'event') { const p = planRec(S.date); put('plan', { seen: (p.seen || []).concat(id), date: S.date }, 'plan:' + S.date); }
      else put('block', { plan: S.date, due: r.mode === 'inbox' ? (r.due && r.due > S.date ? r.due : S.date) : r.due, date: r.mode === 'inbox' ? r.date : S.date }, id);
      render(); toast(T('تزادت لنهارك ✓')); return true; }
    case 'plno': { const r = rec(id); if (v === 'habit' || v === 'event') { put('block', { skips: (r.skips || []).concat(S.date) }, id); }
      else if (r.mode === 'inbox') put('block', { due: addDays(S.date, 1) }, id); else put('block', { date: addDays(S.date, 1) }, id);
      render(); toast(v === 'event' ? T('تحيد من نهارك') : T('تأجلات لغدا')); return true; }
    case 'newk': closeSheet(); startWizard(v); return true;
    case 'wzc': WZ.D.c = v; document.querySelectorAll('#wzcol button').forEach(x => x.classList.toggle('on', x.dataset.v === v)); const ic = document.querySelector('#wz .ed-icon'); if (ic) ic.style.setProperty('--cc', col(v)); return true;
    case 'wzicon': wzRead(); S.ed = WZ.D; S.icq = ''; S.icFor = 'wz'; iconSheet(); return true;
    case 'wzsug': { const k = WZ.k; if (k === 'habit') { const flat = IDEAS.flatMap(c => c.items.slice(0, 2).map(x => [c.c, c.items.indexOf(x)])).slice(0, 7)[+v]; Object.assign(WZ.D, ideaBlock(flat[0], flat[1])); }
      else { const x = SUGS.event[+v]; Object.assign(WZ.D, { e: x[0], ti: T(x[1]), c: x[2], at: x[3], d: x[4] }); }
      WZ.step = 1; drawWz(1); return true; }
    case 'wzset': { wzRead(); let val = b.dataset.n ? +v : v; if (b.dataset.k === 'gentle') val = !!v; WZ.D[b.dataset.k] = val; if (b.dataset.k === 'htype' && v === 'quit') { WZ.D.mode = 'allday'; WZ.D.c = 'red'; } drawWz(0); return true; }
    case 'wzgoal': wzRead(); WZ.D.goal = clamp((+WZ.D.goal || 1) + +v, 1, 9999); drawWz(0); return true;
    case 'wzday': { wzRead(); const i = +v, a2 = WZ.D.days; WZ.D.days = a2.includes(i) ? a2.filter(x => x !== i) : a2.concat(i); drawWz(0); return true; }
    case 'wzwhen': wzRead(); if (v === 'any') WZ.D.mode = 'allday'; else if (v === 'time') { WZ.D.mode = 'time'; if (WZ.D.at == null) WZ.D.at = 480; } else Object.assign(WZ.D, { mode: 'prayer', a: v, side: 'after' }); drawWz(0); return true;
    case 'wzalert': { wzRead(); const n = +v, al = WZ.D.alerts; WZ.D.alerts = al.includes(n) ? al.filter(x => x !== n) : al.concat(n); drawWz(0); return true; }
    case 'wznext': wzRead(); if (WZ.step === 0 && !WZ.D.ti) { toast(T('كتب السمية')); $('wz-ti').focus(); return true; } if (WZ.step < wzSteps() - 1) { WZ.step++; drawWz(1); } else wzSave(); return true;
    case 'wzback': wzRead(); WZ.step--; drawWz(-1); return true;
    case 'qtp': WZ.D.ti = $('qt-ti').value; const n2 = $('qt-notes'); if (n2) WZ.D.notes = n2.value; S.qtp = S.qtp === v ? null : v; drawQtBar(); return true;
    case 'qtset': WZ.D[b.dataset.k] = b.dataset.n ? +v : v; if (b.dataset.k === 'mode' && v === 'inbox') WZ.D.mode = 'inbox'; drawQtBar(); return true;
    case 'qtpray': Object.assign(WZ.D, { mode: 'prayer', a: v, side: 'after', o: 15, d: WZ.D.d || 30 }); if (!WZ.D.due) WZ.D.due = todayISO(); drawQtBar(); return true;
    case 'qtsave': qtSave(); return true;
    case 'cf': resolveConflict(v); return true;
    case 'hov': S.hov = !S.hov; const hm = document.querySelector('.hmore'); if (hm) hm.classList.toggle('open', S.hov); const hc = document.querySelector('.hch'); if (hc) hc.textContent = S.hov ? '⌃' : '⌄'; return true;
    case 'htap': hTap(id); return true;
    case 'hopen': S.hid = id; S.tab = 'habit'; render(); scrollTo(0, 0); return true;
    case 'hedit': habitSettings(id); return true;
    case 'hset-type': choiceSheet(T('النوع'), [['build', T('نبني عادة')], ['quit', T('نتخلى عليها')], ['plain', T('عادية')]], 'hsetv-htype', rec(id).htype || 'build'); S.hid = id; return true;
    case 'hset-goal': { const r = rec(id); choiceSheet(T('الهدف'), [1, 2, 3, 4, 5, 8, 10, 12, 20, 33, 100].map(n => [n, n + ' ' + T(r.unit || 'مرة')]), 'hsetv-goal', r.goal || 1); S.hid = id; return true; }
    case 'hsetv-htype': put('block', { htype: v }, S.hid); closeSheet(); render(); return true;
    case 'hsetv-goal': put('block', { goal: +v }, S.hid); closeSheet(); render(); return true;
    case 'hset-pause': { const r = rec(id); put('block', { paused: !r.paused }, id); closeSheet(); render(); toast(r.paused ? T('رجعات تخدم ✓') : T('توقفات، السلسلة ما كتحسبش')); return true; }
    case 'hset-del': if (b.dataset.sure) { del(id); closeSheet(); S.tab = 'habits'; render(); toast(T('تحذفات')); } else { b.dataset.sure = 1; b.textContent = T('متأكد؟ ضغط مرة أخرى'); } return true;
    case 'slip': put('slip', { b: id, date: todayISO() }); render(); toast(T('ماشي مشكل، نعاودو من اليوم 🤍')); return true;
    case 'ideas': S.tab = 'ideas'; render(); scrollTo(0, 0); return true;
    case 'icat': S.icat = v; render(); return true;
    case 'iadd': put('block', ideaBlock(S.icat || IDEAS[0].c, +v)); render(); toast(T('تزادت للعادات ديالك ✓')); return true;
    case 'idel': { const C = IDEAS.find(x => x.c === (S.icat || IDEAS[0].c)), nm = T(C.items[+v][1]), r = recs('block').find(x => x.habit && x.ti === nm); if (r) del(r.id); render(); toast(T('تحيدات')); return true; }
    case 'hsort': sortSheet('h'); return true;
    case 'tsort': sortSheet('t'); return true;
    case 'setsort': setSettings(id === 'h' ? { hsort: v } : { tsort: v }); closeSheet(); render(); return true;
    case 'smart': S.smart = S.smart === v ? '' : v; render(); return true;
    case 'tdone': { const r = rec(id); if (r.mode === 'inbox') put('block', { doneAt: r.doneAt ? null : Date.now(), status: r.doneAt ? 'todo' : 'done' }, id);
      else { const did = doneId(r, r.date); if (rec(did)) del(did); else put('done', { b: id, date: r.date, at: Date.now() }, did); } if (navigator.vibrate) navigator.vibrate(10); render(); return true; }
    case 'tstat': { const r = rec(id); put('block', { status: r.status === 'doing' ? 'todo' : 'doing' }, id); render(); return true; }
    case 'calmode': S.cal = v; render(); return true;
    case 'calday': S.date = v; render(); return true;
    case 'opend': S.date = v; S.tab = 'today'; render(); scrollTo(0, 0); return true;
    case 'calnav': { const d = dayOf(S.date); if ((S.cal || 'month') === 'month') { d.setDate(1); d.setMonth(d.getMonth() + +v); S.date = isoDay(d); } else S.date = addDays(S.date, 7 * +v); render(); return true; }
    case 'vmenu': viewMenu(); return true;
    case 'vopt': { const o = viewOpt(); o[v] = !o[v]; setSettings({ view: o }); viewMenu(); render(); return true; }
    case 'vgo': closeSheet(); if (v === 'today') S.tab = 'today'; else { S.tab = 'cal'; S.cal = v; } render(); return true;
    case 'hijrimain': setSettings({ hijriMain: !settings().hijriMain }); viewMenu(); render(); return true;
    case 'msettings': S.tab = 'msettings'; render(); scrollTo(0, 0); return true;
    case 'notifs': toggleNotify(); return true;
    case 'donate': donateSheet(); return true;
    case 'cpy': copyText(v); return true;
    case 'amt': document.querySelectorAll('.amts button').forEach(x => x.classList.toggle('on', x === b)); return true;
    case 'dm': document.querySelectorAll('.dm').forEach(x => x.classList.toggle('on', x === b)); return true;
    case 'motivnext': motivOff++; render(); return true;
    case 'motiv': setSettings({ motiv: settings().motiv === false }); render(); return true;
    case 'arrange': S.arrange = !S.arrange; render(); return true;
    case 'mvapply': if (v) moveBlock(S.mv.id, S.mv.m, v); else { closeSheet(); render(); } return true;
    case 'petme': put('petme', { date: S.date }, 'petme:' + S.date); render(); toast(T('تزادو لنهارك ✓ الله يجازيك')); return true;
    case 'petcarer': choiceSheet(T('شكون كيتكلف بالقطط؟'), [['partner', T('{0} (عادي)', (partner() || {}).name || T('الشريك'))], ['me', T('أنا')], ['both', T('بجوج')]], 'setpetcarer', settings().petCarer || 'partner'); return true;
    case 'setpetcarer': setSettings({ petCarer: v }); closeSheet(); render(); return true;
    case 'friskip': put('friskip', { date: S.date, k: v }, 'friskip:' + S.date + ':' + v); closeSheet(); render(); toast(v === 'lunch' ? T('الغدا ماشي هاد الجمعة ✓') : T('تحيدات غير اليوم')); return true;
    case 'jumuaplan': setSettings({ jumuaPlan: settings().jumuaPlan === false }); render(); return true;
    case 'jumualeave': choiceSheet(T('شحال قبل الجمعة تخرج؟'), [30, 45, 60, 90].map(n => [n, dur(n)]), 'setjleave', +settings().jumuaLeave || 30); return true;
    case 'setjleave': setSettings({ jumuaLeave: +v }); closeSheet(); render(); return true;
    case 'energymax': choiceSheet(T('حد الطاقة ديال النهار'), [[8, '8 · ' + T('نهار خفيف')], [10, '10'], [14, '14 · ' + T('عادي')], [18, '18'], [24, '24 · ' + T('نهار عامر')], [0, T('خبّي الطاقة')]], 'setemax', settings().energy === false ? 0 : (+settings().energyMax || 14)); return true;
    case 'setemax': setSettings(+v ? { energyMax: +v, energy: true } : { energy: false }); closeSheet(); render(); return true;
    case 'wzaltadd': { wzRead(); const n = parseInt(($('wz-alt') || {}).value, 10); if (n > 0 && !WZ.D.alerts.includes(n)) WZ.D.alerts.push(n); drawWz(0); return true; }
    case 'wzsubadd': wzRead(); WZ.D.subs = (WZ.D.subs || []).concat({ t: '', done: false }); drawWz(0); setTimeout(() => { const L = document.querySelectorAll('[data-wzsub]'); if (L.length) L[L.length - 1].focus(); }, 30); return true;
    case 'wzsubdel': wzRead(); WZ.D.subs.splice(+v, 1); drawWz(0); return true;
    case 'debtopen': S.debtOpen = !S.debtOpen; render(); return true;
    case 'noop': return true;
  }
  return false;
}

// ---- motivating Quran verses + authentic hadith, shown in context (can be turned off in settings) ----
// [text, source, context, English meaning, French meaning]
const MOTIV = [
  ['﴿فَإِذَا فَرَغْتَ فَانصَبْ ۝ وَإِلَىٰ رَبِّكَ فَارْغَب﴾', 'الشرح ٧-٨', 'day', 'So when you have finished, work on; and to your Lord turn with longing.', 'Lorsque tu as fini, remets-toi à l’effort ; et vers ton Seigneur, aspire.'],
  ['﴿إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَّوْقُوتًا﴾', 'النساء ١٠٣', 'day', 'Prayer is a duty on the believers at fixed times.', 'La prière est, pour les croyants, une prescription à des temps fixés.'],
  ['«نِعمتان مَغبونٌ فيهما كثيرٌ من الناس: الصحةُ والفراغ»', 'رواه البخاري ٦٤١٢', 'day', 'Two blessings many people waste: health and free time.', 'Deux bienfaits dont beaucoup sont lésés : la santé et le temps libre.'],
  ['«اللهم بارِكْ لأمتي في بُكورِها»', 'رواه أبو داود ٢٦٠٦ والترمذي ١٢١٢ وحسّنه', 'plan', 'O Allah, bless my nation in its early mornings.', 'Ô Allah, bénis ma communauté dans ses débuts de journée.'],
  ['«اغتنِمْ خمسًا قبل خمس: شبابَك قبل هَرَمِك، وصحتَك قبل سَقَمِك، وغِناك قبل فقرِك، وفراغَك قبل شُغلِك، وحياتَك قبل موتِك»', 'رواه الحاكم، وصححه الألباني', 'plan', 'Take advantage of five before five: youth, health, wealth, free time and life.', 'Profite de cinq choses avant cinq : jeunesse, santé, aisance, temps libre et vie.'],
  ['﴿وَسَارِعُوا إِلَىٰ مَغْفِرَةٍ مِّن رَّبِّكُمْ﴾', 'آل عمران ١٣٣', 'plan', 'And hasten towards forgiveness from your Lord.', 'Et hâtez-vous vers le pardon de votre Seigneur.'],
  ['﴿فَاسْتَبِقُوا الْخَيْرَاتِ﴾', 'البقرة ١٤٨', 'plan', 'So race one another in good deeds.', 'Rivalisez donc dans les bonnes œuvres.'],
  ['«أحبُّ الأعمال إلى الله أدومُها وإن قلّ»', 'متفق عليه: البخاري ٦٤٦٤، مسلم ٧٨٣', 'habits', 'The deeds most loved by Allah are the most consistent, even if small.', 'Les œuvres les plus aimées d’Allah sont les plus régulières, même si elles sont peu nombreuses.'],
  ['﴿وَالَّذِينَ جَاهَدُوا فِينَا لَنَهْدِيَنَّهُمْ سُبُلَنَا﴾', 'العنكبوت ٦٩', 'habits', 'Those who strive for Us, We will surely guide them to Our ways.', 'Ceux qui font des efforts pour Nous, Nous les guiderons certes sur Nos sentiers.'],
  ['﴿إِنَّ اللَّهَ لَا يُغَيِّرُ مَا بِقَوْمٍ حَتَّىٰ يُغَيِّرُوا مَا بِأَنفُسِهِمْ﴾', 'الرعد ١١', 'habits', 'Allah does not change the state of a people until they change what is in themselves.', 'Allah ne modifie point l’état d’un peuple tant qu’ils ne modifient pas ce qui est en eux-mêmes.'],
  ['﴿وَاعْبُدْ رَبَّكَ حَتَّىٰ يَأْتِيَكَ الْيَقِينُ﴾', 'الحجر ٩٩', 'habits', 'And worship your Lord until certainty comes to you.', 'Et adore ton Seigneur jusqu’à ce que te vienne la certitude.'],
  ['«سدِّدوا وقارِبوا، واعلموا أن أحبَّ العمل إلى الله أدومُه وإن قلّ»', 'رواه البخاري ٦٤٦٤', 'habits', 'Aim for what is right and stay close to it; the most beloved deed is the most consistent.', 'Visez juste et approchez-vous-en ; l’œuvre la plus aimée est la plus constante.'],
  ['«احرِصْ على ما ينفعُك، واستعِنْ بالله ولا تعجِز»', 'رواه مسلم ٢٦٦٤', 'tasks', 'Be keen on what benefits you, seek Allah’s help and do not give up.', 'Attache-toi à ce qui t’est utile, demande l’aide d’Allah et ne baisse pas les bras.'],
  ['﴿وَقُلِ اعْمَلُوا فَسَيَرَى اللَّهُ عَمَلَكُمْ وَرَسُولُهُ وَالْمُؤْمِنُونَ﴾', 'التوبة ١٠٥', 'tasks', 'Say: Work, for Allah will see your work, and so will His Messenger and the believers.', 'Dis : Œuvrez, car Allah va voir votre œuvre, de même que Son messager et les croyants.'],
  ['﴿فَإِذَا عَزَمْتَ فَتَوَكَّلْ عَلَى اللَّهِ﴾', 'آل عمران ١٥٩', 'tasks', 'Once you have decided, put your trust in Allah.', 'Une fois décidé, place ta confiance en Allah.'],
  ['﴿وَأَن لَّيْسَ لِلْإِنسَانِ إِلَّا مَا سَعَىٰ ۝ وَأَنَّ سَعْيَهُ سَوْفَ يُرَىٰ﴾', 'النجم ٣٩-٤٠', 'tasks', 'Man shall have only what he strives for, and his striving will be seen.', 'L’homme n’obtient que le fruit de ses efforts, et son effort lui sera montré.'],
  ['«إن قامت الساعةُ وفي يدِ أحدِكم فَسيلةٌ، فإن استطاع ألا تقومَ حتى يغرِسَها فليغرِسْها»', 'رواه أحمد والبخاري في الأدب المفرد، وصححه الألباني', 'tasks', 'If the Hour comes while one of you holds a seedling, let him plant it if he can.', 'Si l’Heure arrive alors que l’un de vous tient une jeune pousse, qu’il la plante s’il le peut.'],
  ['«لا تزولُ قدما عبدٍ يوم القيامة حتى يُسأل عن عُمُره فيمَ أفناه»', 'رواه الترمذي ٢٤١٧ وقال: حسن صحيح', 'day', 'No one will move on the Day of Judgment until asked how he spent his life.', 'Nul ne bougera au Jour du Jugement avant d’être interrogé sur sa vie : comment l’a-t-il passée ?'],
  ['﴿إِنَّ مَعَ الْعُسْرِ يُسْرًا﴾', 'الشرح ٦', 'habits', 'Indeed, with hardship comes ease.', 'À côté de la difficulté, il y a certes une facilité.']
];
const SPLASH_IDX = [0, 2, 13];
let motivOff = 0;
function motivPick(ctx) {
  const L = MOTIV.filter(m => m[2] === ctx), doy = Math.floor((dayOf(todayISO()) - new Date(new Date().getFullYear(), 0, 0)) / 864e5);
  return L.length ? L[(doy + motivOff) % L.length] : null;
}
function motivCard(ctx) {
  if (settings().motiv === false) return '';
  const m = motivPick(ctx); if (!m) return '';
  const tr = isFR() ? m[4] : isEN() ? m[3] : '';
  return `<button class="motiv" data-act="motivnext" data-v="${ctx}"><span class="mq">${m[0]}</span>${tr ? `<span class="mt">${esc(tr)}</span>` : ''}<small>${esc(m[1])}</small></button>`;
}


// ---- rearrange mode: drag items on the timeline (only after tapping «رتّب») ----
function arrBar() {
  if (!recs('block').some(b => occurs(b, S.date) && b.mode !== 'allday')) return '';
  return S.arrange ? `<div class="arrbar on"><span>↕ ${T('سحب أي حاجة من الأيقونة ديالها لوقت جديد')}</span><button class="chip on" data-act="arrange">${T('ساليت')}</button></div>`
    : `<div class="arrbar"><button class="chip" data-act="arrange">↕ ${T('رتّب الجدول')}</button></div>`;
}
const DRG = {};
function dragMin(y, skip) {
  const A = [...document.querySelectorAll('.tl [data-m]')].filter(x => x !== skip).map(x => { const r = x.getBoundingClientRect(); return { y: r.top + r.height / 2, m: +x.dataset.m }; }).sort((a, b) => a.y - b.y);
  if (!A.length) return null;
  if (y <= A[0].y) return A[0].m - (A[0].y - y) / 2;
  for (let i = 1; i < A.length; i++) if (y <= A[i].y) { const a = A[i - 1], b = A[i], f = (y - a.y) / Math.max(1, b.y - a.y); return a.m + f * (b.m - a.m); }
  const L = A[A.length - 1]; return L.m + (y - L.y) / 2;
}
function dragStart(row, y, pid, el) {
  try { el.setPointerCapture(pid); } catch (x) { }
  Object.assign(DRG, { row, id: row.dataset.drag, y0: y, m0: +row.dataset.m, m: +row.dataset.m, on: true, moved: false });
  row.classList.add('dragging'); if (navigator.vibrate) navigator.vibrate(12);
}
// tap = edit; hold ~0.45s on an item = drag it (or drag right away in «رتّب» mode)
document.addEventListener('pointerdown', e => {
  const row = e.target.closest('.tl .row[data-drag]'); if (!row || e.button > 0) return;
  if (S.arrange && e.target.closest('.cap')) { e.preventDefault(); dragStart(row, e.clientY, e.pointerId, e.target.closest('.cap')); return; }
  const x0 = e.clientX, y0 = e.clientY, el = e.target;
  clearTimeout(DRG.hold); DRG.cancel = () => { clearTimeout(DRG.hold); document.removeEventListener('pointermove', mv); };
  const mv = ev => { if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) DRG.cancel(); };
  document.addEventListener('pointermove', mv);
  DRG.hold = setTimeout(() => { document.removeEventListener('pointermove', mv); DRG.suppress = true; dragStart(row, y0, e.pointerId, el); }, 450);
});
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { if (!DRG.on && DRG.cancel) DRG.cancel(); if (DRG.suppress) setTimeout(() => { DRG.suppress = false; }, 60); }));
document.addEventListener('touchmove', e => { if (DRG.on) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('.tl .row')) e.preventDefault(); });
document.addEventListener('click', e => { if (DRG.suppress) { DRG.suppress = false; e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('pointermove', e => {
  if (!DRG.on) return; const dy = e.clientY - DRG.y0; DRG.row.style.transform = `translateY(${dy}px)`;
  let m = dragMin(e.clientY, DRG.row); if (m == null) return; m = clamp(Math.round(m / 5) * 5, 0, 1435); DRG.m = m;
  const t = DRG.row.querySelector('.t'); if (t) t.textContent = fm(m);
  const tm = DRG.row.querySelector('.tm'); const b = rec(DRG.id); if (tm && b) tm.textContent = fm(m) + (b.d ? ' – ' + fm(m + b.d) : '');
  const r = DRG.row.getBoundingClientRect(); if (r.bottom > innerHeight - 90) scrollBy(0, 8); else if (r.top < 60) scrollBy(0, -8);
});
['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => {
  if (!DRG.on) return; DRG.on = false; const { row, id, m, m0 } = DRG; row.classList.remove('dragging'); row.style.transform = '';
  if (Math.abs(m - m0) < 5) { render(); return; }
  const b = rec(id); if (!b) return render();
  if (b.rep && b.rep !== 'once') { S.mv = { id, m }; sheet(`<h3>${T('نبدلها لـ {0}', fm(m))}</h3><div class="muted" style="margin-bottom:10px">${ie(b.e)} ${esc(b.ti)}</div>
    <button class="opt" data-act="mvapply" data-v="day"><span><b>${T('غير اليوم')}</b><small>${T('المرات الأخرى بحالهم')}</small></span></button>
    <button class="opt" data-act="mvapply" data-v="all"><span><b>${T('كل المرات')}</b><small>${T('{0} كل مرة', esc(relText(Object.assign({}, b, anchorFor(b, m, S.date)), S.date)))}</small></span></button>
    <button class="ghost" data-act="mvapply" data-v="">${T('إلغاء')}</button>`); render(); return; }
  moveBlock(id, m, 'all');
}));
function anchorFor(b, m, date) {
  if (b.mode !== 'prayer') return { mode: 'time', at: m };
  const pt = prayerTimes(date), before = [...PRAYERS].reverse().find(p => pt[p.id] <= m);
  return before ? { mode: 'prayer', a: before.id, side: 'after', o: m - pt[before.id] } : { mode: 'prayer', a: 'fajr', side: 'before', o: pt.fajr - m };
}
function moveBlock(id, m, how) {
  const b = rec(id); if (!b) return;
  if (how === 'day') { const mv = Object.assign({}, b.moves || {}); mv[S.date] = m; put('block', { moves: mv }, id); }
  else { const mv = Object.assign({}, b.moves || {}); delete mv[S.date]; put('block', Object.assign(anchorFor(b, m, S.date), { moves: mv }, b.rep === 'once' || !b.rep ? { date: S.date } : {}), id); }
  closeSheet(); render(); scheduleAlerts(); toast(T('تحطات فـ {0} ✓', fm(m)));
  if (how !== 'day') checkConflict(id);
}


// ---- «debts today» card, read from the دين app (same account, table kunnash_records) ----
const DEBTS = { list: [], people: {}, ok: false };
async function loadDebts() {
  if (!sb || !S.user || settings().debts === false) return;
  try {
    const { data, error } = await sb.from('kunnash_records').select('id,type,data,deleted').in('type', ['debt', 'person']).eq('deleted', false);
    if (error) throw error;
    DEBTS.people = {}; DEBTS.list = [];
    (data || []).forEach(r => { if (r.type === 'person') DEBTS.people[r.id] = r.data || {}; else if (r.data && !r.data.archived) DEBTS.list.push(Object.assign({ id: r.id }, r.data)); });
    DEBTS.ok = true; render();
  } catch (e) { DEBTS.ok = false; }
}
const dPaid = d => (d.pays || []).reduce((a, p) => a + Number(p.a || 0), 0);
const dLeft = d => Math.max(0, Number(d.amount) - dPaid(d));
const dAddM = (iso, n) => { const d = dayOf(iso), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return isoDay(d); };
function dNext(d) {
  const r = dLeft(d); if (r <= 0) return null;
  if (d.inst > 0) { let dt = dAddM(d.date, Math.floor(dPaid(d) / d.inst) + 1); if (d.due && dt > d.due) dt = d.due; return { date: dt, amount: Math.min(d.inst, r) }; }
  return d.due ? { date: d.due, amount: r } : null;
}
function debtsCard() {
  if (!DEBTS.ok || settings().debts === false || S.date !== todayISO()) return '';
  const t = todayISO(), lim = addDays(t, 3);
  const L = DEBTS.list.map(d => ({ d, n: dNext(d) })).filter(x => x.n && x.n.date <= lim).sort((a, b) => a.n.date.localeCompare(b.n.date)).slice(0, 5);
  if (!L.length) return '';
  const fmtA = v => Number(v).toLocaleString(locale(), { maximumFractionDigits: 2 });
  const when = dt => dt < t ? T('فات {0} نهار', Math.round((dayOf(t) - dayOf(dt)) / 864e5)) : dt === t ? T('اليوم') : dt === addDays(t, 1) ? T('غدا') : esc(dayOf(dt).toLocaleDateString(locale(), { weekday: 'short' }));
  const late = L.filter(x => x.n.date < t).length;
  if (!S.debtOpen) return `<button class="debts mini" data-act="debtopen"><b>📒 ${T('ديون قريبة')}</b><span class="dcnt ${late ? 'late' : ''}">${L.length}</span><small>${late ? T('{0} فاتو الوقت', late) : T('ضغط تشوف')}</small><span class="sch">⌄</span></button>`;
  return `<div class="debts"><button class="dh" data-act="debtopen" style="width:100%"><b>📒 ${T('ديون قريبة')}</b><small>⌃</small></button>
    ${L.map(({ d, n }) => { const nm = (DEBTS.people[d.personId] || {}).name || '—', out = d.dir === 'out';
      return `<a class="drow ${n.date < t ? 'late' : ''}" href="${esc((CFG.APPS || {}).dayn || '#')}" target="_blank" rel="noopener"><span class="dd ${out ? 'out' : 'in'}">${out ? '↑' : '↓'}</span><span class="dn"><b>${esc(nm)}</b><small>${out ? T('خاصك تخلص') : T('خاصك تقبض')} · ${when(n.date)}</small></span><span class="da">${fmtA(n.amount)} <small>${esc(d.cur || 'MAD')}</small></span></a>`; }).join('')}
    <a class="dopen" href="${esc((CFG.APPS || {}).dayn || '#')}" target="_blank" rel="noopener">${T('حل تطبيق دين')} ‹</a></div>`;
}


// pet care from حب: normally assigned to the partner (Imane). Shown as hers, with an offer to do it yourself today.
function petCard() {
  if (!LOVE.ok || !(settings().link || {}).pets || !(LOVE.petsOther || []).length) return '';
  const p = partner(), pn = p ? p.name : T('الشريك'), L = LOVE.petsOther, done = L.filter(x => x.did).length;
  return `<div class="petc"><div class="ph"><b>🐾 ${T('القطط اليوم')}</b><small>${T('مكلفة بها {0}', esc(pn))} · ${done}/${L.length}</small></div>
    <div class="pchips">${L.map(x => `<span class="${x.did ? 'ok' : ''}">${ie(x.e)} ${esc(T(x.nm))}${lv('pet').length > 1 ? ' · ' + esc(x.pet.data.name) : ''}${x.did ? ' ✓' : ''}</span>`).join('')}</div>
    ${S.date >= todayISO() && done < L.length ? `<button class="chip" data-act="petme">${T('نديرها أنا اليوم')} 💪</button>` : ''}</div>`;
}


// ---- Jumu'a: a different day (rest after sunrise, ghusl, leave early, family lunch, back by Asr, free time) ----
function jumuaBlocks(date) {
  const pt = prayerTimes(date), lv = +settings().jumuaLeave || 30, out = [];
  const napS = pt.sunrise + 20, napE = Math.min(napS + 150, pt.dhuhr - lv - 50);
  const add = (k, o) => { if (!rec('friskip:' + date + ':' + k)) out.push(Object.assign({ id: 'isl-fri-' + k + ':' + date, isl: true, fri: k, c: 'teal' }, o)); };
  if (napE - napS >= 30) add('nap', { ti: T('راحة بعد الشروق'), e: '😴', c: 'indigo', mode: 'time', at: napS, d: napE - napS });
  add('ghusl', { ti: T('غسل الجمعة، اللباس النقي و الطيب'), e: '🚿', mode: 'prayer', side: 'before', a: 'dhuhr', o: lv + 40, d: 30 });
  add('leave', { ti: T('خرج للجامع بكري'), e: '🕌', c: 'mint', mode: 'prayer', side: 'before', a: 'dhuhr', o: lv, d: lv });
  add('lunch', { ti: T('غدا الجمعة مع العائلة'), e: '🍲', c: 'sun', mode: 'prayer', side: 'after', a: 'dhuhr', o: 60, d: 90 });
  add('back', { ti: T('رجع للدار قبل العصر'), e: '🏠', c: 'slate', mode: 'prayer', side: 'before', a: 'asr', o: 20, d: 10 });
  const fs = pt.asr + 30, fe = pt.maghrib - 70;
  if (fe - fs >= 30) add('free', { ti: T('وقت حر'), e: '🌿', c: 'lime', mode: 'time', at: fs, d: fe - fs });
  return out;
}


// wizard helpers: alerts (start, end, suggested, + custom) and details (subtasks, link, phone)
function sugAlert(D) { if (WZ.k === 'event') return D.mode === 'allday' ? 1440 : (/طبيب|موعد|doctor|rdv/i.test(D.ti) ? 120 : 60); if (isDhikr(D) || (+D.d || 0) <= 5) return 5; return 10; }
function wzAlerts(D) {
  const sg = sugAlert(D), base = [[0, T('فالبداية')], [-1, T('فالنهاية')], [sg, T('{0} قبل', dur(sg)) + ' · ' + T('مقترح')]];
  if (WZ.k === 'event' && sg !== 1440) base.push([1440, T('نهار قبل')]);
  const extra = D.alerts.filter(v => !base.some(x => x[0] === v)).map(v => [v, T('{0} قبل', dur(v))]);
  return `<div class="chips">${base.concat(extra).map(([v, l]) => `<button class="chip ${D.alerts.includes(v) ? 'on' : ''}" data-act="wzalert" data-v="${v}">🔔 ${l}</button>`).join('')}
    <span class="altadd"><input id="wz-alt" class="inp" inputmode="numeric" placeholder="${T('دقايق')}"><button class="chip" data-act="wzaltadd">+ ${T('زيد تنبيه')}</button></span></div>`;
}
function wzDetails(D, ev) {
  return `<div class="flabel" style="margin-top:14px">☑ ${T('مهام صغار')}</div><div class="subs">${(D.subs || []).map((x, i) => `<div class="subt" style="grid-template-columns:1fr 30px"><input class="inp" data-wzsub="${i}" value="${esc(x.t)}"><button class="x" data-act="wzsubdel" data-v="${i}">×</button></div>`).join('')}<button class="chip" data-act="wzsubadd" style="align-self:flex-start">+ ${T('زيد مهمة صغيرة')}</button></div>
    <div style="display:flex;gap:8px;margin-top:10px"><div class="field" style="flex:1"><div class="flabel">🔗 ${T('رابط')}</div><input class="inp" id="wz-link" value="${esc(D.link || '')}" dir="ltr" inputmode="url"></div>
    <div class="field" style="flex:1"><div class="flabel">📞 ${T('رقم الهاتف')}</div><input class="inp" id="wz-phone" value="${esc(D.phone || '')}" dir="ltr" inputmode="tel"></div></div>`;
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
  if (id === 'icown' && e.target.value.trim()) { D.e = e.target.value.trim(); D.eAuto = false; $('icscrim').remove(); if (S.icFor === 'wz') { S.icFor = null; drawWz(0); } else drawEditor(); return; }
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
  const ic = t.closest('[data-icon]'); if (ic) { S.ed.e = ic.dataset.icon; S.ed.eAuto = false; S.icq = ''; const isc = $('icscrim'); if (isc) isc.remove(); if (S.icFor === 'wz') { S.icFor = null; WZ.D.e = ic.dataset.icon; drawWz(0); } else drawEditor(); return; }
  const ed = t.closest('[data-ed]');
  if (ed && S.ed) { let v = ed.dataset.v; const k = ed.dataset.ed; if (['o', 'd', 'en', 'goal'].includes(k)) v = +v; S.ed[k] = v;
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
  if (v2act(a, id, v, b, t)) return;
  if (a === 'scrim') { if (t === b) { closeSheet(); S.icFor = null; } return; }
  if (a === 'icclose') { if (t === b) b.remove(); return; }
  if (a === 'close') { closeSheet(); return; }
  if (a === 'tab') { S.tab = v; render(); scrollTo(0, 0); if (v === 'today') scrollToNow(); return; }
  if (a === 'pickday') { S.date = v; render(); return; }
  if (a === 'week') { S.date = addDays(S.date, +v); render(); return; }
  if (a === 'gotoday') { S.date = todayISO(); render(); scrollToNow(); return; }
  if (a === 'pray') { praySheet(id); return; }
  if (a === 'setpray') { if (v && prayLocked(S.date, id)) { closeSheet(); toast(T('مازال ما دخلش الوقت')); return; } if (v) put('pray', { st: v, date: S.date, p: id }, `pray:${S.date}:${id}`); else del(`pray:${S.date}:${id}`); closeSheet(); render(); if (v && v !== 'missed') toast(T('تقبل الله')); return; }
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
  if (a === 'debts') { setSettings({ debts: settings().debts === false }); render(); if (settings().debts !== false) loadDebts(); return; }
  if (a === 'jumua') { setSettings({ jumua: settings().jumua === false }); render(); return; }
  if (a === 'notify') { toggleNotify(); return; }
  if (a === 'prayalert') { choiceSheet(T('تنبيه الصلاة'), [[-1, T('بلا')], [0, T('فالوقت')], [5, T('{0} قبل', dur(5))], [10, T('{0} قبل', dur(10))], [15, T('{0} قبل', dur(15))], [30, T('{0} قبل', dur(30))]], 'setprayalert', settings().prayAlert); return; }
  if (a === 'setprayalert') { setSettings({ prayAlert: +v }); closeSheet(); render(); scheduleAlerts(); return; }
  if (a === 'lang') { choiceSheet(T('اللغة'), LANG_LIST, 'setlang', LANG); return; }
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
  el.innerHTML = `<div class="focus-in"><div class="muted">${T('Focus')}</div><div class="fring" style="--p:${(p * 100).toFixed(1)}"><div><div style="font-size:44px">${ie(b.e)}</div><b>${pad(Math.floor(s / 60))}:${pad(s % 60)}</b></div></div>
    <h2>${esc(b.ti)}</h2>${b.notes ? `<div class="muted" style="white-space:pre-wrap">${esc(b.notes)}</div>` : ''}
    <div class="focus-btns"><button class="ghost" data-act="focuspause">${FOC.paused ? '▶ ' + T('كمّل') : '⏸ ' + T('وقف شوية')}</button><button class="primary" data-act="focusend" data-v="done">✓ ${T('ساليت')}</button><button class="ghost" data-act="focusend" data-v="">${T('خرج')}</button></div></div>`;
  if (FOC.left <= 0 && !FOC.paused) { clearInterval(FOC.t); notifyNow(`${eTxt(b.e)}${b.ti}`, T('سالا الوقت ✓')); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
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
  setSettings({ notify: true }); await pushSubscribe(); render(); scheduleAlerts(); notifyNow(T('ميقات'), T('التنبيهات خدامة ✓'));
}
async function notifyNow(title, body, key) {
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: key || title + body, lang: isFR() ? 'fr' : isEN() ? 'en' : 'ar', dir: isEN() ? 'ltr' : 'rtl' }); else new Notification(title, { body }); } catch (e) { }
}
function alertList(date) {
  const st = settings(), list = [], { ev } = dayEvents(date);
  ev.forEach(e => {
    if (e.k === 'gate' && st.prayAlert !== -1) list.push([e.m - (st.prayAlert || 0), st.prayAlert ? T('{0} بعد {1}', pName(e.p.id, date), dur(st.prayAlert)) : T('حان وقت {0}', pName(e.p.id, date)), fm(e.m), 'p:' + date + ':' + e.p.id]);
    if (e.k === 'item' && !e.b.love && !e.done) (e.b.alerts || []).forEach(a => list.push([a === -1 ? e.m + e.b.d : e.m - a, `${eTxt(e.b.e)}${e.b.ti}`, a === -1 ? T('سالات دابا') : a ? T('كتبدا بعد {0}', dur(a)) : T('دابا · {0}', dur(e.b.d)), 'b:' + e.b.id + ':' + date + ':' + a]));
  });
  return list;
}
function scheduleAlerts() {
  alertTimers.forEach(clearTimeout); alertTimers = [];
  const st = settings(); if (!st.notify || !('Notification' in window) || Notification.permission !== 'granted') { pushPlan([]); return; }
  const t = todayISO(), now = Date.now(), base = dayOf(t).getTime();
  alertList(t).forEach(([m, title, body, key]) => { const at = base + m * 60000 - now; if (at > 0 && at < 864e5) alertTimers.push(setTimeout(() => notifyNow(title, body, key), at)); });
  clearTimeout(pushT); pushT = setTimeout(() => {
    const rows = [];
    for (let i = 0; i < 7; i++) { const d = addDays(t, i), b0 = dayOf(d).getTime(); alertList(d).forEach(([m, title, body, key]) => { const at = b0 + m * 60000; if (at > now) rows.push({ key, at, title, body, open: './' }); }); }
    pushPlan(rows.sort((a, b) => a.at - b.at).slice(0, 400));
  }, 1500);
}
// ---- Web Push (shared server for all apps, owned by the security/notifications work): subscription + 7-day alert plan ----
let pushT = null;
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
async function pushSubscribe() {
  try {
    if (!sb || !S.user || !CFG.VAPID_PUBLIC_KEY || !('PushManager' in window) || Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(CFG.VAPID_PUBLIC_KEY) });
    await sb.from('push_subs').upsert({ endpoint: sub.endpoint, user_id: S.user.id, sub: sub.toJSON(), app: 'miqat', seen_at: new Date().toISOString() }, { onConflict: 'endpoint' });
    S.pushOn = true; return true;
  } catch (e) { S.pushOn = false; return false; }
}
async function pushPlan(rows) {
  if (!sb || !S.user) return;
  try { await sb.rpc('push_plan', { p_app: 'miqat', p_rows: rows }); } catch (e) { }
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
      sync().then(loadLove).then(loadDebts).then(() => { if (settings().notify) pushSubscribe().then(scheduleAlerts); });
    }
    render();
  });
  const errp = new URLSearchParams(location.hash.slice(1)).get('error_description') || new URLSearchParams(location.search).get('error_description');
  if (errp) setTimeout(() => toast(errp), 400);
  window.addEventListener('online', scheduleSync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sync(); loadLove(); loadDebts(); render(); scheduleAlerts(); } });
}

// ---------- boot ----------
applyLang(); applyTheme();
if (settings().theme === 'auto') matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
if (!DB.meta.adhkar1) { recs('block').filter(b => isDhikr(b) && +b.d === 15).forEach(b => put('block', { d: 1 }, b.id)); DB.meta.adhkar1 = true; save(); }
render(); scrollToNow();
{ const go = new URLSearchParams(location.search).get('go'); if (go && DB.meta.onboarded) { history.replaceState(null, '', location.pathname); if (go === 'plan' || go === 'habits' || go === 'tasks') { S.tab = go; render(); } else if (go === 'task' || go === 'habit' || go === 'event') setTimeout(() => startWizard(go), 300); } }
initCloud(); scheduleAlerts();
setInterval(() => { if (!sheetOpen() && S.tab === 'today' && document.visibilityState === 'visible') render(); }, 60000);
let lastDay = todayISO();
setInterval(() => { const t = todayISO(); if (t !== lastDay) { if (S.date === lastDay) S.date = t; lastDay = t; render(); scheduleAlerts(); } }, 30000);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
$('fab').addEventListener('click', () => { if (S.tab === 'tasks') startWizard('task'); else if (S.tab === 'habits' || S.tab === 'habit') startWizard('habit'); else addChooser(); });
document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
// ---- Title autocomplete from past entries (Mouad: type "Ba" → suggest "baba" etc.) ----
const AC_IDS = { 'wz-ti': 1, 'qt-ti': 1, 'ed-ti': 1 };
function acPast() {
  const seen = new Map();
  recs('block').sort((a, b) => String(b.u || b.date || '').localeCompare(String(a.u || a.date || ''))).forEach(b => { const k = (b.ti || '').trim(); if (k && !seen.has(k.toLowerCase())) seen.set(k.toLowerCase(), b); });
  return [...seen.values()];
}
// Latin Darija ("ba", "3abd", "7mad", "chri") and Arabic both reduce to one Arabic consonant skeleton, so "ba" finds "بابا".
const AC_DI = [['kh', 'خ'], ['gh', 'غ'], ['ch', 'ش'], ['sh', 'ش'], ['th', 'ث'], ['dj', 'ج'], ['ou', 'و']];
const AC_1 = { b: 'ب', p: 'ب', t: 'ت', j: 'ج', '7': 'ح', '5': 'خ', d: 'د', r: 'ر', z: 'ز', s: 'س', c: 'ك', '9': 'ق', q: 'ق', '3': 'ع', f: 'ف', v: 'ف', k: 'ك', g: 'ك', l: 'ل', m: 'م', n: 'ن', h: 'ه', '8': 'ه', w: 'و', y: 'ي', x: 'كس', '2': 'ء' };
function acSkel(str) {
  let x = String(str || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064B-\u0652\u0670]/g, '');
  AC_DI.forEach(([a, b]) => { x = x.split(a).join(b); });
  x = x.replace(/[a-z0-9]/g, ch => AC_1[ch] != null ? AC_1[ch] : '');
  return x.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ڭگ]/g, 'ك').replace(/ى/g, 'ي').replace(/[اويء\sـ'’-]/g, '');
}
function acHide() { const x = document.getElementById('acl'); if (x) x.remove(); }
function acShow(inp) {
  const q = (inp.value || '').trim().toLowerCase(); if (q.length < 1) return acHide();
  const qs = acSkel(q);
  const L = acPast().filter(b => { const t = b.ti.toLowerCase(); if (t === q) return false; if (t.startsWith(q) || t.includes(' ' + q) || (q.length > 1 && t.includes(q))) return true; return !!qs && t.split(/\s+/).some((w, i, a) => { const k = acSkel(a.slice(i).join(' ')); return k.startsWith(qs) || (k[0] === 'ل' && k.slice(1).startsWith(qs)); }); })
    .sort((a, b) => (b.ti.toLowerCase().startsWith(q) ? 1 : 0) - (a.ti.toLowerCase().startsWith(q) ? 1 : 0)).slice(0, 5);
  if (!L.length) return acHide();
  let box = document.getElementById('acl'); if (!box) { box = document.createElement('div'); box.id = 'acl'; box.className = 'acl'; document.body.appendChild(box); }
  const r = inp.getBoundingClientRect(); box.style.top = (r.bottom + 4) + 'px'; box.style.left = Math.max(8, r.left) + 'px'; box.style.width = Math.min(window.innerWidth - 16, Math.max(220, r.width)) + 'px';
  box.dataset.for = inp.id;
  box.innerHTML = `<small>${T('كتبتيها قبل')}</small>` + L.map(b => `<button type="button" data-acid="${b.id}"><span class="aci" style="--cc:${col(b.c)}">${ie(b.e || guessIcon(b.ti) || '•')}</span><b>${esc(b.ti)}</b><small>${esc(b.habit ? T('عادة') : b.mode === 'prayer' ? relText(b, todayISO()) : '')}</small></button>`).join('');
}
document.addEventListener('input', e => { if (AC_IDS[e.target.id]) acShow(e.target); });
document.addEventListener('focusout', e => { if (AC_IDS[e.target.id]) setTimeout(() => { const a = document.activeElement; if (!a || !AC_IDS[a.id]) acHide(); }, 150); });
document.addEventListener('pointerdown', e => {
  const btn = e.target.closest && e.target.closest('#acl [data-acid]'); if (!btn) { if (!(e.target.closest && e.target.closest('#acl'))) acHide(); return; }
  e.preventDefault(); e.stopPropagation();
  const b = rec(btn.dataset.acid), forId = document.getElementById('acl').dataset.for; acHide(); if (!b) return;
  const D = forId === 'ed-ti' ? S.ed : WZ.D; if (D) { D.ti = b.ti; if (b.e) D.e = b.e; if (b.c) D.c = b.c; if (b.d && forId !== 'qt-ti') D.d = b.d; }
  if (forId === 'ed-ti') { drawEditor(); } else if (forId === 'wz-ti') { drawWz(0); } else { const i = document.getElementById('qt-ti'); if (i) i.value = b.ti; }
  setTimeout(() => { const i = document.getElementById(forId); if (i) { i.focus(); try { i.setSelectionRange(i.value.length, i.value.length); } catch (x) { } } }, 30);
}, true);
window.MIQAT = { DB, S, render };
})();

