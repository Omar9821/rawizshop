# Rawizshop على Netlify (مجاني)
## الملفات
- netlify/functions/app.mjs: كل الخادم (الصفحات، الطلبات، Meta CAPI، Sheets، لوحة التحكم).
- public/: الأسلوب والسكربت والصور ولوحة التحكم (admin.html).
- data/products.json: المنتجات الأولية. بعد النشر تُدار من لوحة التحكم (تُحفظ في Netlify Blobs).
- apps-script/Code.gs: كود Google Sheets.
## 1) ربط المستودع
في Netlify: المشروع rawizshop-dz > Site configuration > Build & deploy > Link repository > GitHub.
لا يوجد أمر بناء، مجلد النشر public.
## 2) المتغيرات (Site configuration > Environment variables)
انظر .env.example. المطلوب: SESSION_SECRET, ADMIN_PASSWORD, SHEETS_SECRET, SHEETS_WEBAPP_URL, META_ACCESS_TOKEN, SITE_URL.
بعد إضافتها: Deploys > Trigger deploy.
## 3) Google Sheets
الصق apps-script/Code.gs في Extensions > Apps Script داخل الملف، وأضف Script property باسم SECRET بنفس قيمة SHEETS_SECRET.
شغّل setup() مرة، ثم Deploy > New deployment > Web app (Execute as: Me، Who has access: Anyone) وانسخ الرابط إلى SHEETS_WEBAPP_URL.
## 4) الاختبار قبل الإعلان
1. افتح الموقع، اطلب منتجاً بالمنتج والهاتف التجريبي، وتأكد أن الصف ظهر في Orders.
2. في Meta Events Manager > Test events: ضع رمز الاختبار في META_TEST_EVENT_CODE، وتأكد أن Purchase يظهر مرة واحدة (Deduplicated) وأن content_ids يساوي SKU. احذف الرمز بعدها.
3. الطلبات التي فشلت مزامنتها مع Sheets تظهر في لوحة التحكم، وزر «مزامنة الطلبات» يعيد إرسالها.
## ملاحظات
- حدود Netlify المجانية سخية لمتجر صغير، لكنها ليست بلا نهاية.
- لا تظهر رسوم التوصيل في أي مكان. الإجمالي = سعر المنتج × الكمية.
