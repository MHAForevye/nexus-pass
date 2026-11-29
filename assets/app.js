'use strict';
/* ===== Pass Service istemcisi: Nexus Worker (/api/pass/*) =====
   Giriş: Nexus'ta "Nexus Pass" düğmesi tek kullanımlık bilet üretir ve bu sayfayı #t=<bilet> ile açar. Bilet bir kez jetona çevrilir,
   adres çubuğundan silinir. Jeton yalnızca bu sekmede (sessionStorage) tutulur ve yalnızca /api/pass/* uçlarında geçerlidir.
   Fiyat, süre, bakiye ve çift satın alma denetimi sunucudadır; buradan gönderilen tutar kullanılmaz. */
const CFG=Object.assign({API_BASE:'',NEXUS_URL:''},window.NEXUS_PASS_CONFIG||{});
const HOUR=3600e3,TK='nexuspass.tok';
const mem={};
const store={get:k=>{try{return sessionStorage.getItem(k)}catch(e){return mem[k]||null}},set:(k,v)=>{try{sessionStorage.setItem(k,v)}catch(e){mem[k]=v}},del:k=>{try{sessionStorage.removeItem(k)}catch(e){delete mem[k]}}};
const now=()=>Date.now();
const uid=p=>p+Array.from(crypto.getRandomValues(new Uint8Array(9)),x=>x.toString(36).padStart(2,'0')).join('').slice(0,16);
const base=()=>CFG.API_BASE.replace(/\/+$/,'');
let tok=store.get(TK)||null,bootErr='';
const idMode=()=>!!(window.NPID&&NPID.isAuthenticated());
const hasAuth=()=>!!tok||idMode();
const boot=(async function takeTicket(){
 const m=/(?:^#|&)t=([A-Za-z0-9_-]{20,80})/.exec(location.hash);
 if(!m)return;
 history.replaceState(null,'',location.pathname+location.search+'#home');
 if(!base()){bootErr='Pass yapılandırılmamış (assets/config.js → API_BASE).';return}
 try{
  const r=await fetch(base()+'/api/pass/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:m[1]})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.token)throw new Error((j.error&&j.error.message)||'Giriş tamamlanamadı.');
  tok=j.token;store.set(TK,tok);
 }catch(e){bootErr=e.message||'Giriş tamamlanamadı.'}
})();
async function call(method,path,body){
 if(!tok)throw new Error('AUTH');
 if(!base())throw new Error('Pass yapılandırılmamış (assets/config.js → API_BASE).');
 const r=await fetch(base()+path,{method,headers:Object.assign({Authorization:'Bearer '+tok},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined});
 const j=await r.json().catch(()=>({}));
 if(r.status===401){tok=null;store.del(TK);throw new Error('AUTH')}
 if(r.status===429)throw new Error('RATE');
 if(!r.ok){const e=new Error((j.error&&j.error.message)||'HTTP '+r.status);e.status=r.status;throw e}
 return j;
}
const API={
 products:async()=>idMode()?(await NPID.passCatalog()).products:(await call('GET','/api/pass/products')).products,
 product:async id=>idMode()?((await NPID.passCatalog()).products||[]).find(p=>p.id===id)||null:(await call('GET','/api/pass/product?id='+encodeURIComponent(id))).product,
 me:()=>idMode()?NPID.passState():call('GET','/api/pass/me'),
 purchases:(page,size=5)=>idMode()?NPID.passPurchases(page,size):call('GET','/api/pass/purchases?page='+(page||0)+'&size='+size),
 purchase:(pid,idem)=>idMode()?NPID.passPurchase(pid,idem):call('POST','/api/pass/purchase',{pid,idem}),
 shareCreate:(purchaseId,requestKey,maxUses,hours)=>NPID.passShareCreate(purchaseId,requestKey,maxUses,hours),
 shareRedeem:code=>NPID.passShareRedeem(code),
 shareRevoke:id=>NPID.passShareRevoke(id),
 async logout(){if(idMode())await NPID.logout();tok=null;store.del(TK)}
};

/* ===== Arayüz ===== */
const $=s=>document.querySelector(s),app=$('#app');
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fm=v=>(v/100).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})+' FN';
const fmt=t=>new Date(t).toLocaleString('tr-TR',{dateStyle:'medium',timeStyle:'short'});
const dur=s=>s>=86400&&s%86400===0?`${s/86400} gün`:`${Math.round(s/3600)} saat`;
const left=t=>{let m=Math.max(0,Math.floor((t-now())/6e4)),d=Math.floor(m/1440),h=Math.floor(m%1440/60);return d?`${d} gün ${h} sa kaldı`:h?`${h} sa ${m%60} dk kaldı`:`${m} dk kaldı`};
const badge=s=>({active:`<span class="badge ok">${IC.check}Aktif</span>`,expired:`<span class="badge off">${IC.clock}Süresi doldu</span>`,success:`<span class="badge ok">${IC.check}Başarılı</span>`,failed:`<span class="badge err">${IC.x}Başarısız</span>`,cancelled:`<span class="badge warn">${IC.ban}İptal</span>`})[s]||'';
const skel=()=>app.innerHTML='<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
const retry=fn=>{app.innerHTML=`<div class="empty">Bağlantı kurulamadı.<br><br><button class="btn" id="rt">Tekrar dene</button></div>`;$('#rt').onclick=fn};
const entCard=e=>`<a class="card tap" href="#ent/${encodeURIComponent(e.id)}"><div class="row"><h3>${esc(e.product.app)}</h3>${badge(e.status)}</div><div>${esc(e.product.name)}</div><div class="mut">${e.status==='active'?left(e.expires):e.status==='cancelled'?'Kapatıldı (iade)':'Bitiş: '+fmt(e.expires)}</div></a>`;
const prodCard=(p,owned)=>`<a class="card tap" href="#p/${encodeURIComponent(p.id)}"><div class="row"><h3>${esc(p.app)}</h3><b>${fm(p.price)}</b></div><div>${esc(p.name)} · ${dur(p.dur)}</div><div class="mut">${esc(p.desc)}</div>${owned?`<div class="ok note">${IC.check}Aktif üyeliğin var</div>`:''}</a>`;
const histRow=x=>`<div class="card"><div class="row"><h3>${esc(x.app)}</h3>${badge(x.status)}</div><div>${esc(x.name)}</div><div class="mut">${fmt(x.at)} · ${fm(x.status==='success'?x.price:0)} · ${esc(x.id)}</div></div>`;

async function refreshBal(){const m=await API.me();$('#bal').textContent=fm(m.balance);return m}

const routes={
 async home(){skel();const m=await refreshBal(),act=m.entitlements.filter(e=>e.status==='active').sort((a,b)=>a.expires-b.expires),h=await API.purchases(0,3),K=KR.S();
  app.innerHTML=`<header class="page-head"><h1>Genel bakış</h1><p class="sub">Üyeliklerin, bakiyelerin ve son hareketlerin.</p></header>
  <div class="metric-grid">
   <a class="card metric tap" href="#mine"><span class="metric-k">Aktif üyelik</span><b class="metric-v">${act.length}</b><span class="mut">${act.length?'En yakın bitiş: '+fmt(act[0].expires):'Henüz aktif üyelik yok'}</span></a>
   <div class="card metric"><span class="metric-k">FN bakiyesi</span><b class="metric-v">${fm(m.balance)}</b><span class="mut">Nexus hesabın</span></div>
   <a class="card metric tap" href="#acct"><span class="metric-k">Nexus Bank kristal bakiyesi</span><b class="metric-v">${KRUI.amount(K.bal)}</b><span class="mut">Canlı Banka bakiyesi · tek kristal kaynağı</span></a>
  </div>
  ${act.length?'':`<div class="card"><b>Henüz aktif bir üyeliğin yok</b><p class="mut">Paketleri inceleyip FN ile üyelik alabilirsin.</p><a class="btn primary" href="#discover">Üyelikleri keşfet</a></div>`}
  <div class="section-head"><h2>Son hareketler</h2><a class="text-link" href="#history">Tümü${IC.chevR}</a></div>
  ${h.items.length?h.items.map(histRow).join(''):'<div class="empty">Henüz hareket yok.</div>'}
  <p class="center"><button class="link" id="rs" type="button">${IC.logout}Oturumu kapat</button></p>`;
  $('#rs').onclick=async()=>{if(await UI.confirm({title:'Oturum kapatılsın mı?',body:'Nexus Pass’i yeniden açmak için FOREVYE ID ile giriş yapman gerekir.',ok:'Oturumu kapat'})){await API.logout();route()}}},
 async systems(){
  const nx=base()&&hasAuth(),K=KR.S(),link=(u,l)=>u&&/^https:\/\//.test(u)?`<a class="btn sm" href="${esc(u)}" target="_blank" rel="noopener">${l}${IC.ext}</a>`:'';
  const c=CFG,card=(ic,name,desc,st,act)=>`<div class="card system-card"><div class="system-top"><span class="system-icon">${ic}</span><div><h3>${esc(name)}</h3><div class="mut">${esc(desc)}</div></div></div><div class="system-bottom"><span class="system-state ${st[0]}"><i></i>${esc(st[1])}</span>${act||''}</div></div>`;
  const nxu=CFG.NEXUS_URL?CFG.NEXUS_URL.replace(/\/+$/,'')+'/#/pass':'';
  app.innerHTML=`<header class="page-head"><h1>Bağlı sistemler</h1><p class="sub">Forevye uygulamaları ve bu hesapla çalışan servisler.</p></header><div class="systems-grid">`+
   card(IC.shield,'Nexus','FN bakiyesi ve Nexus Pass üyelikleri',nx?['on','Oturum açık']:['off','Giriş bekleniyor'],link(nxu,'Nexus’u aç'))+
   card(IC.shield,'Nexus Bank kristali','Tek bakiye kaynağı · tüm Pass kristal harcamaları Banka defterinden yapılır',KR.offline()?['off','Banka bağlantısı yok']:['on','Banka bağlı'],'<a class="btn sm" href="#acct">Banka bakiyesi</a>')+
   card(IC.board,'Mantar Pano','Pro ve Sınırsız erişim kodları',c.MANTAR_URL?['on','Adres tanımlı']:['off','Adres tanımlı değil'],link(c.MANTAR_URL,'Uygulamayı aç'))+
   card(IC.timer,'Zamanlayıcı','Plus ve Premium erişim kodları',c.ZAMAN_URL?['on','Adres tanımlı']:['off','Adres tanımlı değil'],link(c.ZAMAN_URL,'Uygulamayı aç'))+
   card(IC.camera,'Retro Camera','Premium erişim kodları',c.RETRO_URL?['on','Adres tanımlı']:['off','Adres tanımlı değil'],link(c.RETRO_URL,'Uygulamayı aç'))+
   card(IC.star,KR.app,'Aktivasyon paketleri, mail ile teslim',['on','Paket akışı açık'],'<a class="btn sm" href="#discover">Paketleri gör</a>')+`</div>`},
 async mine(){skel();const m=await refreshBal(),a=m.entitlements.filter(e=>e.status==='active'),x=m.entitlements.filter(e=>e.status!=='active');
  app.innerHTML=`<h1>Üyeliklerim</h1>${a.length?a.map(entCard).join(''):'<div class="empty">Henüz aktif bir üyeliğin yok.<br><br><a class="btn primary" href="#discover">Üyelikleri Keşfet</a></div>'}${x.length?'<h2>Süresi dolanlar</h2>'+x.map(entCard).join(''):''}${idMode()?'<div class="card"><h3>Paylaşım kodu kullan</h3><p class="mut">Başka bir FOREVYE ID hesabının seninle paylaştığı Nexus Pass kodunu kullan.</p><button class="btn" id="redeemShare">Kodu kullan</button></div>':''}${KRUI.codes()}`;
  if($('#redeemShare'))$('#redeemShare').onclick=async()=>{const code=prompt('Nexus Pass paylaşım kodu');if(!code)return;try{const r=await API.shareRedeem(code);KR.toast(r.replayed?'Bu kod daha önce bu hesapta kullanılmış.':'Paylaşılan abonelik hesabına eklendi.');await routes.mine()}catch(e){KR.toast(e.message||'Kod kullanılamadı.')}}},
 async discover(){skel();const [m,l]=await Promise.all([refreshBal(),API.products()]);
  if(!l.length){app.innerHTML='<div class="empty">Şu anda satışta Nexus Pass paketi bulunmuyor.</div>'+KRUI.shop();return}
  const act=new Set(m.entitlements.filter(e=>e.status==='active').map(e=>e.pid)),apps=[...new Set(l.map(p=>p.app))];
  app.innerHTML='<h1>Üyelikleri Keşfet</h1><h2>Nexus Pass · FN ile</h2>'+apps.map(a=>`<h3 class="grp">${esc(a)}</h3>`+l.filter(p=>p.app===a).map(p=>prodCard(p,act.has(p.id))).join('')).join('')+KRUI.shop()},
 async ent(id){skel();const m=await refreshBal(),e=m.entitlements.find(x=>x.id===id);
  if(!e){app.innerHTML='<div class="empty">Üyelik bulunamadı.</div>';return}
  const canShare=idMode()&&e.status==='active'&&e.source!=='shared';
  app.innerHTML=`<a href="#mine" class="back">${IC.chevL}Üyeliklerim</a><h1>${esc(e.product.app)}</h1><p>${esc(e.product.name)} ${badge(e.status)}</p><div class="card"><table><tr><td>Başlangıç</td><td>${fmt(e.starts)}</td></tr><tr><td>Bitiş</td><td>${fmt(e.expires)}</td></tr><tr><td>Kalan süre</td><td>${e.status==='active'?left(e.expires):e.status==='cancelled'?'İade edildi / kapatıldı':'Süresi doldu'}</td></tr><tr><td>Harcanan</td><td>${fm(e.snap.price)}</td></tr><tr><td>İşlem no</td><td>${esc(e.snap.id)}</td></tr><tr><td>Kaynak</td><td>${e.source==='shared'?'Paylaşılan abonelik':'Satın alma'}</td></tr></table><p class="mut">Otomatik yenileme yok. Süre bitince içeriklerin silinmez, yalnızca Premium özellikler kapanır.</p></div>${canShare?'<div class="card"><h3>Bu aboneliği paylaş</h3><p class="mut">Kod en fazla 10 kez kullanılabilir ve aboneliğin bitiş tarihini aşamaz.</p><button class="btn primary" id="makeShare">Paylaşım kodu oluştur</button><div id="shareResult"></div></div>':''}`;
  if($('#makeShare'))$('#makeShare').onclick=async()=>{const hours=Number(prompt('Kod kaç saat geçerli olsun? (1–168)','24'));if(!Number.isInteger(hours)||hours<1||hours>168)return;const uses=Number(prompt('En fazla kaç hesap kullansın? (1–10)','1'));if(!Number.isInteger(uses)||uses<1||uses>10)return;const button=$('#makeShare');button.disabled=true;try{const r=await API.shareCreate(e.snap.id,uid('share_'),uses,hours);$('#shareResult').innerHTML=`<p><b>Paylaşım kodu</b></p><code>${esc(r.code)}</code><p class="mut">${r.uses}/${r.max_uses} kullanım · Bitiş ${fmt(r.expires_at)}</p><button class="btn" id="copyShare">Kodu kopyala</button><p class="mut">Kod yalnızca güveneceğin kişiyle paylaş. Aynı FOREVYE ID hesabı bu abonelikten bir kez hak kazanabilir.</p>`;$('#copyShare').onclick=()=>KR.copy(r.code)}catch(err){KR.toast(err.message||'Kod oluşturulamadı.')}finally{button.disabled=false}}},
 async p(id){skel();const [m,p]=await Promise.all([refreshBal(),API.product(id)]);
  if(!p||p.status!=='on'){app.innerHTML='<div class="empty">Bu paket artık satışta değil.<br><br><a class="btn" href="#discover">Kataloğa dön</a></div>';return}
  const owned=m.entitlements.find(e=>e.pid===id&&e.status==='active');
  app.innerHTML=`<a href="#discover" class="back">${IC.chevL}Keşfet</a><h1>${esc(p.app)}</h1><p>${esc(p.name)}</p><div class="card"><b>Premium ile açılanlar</b><ul class="feat">${(p.features||[]).map(f=>`<li>${esc(f)}</li>`).join('')}</ul><table><tr><td>Süre</td><td>${dur(p.dur)}</td></tr><tr><td>Fiyat</td><td>${fm(p.price)}</td></tr><tr><td>Tahmini bakiye</td><td>${fm(m.balance-p.price)}</td></tr></table><p class="mut">Tek seferlik FN harcaması. Otomatik yenileme yok.</p></div>
  ${owned?`<div class="card ok note-card">${IC.check}Bu üyelik aktif · ${left(owned.expires)}</div>`:''}<button class="btn primary" id="buy" ${owned?'disabled':''}>FN ile Satın Al</button>`;
  $('#buy').onclick=()=>confirmBuy(p,m.balance)},
 async history(page=0){skel();await refreshBal();const h=await API.purchases(page);
  app.innerHTML='<h1>Üyelik geçmişi</h1>'+(h.items.length?h.items.map(histRow).join(''):'<div class="empty">Henüz kayıt yok.</div>')+`<div class="row">${page?`<button class="btn" id="pv">${IC.chevL}Önceki</button>`:''}${h.more?`<button class="btn" id="nx">Sonraki${IC.chevR}</button>`:''}</div>`+KRUI.reqs();
  if($('#pv'))$('#pv').onclick=()=>routes.history(page-1);if($('#nx'))$('#nx').onclick=()=>routes.history(page+1)}
};

function confirmBuy(p,bal){
  const m=$('#modal');m.hidden=false;
  m.innerHTML=`<div class="sheet" role="dialog" aria-modal="true"><h3>Satın alma onayı</h3><table><tr><td>Ürün</td><td>${esc(p.app)} · ${esc(p.name)}</td></tr><tr><td>Süre</td><td>${dur(p.dur)}</td></tr><tr><td>Fiyat</td><td>${fm(p.price)}</td></tr><tr><td>Mevcut bakiye</td><td>${fm(bal)}</td></tr><tr><td>İşlem sonrası</td><td>${fm(bal-p.price)}</td></tr></table><p class="mut">Otomatik yenilenmez. Onay vermeden bakiye düşülmez.</p><button class="btn primary" id="ok">Satın Al</button><button class="btn" id="no">Vazgeç</button></div>`;
  const idem=uid('idem_'); // tekrar denemelerde aynı anahtar
  $('#no').onclick=()=>m.hidden=true;
  $('#ok').onclick=async()=>{const b=$('#ok');b.disabled=true;b.textContent='İşleniyor…';
   try{const r=await API.purchase(p.id,idem);m.hidden=true;result(r,p)}catch(e){b.disabled=false;b.textContent='Satın Al';
    if(e.message==='AUTH'){m.hidden=true;route();return}
    if(e.message==='RATE')KR.toast('Çok fazla deneme. Birkaç dakika sonra tekrar dene.');
    else if(e.status>=400&&e.status<500)KR.toast(e.message); // sunucu kesin reddetti, bakiyeden düşülmedi
    else KR.toast('İşlem durumu belirsiz. Tekrar denemeden önce Geçmiş ekranını kontrol et.')}};
}
function result(r,p){
  if(r.ok){const x=r.purchase,e=r.entitlement;refreshBal().catch(()=>{});
   app.innerHTML=`<div class="result ok">${IC.check}</div><h1>Premium üyeliğin etkinleştirildi</h1><div class="card"><table><tr><td>İşlem referansı</td><td>${esc(x.id)}</td></tr><tr><td>Paket</td><td>${esc(x.app)} · ${esc(x.name)}</td></tr><tr><td>Süre</td><td>${dur(x.dur)}</td></tr>${e?`<tr><td>Başlangıç</td><td>${fmt(e.starts)}</td></tr><tr><td>Bitiş</td><td>${fmt(e.expires)}</td></tr>`:''}</table></div><a class="btn primary" href="#mine">Üyeliklerime git</a>`;return}
  const msg={insufficient:`Bu üyelik için yeterli FN bakiyen bulunmuyor. Bakiye: ${fm(r.balance)}, eksik: ${fm(r.missing)}.`,unavailable:'Paket artık satışta değil. Katalog yenilenecek.',already_active:'Bu paket için zaten aktif bir üyeliğin var.'}[r.code]||'İşlem tamamlanmadı.';
  app.innerHTML=`<div class="result err">${IC.x}</div><h1>İşlem tamamlanmadı</h1><div class="card">${msg}<p class="mut">Bakiyenden düşülmedi.</p></div><a class="btn primary" href="#discover">Kataloğa dön</a>`;
}

function connectCard(msg){
  const nx=CFG.NEXUS_URL?CFG.NEXUS_URL.replace(/\/+$/,''):'';
  return `${msg?`<div class="card err">${esc(msg)}</div>`:''}<div class="card"><b>FOREVYE ID ile giriş</b><p class="mut">Nexus Pass hesabın FOREVYE ID kimliğine bağlanır. Aboneliklerin ve bitiş tarihleri her girişte sunucudan alınır. FN ile satın alma, Nexus sanal cüzdanından yapılır.</p><button class="btn primary" id="idLogin">FOREVYE ID ile giriş yap</button><p class="mut">İlk kullanımda Nexus hesabını bir kez ID ile açıp bağlaman gerekebilir. Bu adım mevcut banka hesabını ID kimliğinle eşleştirir.</p>${nx?`<a class="btn" href="${esc(nx)}" target="_blank" rel="noopener">Nexus hesabını aç / bağla</a>`:''}</div>`;
}
function bindIDLogin(){const b=$('#idLogin');if(b)b.onclick=()=>{if(!window.NPID)return KR.toast('FOREVYE ID bağlantısı yüklenemedi.');NPID.login().catch(e=>KR.toast(e.message))}}
function connectScreen(msg){$('#bal').textContent='';app.innerHTML=`<h1>Nexus Pass</h1><p class="sub">FOREVYE ID hesabına bağlı üyeliklerin.</p>`+connectCard(msg);bindIDLogin()}
/* ID oturumu yokken Kristal tabanlı eski abonelik ekranları kullanılabilir. */
function guest(r,msg){
  $('#bal').textContent='';
  const part=r==='discover'?KRUI.shop():r==='mine'?KRUI.codes():r==='history'?KRUI.reqs():KRUI.homeCard()+KRUI.shop();
  app.innerHTML=`<h1>Nexus Pass</h1><p class="sub">FOREVYE ID hesabına bağlı üyeliklerin.</p>`+connectCard(msg)+part;bindIDLogin();
}
function paintStatus(){const set=(d,t,on,txt)=>{$(d).className=on?'is-on':'is-off';$(t).textContent=txt},K=KR.S(),signed=hasAuth();
  set('#nexus-dot','#nexus-state',signed,signed?(idMode()?'FOREVYE ID: bağlı':'Nexus: bağlı'):'FOREVYE ID: giriş bekleniyor');
  set('#crystal-dot','#crystal-state',!KR.offline()&&K.id!=='--------',KR.offline()?'Banka: çevrimdışı':K.id==='--------'?'Banka: bağlanıyor':'Banka: bağlı')}

function paintK(){const s=KR.S();$('#kbal').innerHTML=KRUI.amount(s.bal)}
async function route(){
  await boot;await Promise.race([KR.ready(),new Promise(r=>setTimeout(r,4000))]);
  const [r,a,b]=(location.hash.slice(1)||'home').split('/');$('#modal').hidden=true;
  document.querySelectorAll('[data-r]').forEach(t=>{const on=t.dataset.r===({p:'discover',k:'discover',ent:'mine'}[r]||r);t.classList.toggle('on',on);on?t.setAttribute('aria-current','page'):t.removeAttribute('aria-current')});
  paintK();paintStatus();document.title=({home:'Genel bakış',mine:'Üyeliklerim',discover:'Keşfet',history:'Hareketler',systems:'Bağlı sistemler',acct:'Nexus Bank kristali',p:'Paket',k:'Paket',ent:'Üyelik'}[r]||'Genel bakış')+' · Nexus Pass';
  if(r==='k'){app.innerHTML=KRUI.detail(a,b);window.scrollTo(0,0);return}
  if(r==='acct'){app.innerHTML=KRUI.acct();window.scrollTo(0,0);return}
  if(!hasAuth()){if(r==='ent'||r==='p')return connectScreen(bootErr||undefined);return guest(r,bootErr||undefined)}
  try{await (routes[r]||routes.home)(a);window.scrollTo(0,0)}catch(e){if(e.message==='AUTH')guest(r,'Oturum süresi doldu. FOREVYE ID ile yeniden giriş yap.');else if(e.message==='RATE')app.innerHTML='<div class="empty">Çok fazla deneme. Birkaç dakika sonra tekrar dene.</div>';else if(e.status===409&&idMode())connectScreen(e.message+' Nexus hesabını ID ile bir kez bağladıktan sonra buraya dön.');else retry(route)}
}
const net=()=>$('#offline').hidden=navigator.onLine;
addEventListener('online',net);addEventListener('offline',net);addEventListener('hashchange',route);addEventListener('kr:refresh',()=>route());
KR.onChange(()=>{paintK();paintStatus();if(/^#acct/.test(location.hash))route()});KR.start();
net();route();
