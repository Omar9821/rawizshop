import express from 'express';
import serverless from 'serverless-http';
import crypto from 'node:crypto';
import { getStore, connectLambda } from '@netlify/blobs';
import seed from '../../data/products.json';
import wilayaMap from '../../data/shipping.json';

const E = process.env;
const WILAYAS = Object.keys(wilayaMap);
const PIXEL = E.META_PIXEL_ID || '820031354121032';
const NAME = E.STORE_NAME || 'Rawizshop';
const STATUSES = ['جديد', 'مؤكد', 'ملغى', 'مكتمل'];

/* ---------- storage (Netlify Blobs; in-memory for local tests) ---------- */
const mem = new Map();
const memStore = {
  async get(k, o) { const v = mem.get(k); if (v === undefined) return null; return o?.type === 'json' ? JSON.parse(v) : v; },
  async set(k, v) { mem.set(k, v); },
  async delete(k) { mem.delete(k); },
  async list(o) { return { blobs: [...mem.keys()].filter(k => k.startsWith(o?.prefix || '')).map(key => ({ key })) }; },
};
const store = () => (E.LOCAL_STORE ? memStore : getStore({ name: 'rawizshop' }));
const getJ = k => store().get(k, { type: 'json' });
const setJ = (k, v) => store().set(k, JSON.stringify(v));
const allProducts = async () => (await getJ('products')) || seed;
const totalFor = (p, n) => (p.bundle2 > 0 ? Math.floor(n / 2) * p.bundle2 + (n % 2) * p.price : p.price * n);
const liveProducts = async () => (await allProducts()).filter(p => p.visible && p.available && !/مصعد/.test(p.name));

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const sha = v => crypto.createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex');
const normPhone = v => { const x = String(v ?? '').replace(/[\s.\-()]/g, ''); return /^\+?\d{10,15}$/.test(x) ? x : ''; };
const money = n => `${Number(n).toLocaleString('en-US')} دج`;
const clientIp = req => req.headers['x-nf-client-connection-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local';
const baseUrl = req => E.SITE_URL || `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

const hits = new Map();
const limit = max => (req, res, next) => {
  const k = clientIp(req) + req.path, now = Date.now();
  const a = (hits.get(k) || []).filter(t => now - t < 600000);
  if (a.length >= max) return res.status(429).json({ error: 'محاولات كثيرة، أعد المحاولة بعد قليل.' });
  a.push(now); hits.set(k, a); next();
};

/* ---------- Meta Conversions API ---------- */
async function capi(req, name, eventId, p, qty, userExtra = {}) {
  if (!E.META_ACCESS_TOKEN) { console.log('CAPI skipped: no META_ACCESS_TOKEN', name, eventId); return null; }
  const cookie = n => (req.headers.cookie || '').match(new RegExp(`(?:^|; )${n}=([^;]+)`))?.[1];
  const body = {
    data: [{
      event_name: name, event_time: Math.floor(Date.now() / 1000), event_id: eventId, action_source: 'website',
      event_source_url: req.headers.referer,
      user_data: { client_ip_address: clientIp(req), client_user_agent: req.headers['user-agent'], fbp: cookie('_fbp'), fbc: cookie('_fbc'), ...userExtra },
      custom_data: { currency: 'DZD', value: totalFor(p, qty), content_type: 'product', content_ids: [p.sku], contents: [{ id: p.sku, quantity: qty, item_price: p.price }] },
    }],
    ...(E.META_TEST_EVENT_CODE && { test_event_code: E.META_TEST_EVENT_CODE }),
  };
  const ver = E.META_API_VERSION ? `/${E.META_API_VERSION}` : '';
  try {
    const r = await fetch(`${E.META_GRAPH_URL || 'https://graph.facebook.com'}${ver}/${PIXEL}/events?access_token=${E.META_ACCESS_TOKEN}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000),
    });
    const t = await r.text();
    console.log('CAPI', name, eventId, r.status, t.slice(0, 300));
    return r.status;
  } catch (e) { console.error('CAPI error', name, eventId, e.message); return null; }
}

/* ---------- Google Sheets (Apps Script web app) ---------- */
async function sheetCall(payload, attempts = 2) {
  if (!E.SHEETS_WEBAPP_URL) return false;
  for (let i = 1; i <= attempts; i++) {
    try {
      const r = await fetch(E.SHEETS_WEBAPP_URL, { method: 'POST', body: JSON.stringify({ secret: E.SHEETS_SECRET, ...payload }), signal: AbortSignal.timeout(5000) });
      if ((await r.json()).ok) return true;
    } catch (e) { console.error('Sheets attempt', i, e.message); }
  }
  return false;
}
const pushOrder = async o => {
  const ok = await sheetCall({ order: { ...o, product: o.productName, sku: o.sku } });
  if (ok !== o.synced) { o.synced = ok; await setJ('order:' + o.orderId, o); }
  return ok;
};

/* ---------- HTML ---------- */
async function settings() { return (await getJ('settings')) || {}; }
function page(req, st, { title, desc, img, path = req.path, noindex = false, body, data = {} }) {
  const base = baseUrl(req), url = base + path;
  const image = img ? (img.startsWith('http') ? img : base + img) : '';
  const phone = st.phone ? `<a href="tel:${esc(st.phone)}">${esc(st.phone)}</a>` : '';
  const wa = st.whatsapp ? `<a href="https://wa.me/${esc(String(st.whatsapp).replace(/\D/g, ''))}">واتساب</a>` : '';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b2a3f"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap">
<title>${esc(title)}</title><meta name="description" content="${esc(desc || '')}"><link rel="canonical" href="${esc(url)}">${noindex ? '<meta name="robots" content="noindex">' : ''}
<meta property="og:type" content="${path.startsWith('/products/') ? 'product' : 'website'}"><meta property="og:site_name" content="${esc(NAME)}"><meta property="og:locale" content="ar_DZ"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc || '')}"><meta property="og:url" content="${esc(url)}">${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(image)}">` : ''}
<link rel="stylesheet" href="/style.css"></head><body><header><div class="hd"><a class="logo" href="/"><i>R</i>${esc(NAME)}</a><small>الدفع عند الاستلام · توصيل لكل الولايات</small></div></header><main>${body}</main>
<footer><p>التوصيل لكل الولايات · الدفع عند الاستلام</p>${phone || wa ? `<p>للتواصل: ${[phone, wa].filter(Boolean).join(' · ')}</p>` : ''}${st.deliveryPolicy ? `<details><summary>سياسة التوصيل</summary><p>${esc(st.deliveryPolicy)}</p></details>` : ''}${st.exchangePolicy ? `<details><summary>سياسة الاستبدال</summary><p>${esc(st.exchangePolicy)}</p></details>` : ''}</footer>
<script>window.PAGE=${JSON.stringify({ pixel: PIXEL, ...data }).replace(/</g, '\\u003c')}</script><script src="/app.js" defer></script></body></html>`;
}
const IC={cod:'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/></svg>',truck:'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6h13v10H1zM14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',phone:'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>'};
const pic = (p, i = 0) => p.images?.[i] ? `<img src="${esc(p.images[i])}" alt="${esc(p.name)}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>` : (i ? '' : '<div class="noimg">الصورة قريباً</div>');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => { // serverless-http hands the body over as a Buffer/string; parse it ourselves
  const raw = req.body;
  if (Buffer.isBuffer(raw) || typeof raw === 'string') {
    const txt = raw.toString('utf8');
    try { req.body = /json/.test(req.headers['content-type'] || '') && txt ? JSON.parse(txt) : Object.fromEntries(new URLSearchParams(txt)); }
    catch { return res.status(400).json({ error: 'طلب غير صالح.' }); }
  }
  next();
});
let purged = false;
app.use(async (req, res, next) => { // one-time removal of two test orders requested by the owner
  if (!purged) { purged = true; try { for (const k of ['order:RW-970C1CD60B', 'order:RW-8A99D92366']) await store().delete(k); } catch (e) { console.error('purge', e.message); } }
  next();
});
app.use(express.json({ limit: '4mb' }));

/* ---------- public pages ---------- */
app.get('/', async (req, res, next) => {
  try {
    const [st, list] = await Promise.all([settings(), liveProducts()]);
    res.send(page(req, st, {
      title: `${NAME} | منتجات عملية بأسعار مناسبة، الدفع عند الاستلام`, desc: 'تسوق منتجات منزلية وأدوات عملية، التوصيل لكل ولايات الجزائر والدفع عند الاستلام.', img: list.find(p => p.images?.[0])?.images[0],
      body: `<section class="hero rv" style="border:0"><h1>أدوات وأفكار عملية لبيتك</h1><p>اختر منتجك، اطلبه في دقيقة، وادفع عند الاستلام. نوصّل لكل ولايات الجزائر.</p><div class="chips"><span>الدفع عند الاستلام</span><span>توصيل 58 ولاية</span><span>تأكيد هاتفي للطلب</span></div></section><input id="q" type="search" placeholder="ابحث عن منتج…" aria-label="بحث"><div class="grid" id="grid">${list.map(p => `<a class="item rv" href="/products/${esc(p.slug)}" data-name="${esc(p.name)}"><div class="ph">${pic(p)}</div><div class="in"><span class="nm">${esc(p.name)}</span><div class="row"><b class="price">${money(p.price)}</b><span class="go">اطلب الآن</span></div></div></a>`).join('')}</div><p id="none" hidden>لا توجد نتائج.</p><div class="perks rv"><div>${IC.cod}الدفع عند الاستلام</div><div>${IC.truck}توصيل لكل الولايات</div><div>${IC.phone}نؤكد طلبك هاتفياً</div></div>`,
    }));
  } catch (e) { next(e); }
});

app.get('/products/:slug', async (req, res, next) => {
  try {
    const [st, list] = await Promise.all([settings(), liveProducts()]);
    const p = list.find(x => x.slug === req.params.slug);
    if (!p) return res.status(404).send(page(req, st, { title: 'المنتج غير متوفر', noindex: true, body: '<h1>هذا المنتج غير متوفر حالياً</h1><a class="btn" href="/">تصفح المنتجات المتوفرة</a>' }));
    const sec = (t, h) => h ? `<section><h2>${t}</h2>${h}</section>` : '';
    const ul = a => a?.length ? `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const baseFaq = [{ q: 'كيف أطلب المنتج؟', a: 'املأ نموذج الطلب في هذه الصفحة واضغط تأكيد الطلب، وسنتصل بك أو نراسلك عبر واتساب لتأكيده.' }, { q: 'كيف يتم الدفع؟', a: 'الدفع عند الاستلام، فلا تدفع شيئاً قبل أن يصلك الطلب.' }, { q: 'هل التوصيل متوفر لولايتي؟', a: 'نعم، نوصّل لكل ولايات الجزائر.' }];
    const faq = [...(p.faq || []), ...baseFaq].filter(f => f.q).map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
    const desc = (p.description || `${p.name} بسعر ${money(p.price)}، التوصيل لكل الولايات والدفع عند الاستلام.`).slice(0, 200);
    res.send(page(req, st, {
      title: `${p.name} | ${NAME}`, desc, img: p.images?.[0], path: `/products/${p.slug}`,
      data: { product: { sku: p.sku, price: p.price, name: p.name, bundle2: p.bundle2 || 0 } },
      body: `<article class="product"><div class="pcol"><div class="stage">${p.price ? '<span class="badge">الدفع عند الاستلام</span>' : ''}${pic(p)}</div>${p.images?.length > 1 ? `<div class="thumbs">${p.images.map((u, i) => `<button type="button" data-i="${i}" class="${i ? '' : 'on'}" aria-label="صورة ${i + 1}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}</div>
<div class="info"><h1>${esc(p.name)}</h1><p class="big">${money(p.price)}</p>${p.bundle2 > 0 ? `<p class="deal">عرض: قطعتان بـ ${money(p.bundle2)}</p>` : ''}
${p.colors?.length ? `<div class="colors" role="group" aria-label="اختر اللون"><span class="clab">اللون:</span>${p.colors.map(c => `<button type="button" class="chip" data-color="${esc(c.name)}" data-i="${Number(c.image) || 0}">${esc(c.name)}</button>`).join('')}</div>` : ''}
<ul class="trust"><li>${IC.cod}الدفع عند الاستلام</li><li>${IC.truck}التوصيل لكل الولايات</li><li>${IC.phone}نؤكد طلبك هاتفياً</li></ul>
<a class="btn pulse" data-cta href="#order">اطلب الآن</a>
${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}</div>
<div class="rest">
${p.features?.length ? `<section class="rv"><h2>لماذا هذا المنتج؟</h2><ul class="feat">${p.features.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
${p.usage ? `<section class="rv"><h2>طريقة الاستخدام</h2><p>${esc(p.usage)}</p></section>` : ''}
${p.specs?.length ? `<section class="rv"><h2>المواصفات</h2><ul class="specs">${p.specs.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>` : ''}
<section class="rv"><h2>كيف تطلب؟</h2><div class="steps"><div><b>1</b>املأ نموذج الطلب أدناه</div><div><b>2</b>نتصل بك لتأكيد الطلب</div><div><b>3</b>استلم طلبك وادفع عند الاستلام</div></div></section>
<section class="rv"><h2>أسئلة شائعة</h2>${faq}</section></div>
<form id="order" novalidate><h2>أكمل طلبك</h2>
<label>الاسم واللقب (اختياري)<input name="name" maxlength="60" autocomplete="name"></label>
<label>رقم الهاتف<input name="phone" type="tel" inputmode="numeric" required maxlength="20" placeholder="05XXXXXXXX" dir="ltr" autocomplete="tel"></label>
<label>الولاية (اختياري)<select name="wilaya"><option value="">اختر الولاية</option>${WILAYAS.map(w => `<option>${esc(w)}</option>`).join('')}</select></label>
<label>البلدية (اختياري)<input name="commune" maxlength="60"></label>
<label>العنوان (اختياري)<input name="address" maxlength="150" autocomplete="street-address"></label>
${p.colors?.length ? `<label>اللون<select name="color" required><option value="">اختر اللون</option>${p.colors.map(c => `<option>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
<label>الكمية<input name="quantity" type="number" min="1" max="10" value="1" inputmode="numeric" required></label>
<label>ملاحظة للتوصيل (اختياري)<textarea name="notes" maxlength="300" rows="2"></textarea></label>
<input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<p id="total" aria-live="polite"></p><p id="err" role="alert"></p><button class="btn">تأكيد الطلب</button><p class="small">الدفع عند الاستلام، وسنتصل بك لتأكيد الطلب.</p></form></article>
<div class="sticky"><span>${money(p.price)}</span><a class="btn" data-cta href="#order">اطلب الآن</a></div>`,
    }));
  } catch (e) { next(e); }
});

app.get('/merci', async (req, res, next) => {
  try { const st = await settings(); res.send(page(req, st, { title: `تأكيد الطلب | ${NAME}`, noindex: true, body: '<div id="thanks"><h1>لا يوجد طلب لعرضه</h1><a class="btn" href="/">العودة للمتجر</a></div>' })); } catch (e) { next(e); }
});
app.get('/thank-you', (req, res) => res.redirect(301, '/merci'));

app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /merci\nSitemap: ${baseUrl(req)}/sitemap.xml\n`));
app.get('/sitemap.xml', async (req, res, next) => {
  try {
    const b = baseUrl(req), list = await liveProducts();
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${b}/</loc></url>${list.map(p => `<url><loc>${b}/products/${esc(p.slug)}</loc></url>`).join('')}</urlset>`);
  } catch (e) { next(e); }
});
app.get('/feed.csv', async (req, res, next) => {
  try {
    const b = baseUrl(req), list = await liveProducts(), q = v => '"' + String(v ?? '').replace(/"/g, '""').replace(/\s+/g, ' ') + '"';
    const abs = u => (u.startsWith('http') ? u : b + u);
    const rows = list.filter(p => p.images?.[0] && p.price > 0).map(p => [p.sku, p.name, p.description || `${p.name} - الدفع عند الاستلام والتوصيل لكل ولايات الجزائر.`, 'in stock', 'new', `${p.price} DZD`, `${b}/products/${p.slug}`, abs(p.images[0]), NAME, ...(p.images.slice(1, 4).map(abs).join(',') ? [p.images.slice(1, 4).map(abs).join(',')] : [''])].map(q).join(','));
    res.type('text/csv; charset=utf-8').send('\ufeff' + ['id,title,description,availability,condition,price,link,image_link,brand,additional_image_link', ...rows].join('\n'));
  } catch (e) { next(e); }
});
app.get('/uploads/:n', async (req, res) => {
  const d = await store().get('img:' + req.params.n, { type: 'arrayBuffer' });
  if (!d) return res.sendStatus(404);
  res.set('cache-control', 'public,max-age=31536000,immutable').type(req.params.n.split('.').pop()).send(Buffer.from(d));
});

let lastSweep = 0;
async function sweepLeads() { // push leads the visitor left behind without a "leaving" signal, once they are 20 minutes old
  if (Date.now() - lastSweep < 300000) return; lastSweep = Date.now();
  const { blobs } = await store().list({ prefix: 'lead:' });
  let n = 0;
  for (const bl of blobs.slice(-200)) {
    if (n >= 5) break;
    const l = await getJ(bl.key);
    if (!l || l.synced || Date.now() - new Date(l.date) < 1200000) continue;
    if (await getJ('order:RW-' + l.orderId.slice(3))) { l.synced = 'skipped'; await setJ(bl.key, l); continue; }
    l.synced = await sheetCall({ order: { ...l, product: l.productName } }); await setJ(bl.key, l); n++;
  }
}
/* ---------- tracking + orders ---------- */
app.post('/api/track', limit(120), async (req, res) => {
  const p = (await liveProducts()).find(x => x.sku === req.body.sku);
  if (p && ['ViewContent', 'InitiateCheckout'].includes(req.body.event) && /^[\w-]{8,80}$/.test(String(req.body.eventId))) {
    await withTimeout(capi(req, req.body.event, req.body.eventId, p, 1), 3500);
  }
  await withTimeout(sweepLeads().catch(e => console.error('sweep', e.message)), 4000);
  res.sendStatus(204);
});

app.post('/api/leads', limit(30), async (req, res) => {
  try {
    const b = req.body || {}, t = (k, n = 150) => String(b[k] ?? '').trim().slice(0, n);
    const p = (await liveProducts()).find(x => x.sku === b.sku), phone = normPhone(b.phone), qty = Math.min(10, Math.max(1, Number(b.quantity) || 1));
    if (b.website || !p || !phone || !/^[\w-]{16,64}$/.test(b.token || '')) return res.sendStatus(204);
    const h = sha(b.token).slice(0, 10).toUpperCase();
    if (await getJ('order:RW-' + h)) return res.sendStatus(204);          // already a real order
    const id = 'LD-' + h, old = (await getJ('lead:' + id)) || {};
    const color = t('color', 40), colors = (p.colors || []).map(c => c.name), wilaya = WILAYAS.includes(b.wilaya) ? b.wilaya : '';
    const a = b.attribution || {}, s = (k, n = 300) => String(a[k] ?? '').slice(0, n);
    const lead = {
      ...old, orderId: id, date: old.date || new Date().toISOString(), name: t('name', 60) || 'بدون اسم', phone, wilaya, commune: t('commune', 60), address: t('address'),
      productName: colors.includes(color) ? `${p.name} - اللون: ${color}` : p.name, sku: p.sku, quantity: qty, unitPrice: p.price, fee: '', total: totalFor(p, qty), status: 'جديد',
      url: s('landing_page_url', 500), utm_source: s('utm_source'), utm_medium: s('utm_medium'), utm_campaign: s('utm_campaign'), utm_content: s('utm_content'),
      fbclid: s('fbclid', 500), eventId: '', notes: 'طلب غير مكتمل: الزبون كتب رقمه ولم يؤكد، اتصل به لتأكيد الطلب', referrer: s('referrer', 500),
    };
    // one sheet row per lead: push once name+phone+wilaya are known, or when the visitor leaves
    if (!old.synced && b.final) lead.synced = await sheetCall({ order: { ...lead, product: lead.productName } });
    await setJ('lead:' + id, lead);
    res.sendStatus(204);
  } catch (e) { console.error('lead', e.message); res.sendStatus(204); }
});

app.post('/api/orders', limit(8), async (req, res, next) => {
  try {
    const b = req.body || {}, t = (k, n = 150) => String(b[k] ?? '').trim().slice(0, n), fail = (m, s = 400) => res.status(s).json({ error: m });
    const p = (await liveProducts()).find(x => x.sku === b.sku), qty = Number(b.quantity);
    if (b.website || !p) return fail('تعذر قبول الطلب.');
    const color = t('color', 40), colors = (p.colors || []).map(c => c.name);
    if (colors.length && !colors.includes(color)) return fail('اختر اللون.');
    const phone = normPhone(b.phone);
    if (!phone) return fail('رقم الهاتف غير صحيح (10 أرقام على الأقل).');
    if (!Number.isInteger(qty) || qty < 1 || qty > 10 || (b.wilaya && !WILAYAS.includes(b.wilaya)) || !/^[\w-]{16,64}$/.test(b.token || '')) return fail('تحقق من المعلومات المدخلة.');
    const id = 'RW-' + sha(b.token).slice(0, 10).toUpperCase();
    const reply = o => ({ orderId: o.orderId, eventId: o.eventId, sku: o.sku, product: o.productName, quantity: o.quantity, unitPrice: o.unitPrice, total: o.total });
    const existing = await getJ('order:' + id);
    if (existing) return res.json({ ...reply(existing), replay: true });
    const dupKey = 'dup:' + sha(phone + p.sku), dup = await getJ(dupKey);
    if (dup && Date.now() - dup.at < 600000) return fail('سجلنا طلباً لهذا المنتج بهذا الرقم قبل قليل. سنتصل بك قريباً.', 409);
    const a = b.attribution || {}, s = (k, n = 300) => String(a[k] ?? '').slice(0, n);
    const order = {
      orderId: id, date: new Date().toISOString(), name: t('name', 60) || 'بدون اسم', phone, wilaya: b.wilaya || '', commune: t('commune', 60), address: t('address'),
      productName: colors.length ? `${p.name} - اللون: ${color}` : p.name, color: colors.length ? color : '', sku: p.sku, quantity: qty, unitPrice: p.price, fee: '', total: totalFor(p, qty), status: 'جديد',
      url: s('landing_page_url', 500), utm_source: s('utm_source'), utm_medium: s('utm_medium'), utm_campaign: s('utm_campaign'), utm_content: s('utm_content'),
      fbclid: s('fbclid', 500), eventId: 'purchase_' + id, notes: t('notes', 300), referrer: s('referrer', 500), synced: false,
    };
    await setJ('order:' + id, order);           // the order is durably saved here
    await setJ(dupKey, { id, at: Date.now() });
    const [fn, ...ln] = t('name', 60) ? order.name.split(/\s+/) : [''];
    const dg = phone.replace(/\D/g, ''), intl = dg.startsWith('00') ? dg.slice(2) : dg.startsWith('0') ? '213' + dg.slice(1) : dg;
    await Promise.all([
      pushOrder(order),
      capi(req, 'Purchase', order.eventId, p, qty, { ph: [sha(intl)], ...(fn && { fn: [sha(fn)] }), ...(ln.length && { ln: [sha(ln.join(' '))] }), country: [sha('dz')] }),
    ]);
    res.json(reply(order));
  } catch (e) { next(e); }
});

/* ---------- admin API ---------- */
const admin = express.Router();
const KEY = E.SESSION_SECRET || '';
const sign = v => crypto.createHmac('sha256', KEY).update(v).digest('hex');
const eq = (a, b) => crypto.timingSafeEqual(Buffer.from(sign(a)), Buffer.from(sign(b)));

admin.post('/login', limit(8), (req, res) => {
  const { user, password } = req.body || {}, pw = { admin: E.ADMIN_PASSWORD, staff: E.STAFF_PASSWORD }[user];
  if (!KEY || !pw || pw.length < 12 || !eq(String(password), pw)) return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
  const v = user + '.' + (Date.now() + 288e5);
  res.cookie('s', v + '.' + sign(v), { httpOnly: true, sameSite: 'strict', secure: !E.LOCAL_STORE, maxAge: 288e5 }).json({ role: user });
});
admin.use((req, res, next) => {
  const m = (req.headers.cookie || '').match(/(?:^|; )s=(admin|staff)\.(\d+)\.([a-f0-9]{64})/);
  if (!KEY || !m || +m[2] < Date.now() || !eq(m[3], sign(m[1] + '.' + m[2]))) return res.status(401).json({ error: 'سجل الدخول' });
  req.role = m[1]; next();
});
admin.get('/me', (req, res) => res.json({ role: req.role }));

async function listOrders() {
  const { blobs } = await store().list({ prefix: 'order:' });
  const rows = await Promise.all(blobs.slice(-400).map(b => getJ(b.key)));
  return rows.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 300);
}
admin.get('/orders', async (req, res, next) => { try { res.json({ orders: await listOrders() }); } catch (e) { next(e); } });
admin.post('/status', async (req, res, next) => {
  try {
    const o = await getJ('order:' + req.body.id);
    if (!o || !STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'طلب غير صالح' });
    o.status = req.body.status; await setJ('order:' + o.orderId, o);
    const ok = await sheetCall({ action: 'status', id: o.orderId, status: o.status });
    res.json({ ok: true, sheet: ok });
  } catch (e) { next(e); }
});
admin.post('/resync', async (req, res, next) => {
  try {
    let done = 0, failed = 0;
    for (const o of (await listOrders()).filter(x => !x.synced).slice(0, 15)) (await pushOrder(o)) ? done++ : failed++;
    res.json({ done, failed });
  } catch (e) { next(e); }
});

admin.use((req, res, next) => (req.role === 'admin' ? next() : res.status(403).json({ error: 'للمدير فقط' })));
admin.get('/products', async (req, res, next) => { try { res.json(await allProducts()); } catch (e) { next(e); } });
admin.get('/settings', async (req, res, next) => { try { res.json(await settings()); } catch (e) { next(e); } });
admin.post('/settings', async (req, res, next) => {
  try {
    const b = req.body || {}, c = k => String(b[k] ?? '').slice(0, 1500);
    await setJ('settings', { phone: c('phone'), whatsapp: c('whatsapp'), deliveryPolicy: c('deliveryPolicy'), exchangePolicy: c('exchangePolicy') });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

const lines = v => (Array.isArray(v) ? v : String(v || '').split('\n')).map(x => String(x).trim()).filter(Boolean);
function cleanProduct(b, all, original) {
  const price = Number(b.price), i = all.findIndex(p => p.sku === original);
  if (!b.name?.trim() || !/^[\w-]{3,64}$/.test(b.sku) || !/^[a-z0-9-]{2,60}$/.test(b.slug) || !Number.isInteger(price) || price < 1) return { error: 'تحقق من الاسم وSKU والرابط والسعر' };
  if (all.some((p, j) => j !== i && (p.sku === b.sku || p.slug === b.slug))) return { error: 'SKU أو الرابط مستعمل' };
  if (/مصعد/.test(b.name)) return { error: 'هذا المنتج مستبعد من المتجر' };
  const faq = (Array.isArray(b.faq) ? b.faq : lines(b.faq).map(l => { const [q, ...a] = l.split('|'); return { q, a: a.join('|') }; })).filter(f => f.q);
  return {
    i, p: {
      slug: b.slug, name: b.name.trim(), sku: b.sku, price, bundle2: Math.max(0, parseInt(b.bundle2) || 0), metaProductId: String(b.metaProductId || ''), catalogStatus: String(b.catalogStatus || ''),
      visible: !!b.visible, available: !!b.available, activeForAds: !!b.activeForAds,
      images: lines(b.images).filter(x => /^\/(img|uploads)\/[\w.-]+$/.test(x)), description: String(b.description || ''), features: lines(b.features),
      usage: String(b.usage || ''), specs: lines(b.specs), faq, ...(i >= 0 && all[i].colors?.length ? { colors: all[i].colors } : {}),
    },
  };
}
const syncProducts = async (req, all) => {
  const base = baseUrl(req);
  return sheetCall({ action: 'products', rows: all.map(x => [x.sku, x.metaProductId, x.name, x.price, x.available ? 'متوفر' : 'غير متوفر', x.visible ? 'ظاهر' : 'مخفي', `${base}/products/${x.slug}`, x.images?.[0] ? base + x.images[0] : '', x.activeForAds ? 'نعم' : 'لا']) });
};
admin.post('/products', async (req, res, next) => {
  try {
    const { original, product: b, image } = req.body || {}, all = await allProducts();
    const r = cleanProduct(b || {}, all, original);
    if (r.error) return res.status(400).json({ error: r.error });
    if (image) {
      const d = Buffer.from(String(image).split(',')[1] || '', 'base64'), h = d.toString('hex', 0, 4);
      const ext = h.startsWith('ffd8ff') ? 'jpg' : h === '89504e47' ? 'png' : h === '52494646' ? 'webp' : null;
      if (!ext || d.length > 2.5e6) return res.status(400).json({ error: 'الصورة: JPG أو PNG أو WebP، أقل من 2.5MB' });
      const n = crypto.randomUUID() + '.' + ext;
      await store().set('img:' + n, d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
      r.p.images.push('/uploads/' + n);
    }
    r.i < 0 ? all.push(r.p) : (all[r.i] = r.p);
    await setJ('products', all);
    res.json({ ok: true, sheet: await syncProducts(req, all) });
  } catch (e) { next(e); }
});
admin.post('/import', async (req, res, next) => {
  try {
    const rows = Array.isArray(req.body?.products) ? req.body.products : null, all = await allProducts();
    if (!rows) return res.status(400).json({ error: 'الصيغة غير صحيحة' });
    let added = 0, updated = 0; const errors = [];
    for (const row of rows.slice(0, 200)) {
      const r = cleanProduct(row, all, row.sku);
      if (r.error) { errors.push(`${row.sku || row.name}: ${r.error}`); continue; }
      r.i < 0 ? (all.push(r.p), added++) : (all[r.i] = r.p, updated++);
    }
    await setJ('products', all);
    res.json({ added, updated, errors, sheet: await syncProducts(req, all) });
  } catch (e) { next(e); }
});
admin.post('/delete', async (req, res, next) => {
  try {
    const all = await allProducts(), rest = all.filter(p => p.sku !== req.body?.sku);
    if (rest.length === all.length) return res.status(404).json({ error: 'المنتج غير موجود' });
    await setJ('products', rest);
    res.json({ ok: true, sheet: await syncProducts(req, rest) });
  } catch (e) { next(e); }
});
app.use('/admin/api', admin);


app.use((req, res) => res.status(404).send('<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><body dir="rtl" style="font-family:sans-serif;padding:24px"><h1>الصفحة غير موجودة</h1><a href="/">العودة للمتجر</a></body>'));
app.use((err, req, res, next) => { console.error('ERR', req.path, err); res.status(500).json({ error: 'حدث خطأ، أعد المحاولة.' }); });

export { app };
const handler0 = serverless(app, { binary: ['image/*'] });
export const handler = async (event, context) => { if (!E.LOCAL_STORE) connectLambda(event); return handler0(event, context); };
