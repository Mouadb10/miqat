# ميقات (Miqat): planner مبني على أوقات الصلاة

PWA بلا build: الملفات فـ root (index.html, styles.css, app.js, prayer.js, i18n.js, config.js, sw.js).
- أوقات الصلاة كتحسب فالتلفون بلا أنترنت (`prayer.js`، طريقة وزارة الأوقاف: الفجر 19°، العشاء 17°، +5د للظهر و المغرب) + تعديل الدقايق من الإعدادات.
- كلشي كيتحفظ فالتلفون (localStorage)، و ملي كتدخل بـ Google كيتزامن مع Supabase (جدول `planner_records`).
- نفس مشروع Supabase ديال Your Love، باش الحساب واحد و المهام المشتركة/القطط/الخرجة/الجلسة/المناسبات يبانو فالنهار.

## باش يخدم الحساب و الربط (مرة وحدة)
1. Supabase (مشروع Your Love) → SQL Editor → New query → لصق `supabase/schema.sql` → Run.
2. Supabase → Authentication → URL Configuration → Redirect URLs → زيد رابط ميقات (`https://mouadb10.github.io/miqat/**`).
3. ملي كتطلق نسخة جديدة: بدل `VERSION` فـ `sw.js`.

## من بعد (نسخة المتجر)
Capacitor ولا Expo: تنبيهات حقيقية حتى و التطبيق مسدود، widget، ربط مع Google Calendar.
