const H=['orderId','date','name','phone','wilaya','commune','address','product','sku','quantity','unitPrice','fee','total','status','url','utm_source','utm_medium','utm_campaign','utm_content','fbclid','eventId','notes','referrer'];
function setup(){const ss=SpreadsheetApp.getActive(),mk=(n,h)=>{const s=ss.getSheetByName(n)||ss.insertSheet(n);if(!s.getLastRow()&&h)s.appendRow(h);return s};
 mk('Orders',['Order ID','Date','Customer Name','Phone','Wilaya','Commune','Address','Product Name','Product SKU','Quantity','Unit Price','Shipping Fee','Total Amount','Order Status','Landing Page URL','UTM Source','UTM Medium','UTM Campaign','UTM Content','FBCLID','Event ID','Notes','Referrer']);
 mk('Products',['Product SKU','Meta Product ID','Product Name','Price','Availability','Visibility','Landing Page URL','Image URL','Active for Ads']);
 mk('Settings',['المفتاح','القيمة']);
 const d=mk('Dashboard');d.clear();
 [['إجمالي الطلبات','=COUNTA(Orders!A2:A)'],['الجديدة','=COUNTIF(Orders!N2:N,"جديد")'],['المؤكدة','=COUNTIF(Orders!N2:N,"مؤكد")'],['الملغاة','=COUNTIF(Orders!N2:N,"ملغى")'],['المكتملة','=COUNTIF(Orders!N2:N,"مكتمل")'],['المبيعات (المكتملة)','=SUMIF(Orders!N2:N,"مكتمل",Orders!M2:M)']].forEach((r,i)=>d.getRange(i+1,1,1,2).setValues([r]));
 [['H','A9'],['E','D9'],['P','G9']].forEach(([c,a])=>d.getRange(a).setFormula(`=IFERROR(QUERY(Orders!A2:W,"select ${c}, sum(M) where N='مكتمل' group by ${c}",0),"لا توجد مبيعات مكتملة")`));}
function doPost(e){const out=o=>ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
 const b=JSON.parse(e.postData.contents),key=PropertiesService.getScriptProperties().getProperty('SECRET');
 if(!key||b.secret!==key)return out({ok:false});
 if(b.action)return out(admin(b));
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{const s=SpreadsheetApp.getActive().getSheetByName('Orders'),o=b.order;
  if(!s.createTextFinder(o.orderId).matchEntireCell(true).findNext())s.appendRow(H.map(k=>{const v=o[k]??'';return typeof v==='string'&&(k==='phone'||/^[=+\-@]/.test(v))?"'"+v:v}));
  SpreadsheetApp.flush();return out({ok:true});}finally{lock.releaseLock();}}

function admin(b){const ss=SpreadsheetApp.getActive(),o=ss.getSheetByName('Orders');
 if(b.action==='list')return{ok:true,orders:o.getDataRange().getDisplayValues().slice(1).slice(-200).reverse()};
 if(b.action==='status'){if(!['جديد','مؤكد','ملغى','مكتمل'].includes(b.status))return{ok:false};
  const c=o.getRange('A:A').createTextFinder(b.id).matchEntireCell(true).findNext();if(!c)return{ok:false};o.getRange(c.getRow(),14).setValue(b.status);return{ok:true};}
 if(b.action==='products'){const s=ss.getSheetByName('Products');if(s.getLastRow()>1)s.getRange(2,1,s.getLastRow()-1,9).clearContent();
  const r=b.rows.map(x=>x.map(v=>typeof v==='string'&&/^[=+\-@]/.test(v)?"'"+v:v));if(r.length)s.getRange(2,1,r.length,9).setValues(r);return{ok:true};}
 return{ok:false};}
