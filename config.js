// Same Supabase project as "Your Love", so one Google account works in both apps and shared couple items show up here.
// The anon key is public by design: Row Level Security only lets each user see their own rows.
window.MIQAT_CONFIG = {
  SUPABASE_URL: "https://ypdnhlezyyjcdmtkgera.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlwZG5obGV6eXlqY2RtdGtnZXJhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5OTg2NzQsImV4cCI6MjExMTU3NDY3NH0.SLxoZm7LOLjrq-EIy7Qs8ac2REBgnGM55uT6opQJRSA",
  // Donation details shown in Settings (same window in ميقات, دين and حب). Bank first, Cash Plus second, PayPal hidden under "other ways".
  VAPID_PUBLIC_KEY: "BCJB7CHzvyzo_t9k0MomRXIMjqog3lsYnabasNuVTOV64YHqRo5dG-wnKp2FUOn41clpWHJvRAs0M0uC5DtLg1Y",
  DONATE: { bank: "CIH Bank", rib: "230590243919721101540043", cihAccount: "2439197211015400", cashplus: "0631519475", paypal: "Mouadbahiri0@gmail.com" },
  APPS: { dayn: "https://mouadb10.github.io/kunnash/", hob: "https://mouadb10.github.io/New-one/" }
};
