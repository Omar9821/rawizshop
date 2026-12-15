document.documentElement.classList.add("js");(()=>{const P=window.PAGE||{},pixel=P.pixel,p=P.product,$=s=>document.querySelector(s),q=new URLSearchParams(location.search);
const get=k=>{try{return JSON.parse(sessionStorage.getItem(k))}catch{return null}},set=(k,v)=>{try{sessionStorage.setItem(k,JSON.stringify(v))}catch{}};
const keys=['fbclid','utm_source','utm_medium','utm_campaign','utm_content'];let at=get('att');
if(!at||keys.some(k=>q.get(k))){at={landing_page_url:location.href,referrer:document.referrer};keys.forEach(k=>at[k]=q.get(k)||'');set('att',at)}
if(q.get('fbclid')&&!/(?:^|; )_fbc=/.test(document.cookie))document.cookie=`_fbc=fb.1.${Date.now()}.${q.get('fbclid')};path=/;max-age=7776000;SameSite=Lax`;
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init',pixel);fbq('track','PageView');
const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,14);
const track=e=>{const id=uid();fbq('track',e,{content_ids:[p.sku],content_type:'product',value:p.price,currency:'DZD'},{eventID:id});fetch('/api/track',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({event:e,eventId:id,sku:p.sku}),keepalive:true}).catch(()=>{})};
// home search
const sq=$('#q');if(sq){const items=[...document.querySelectorAll('#grid .item')];sq.oninput=()=>{const v=sq.value.trim().toLowerCase();let n=0;items.forEach(i=>{const m=!v||i.dataset.name.toLowerCase().includes(v);i.hidden=!m;n+=m});$('#none').hidden=n>0}}
if(p){track('ViewContent');const f=$('#order');let token=uid()+uid(),started=0,atc=0;
 document.querySelectorAll('[data-cta]').forEach(a=>a.addEventListener('click',()=>{if(!atc){atc=1;track('AddToCart')}}));
 f.addEventListener('focusin',()=>{if(!started){started=1;track('InitiateCheckout')}});
 const total=()=>{const n=Math.max(1,Math.min(10,+f.quantity.value||1));$('#total').textContent=`ملخص الطلب: ${p.name} × ${n}، السعر الإجمالي: ${((p.bundle2>0?Math.floor(n/2)*p.bundle2+(n%2)*p.price:p.price*n)).toLocaleString('en-US')} دج`};
 f.oninput=total;total();
 let sentL='',done=0;
 const lead=fin=>{if(done)return;const d=Object.fromEntries(new FormData(f));if(!/^\+?\d{10,15}$/.test((d.phone||'').replace(/[\s.\-()]/g,'')))return;
  const k=JSON.stringify([d.name,d.phone,d.wilaya,d.commune,d.address,d.color,d.quantity,fin?1:0]);if(k===sentL)return;sentL=k;
  const body=JSON.stringify({...d,sku:p.sku,token,attribution:at,final:fin?1:0});
  try{if(fin&&navigator.sendBeacon){navigator.sendBeacon('/api/leads',new Blob([body],{type:'application/json'}))}else fetch('/api/leads',{method:'POST',headers:{'content-type':'application/json'},body,keepalive:true}).catch(()=>{})}catch{}};
 let lt;f.addEventListener('input',()=>{clearTimeout(lt);lt=setTimeout(()=>lead(0),4000)});f.addEventListener('change',()=>{clearTimeout(lt);lt=setTimeout(()=>lead(0),1500)});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')lead(1)});addEventListener('pagehide',()=>lead(1));
 f.onsubmit=async e=>{e.preventDefault();const err=$('#err');err.textContent='';
  const d=Object.fromEntries(new FormData(f));
  if(!/^\+?\d{10,15}$/.test((d.phone||'').replace(/[\s.\-()]/g,''))){err.textContent='رقم الهاتف غير صحيح (10 أرقام على الأقل، مثال: 0550000000)';return}
  if(!f.checkValidity()){f.reportValidity();return}
  done=1;clearTimeout(lt);const btn=f.querySelector('button');btn.disabled=true;btn.textContent='جارٍ إرسال الطلب...';
  try{const r=await fetch('/api/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...d,sku:p.sku,token,attribution:at})}),j=await r.json();
   if(!r.ok)throw Error(j.error);set('order',j);location.href='/merci'}
  catch(x){err.textContent=x.message||'تعذر الاتصال، أعد المحاولة.';btn.disabled=false;btn.textContent='تأكيد الطلب';done=0}}}
const o=get('order'),t=$('#thanks');
if(t&&o){t.textContent='';const h=document.createElement('h1');h.textContent='تم تسجيل طلبك';t.append(h);
 [`رقم الطلب: ${o.orderId}`,`${o.product} × ${o.quantity}`,`السعر الإجمالي: ${Number(o.total).toLocaleString('en-US')} دج`,'سنتصل بك أو نراسلك عبر واتساب لتأكيد الطلب. الدفع عند الاستلام.'].forEach(s=>{const e=document.createElement('p');e.textContent=s;t.append(e)});
 const a=document.createElement('a');a.className='btn';a.href='/';a.textContent='العودة للمتجر';t.append(a);
 const key='sent_'+o.orderId;let sent=false;try{sent=localStorage.getItem(key)}catch{}
 if(!sent&&!o.replay){fbq('track','Purchase',{content_ids:[o.sku],content_type:'product',contents:[{id:o.sku,quantity:o.quantity,item_price:o.unitPrice}],value:o.total,currency:'DZD'},{eventID:o.eventId});try{localStorage.setItem(key,'1')}catch{}}}
})();
(()=>{const st=document.querySelector('.stage');document.querySelectorAll('.thumbs button').forEach(b=>b.addEventListener('click',()=>{const im=st&&st.querySelector('img');if(!im)return;im.src=b.querySelector('img').src;im.style.animation='none';void im.offsetWidth;im.style.animation='';document.querySelectorAll('.thumbs button').forEach(x=>x.classList.toggle('on',x===b))}));
const els=document.querySelectorAll('.rv');if('IntersectionObserver'in window){const o=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');o.unobserve(e.target)}}),{threshold:.08});els.forEach(e=>o.observe(e))}else els.forEach(e=>e.classList.add('in'))})();
(()=>{const chips=[...document.querySelectorAll('.colors .chip')],sel=document.querySelector('#order select[name=color]');if(!chips.length||!sel)return;
const thumbs=[...document.querySelectorAll('.thumbs button')],st=document.querySelector('.stage');
const show=i=>{const b=thumbs[i];if(b){b.click();return}const im=st&&st.querySelector('img');if(im&&thumbs.length===0)return};
const pick=(name,scroll)=>{chips.forEach(c=>{const on=c.dataset.color===name;c.classList.toggle('on',on);c.setAttribute('aria-pressed',on)});sel.value=name;const c=chips.find(x=>x.dataset.color===name);if(c)show(+c.dataset.i)};
chips.forEach(c=>c.addEventListener('click',()=>pick(c.dataset.color)));
sel.addEventListener('change',()=>pick(sel.value));})();
