'use strict';
/* Nexus Pass kristal istemcisi: tek bakiye kaynağı Nexus Bank'dır.
   FOREVYE ID ile doğrulanmış oturum, Banka hesabını sunucu tarafında eşler.
   Yerel eski bakiye yalnızca ilk eşleştirmede tek seferlik Banka'ya taşınır;
   Pass yerel kristal bakiyesi üretmez, saklamaz veya harcamaz. */
(function () {
  var P = window.NEXUS_PASS_CONFIG || {};
  var CFG = {
    mail: ['mustafahakansunum', 'gmail.com'],   // parçalı yazılır (botlar toplamasın)
    app: 'Astrophoto Cam',
    key: 'mk_kristal2', // yalnızca eski hesabın tek seferlik eşleştirme kimliği + Banka önbelleği
    owner: 'llbha0uxr6'                                 // gizli kelimenin özeti: sadece yönetici bölümünü AÇAR, yetki vermez (yetki sunucuda ADMIN_TOKEN)
  };
  var SCFG = { daily: 30, streak: { every: 7, bonus: 60 }, packs: [{ name: '3 Günlük Paket', short: '3 günlük', cost: 500 }, { name: '7 Günlük Paket (Haftalık)', short: '7 günlük', cost: 1000 }], mantar: { days: 7, tiers: [{ id: 'pro', name: 'Mantar Pano Pro', short: 'Pro', cost: 120 }, { id: 'unl', name: 'Mantar Pano Sınırsız', short: 'Sınırsız', cost: 250 }] },
    zaman: { tiers: [{ id: 'plus', name: 'Zamanlayıcı Plus', short: 'Plus' }, { id: 'premium', name: 'Zamanlayıcı Premium', short: 'Premium' }], plans: [{ tier: 'plus', days: 3, cost: 100 }, { tier: 'plus', days: 7, cost: 200 }, { tier: 'premium', days: 3, cost: 250 }, { tier: 'premium', days: 7, cost: 500 }], save7: { plus: 14, premium: 14 } },
    retro: { tiers: [{ id: 'premium', name: 'Retro Camera Premium', short: 'Premium' }], plans: [{ tier: 'premium', days: 3, cost: 250 }, { tier: 'premium', days: 7, cost: 500 }], save7: {} } };
  var S = blank(), creds = null, todayS = '', offline = false, busy = false, lastSync = 0, reinit = false, listeners = [], ready = null;

  function blank() { return { id: '--------', bal: 0, earned: 0, gift: 0, spent: 0, days: 0, first: '', last: '', cam: '', pending: '', reqs: [], codes: [], passes: [], zpasses: [], rpasses: [], streak: { n: 0, best: 0, shield: 0, paid: 0, last: '' } }; }
  function norm(s) {
    var b = blank(); for (var k in b) if (s && s[k] !== undefined && s[k] !== null) b[k] = s[k];
    ['reqs', 'codes', 'passes', 'zpasses', 'rpasses'].forEach(function (k) { if (!Array.isArray(b[k])) b[k] = []; });
    if (!b.streak || typeof b.streak !== 'object') b.streak = blank().streak;
    return b;
  }
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }

  /* ===== Yerel kayıt: yalnızca kimlik + son bilinen durum (çevrimdışı gösterim için) ===== */
  function loadLocal() {
    try {
      var o = JSON.parse(localStorage.getItem(CFG.key));
      // Eski yerel cüzdan yalnızca kod/talep yönetimi için tutulur; KRS bakiyesi değildir.
      if (o && /^\d{8}$/.test(String(o.id)) && /^[A-Za-z0-9_-]{20,64}$/.test(String(o.token))) creds = { id: String(o.id), token: String(o.token) };
      // Çevrimdışı gösterim yalnızca daha önce Banka'dan geldiği işaretli snapshot olabilir.
      if (o && o.bankOnly === true && o.cache && o.cache.s) { S = norm(o.cache.s); if (o.cache.cfg) SCFG = o.cache.cfg; }
    } catch (e) {}
  }
  function saveLocal(cfg) {
    if (!creds) return;
    try { localStorage.setItem(CFG.key, JSON.stringify({ id: creds.id, token: creds.token, bankOnly: true, cache: { s: S, cfg: cfg || SCFG } })); } catch (e) {}
  }

  /* ===== Sunucu ===== */
  function api(path, body, admin) {
    var h = { 'Content-Type': 'application/json' };
    if (creds) h.Authorization = 'Bearer ' + creds.id + '.' + creds.token;
    if (admin) h['X-MK-Admin'] = admin;
    return fetch(String(P.KRISTAL_API_BASE || '').replace(/\/+$/, '') + '/api' + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}), cache: 'no-store' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.err || 'Sunucu hatası'); e.status = r.status; e.data = d; throw e; }
        return d;
      });
    }, function () { var e = new Error('Kristal sunucusuna ulaşılamadı. İnterneti kontrol et.'); e.net = true; throw e; });
  }
  function apply(d) {
    if (d.id && d.token) creds = { id: d.id, token: d.token };
    var bankSource = !!(d.identity && d.identity.crystalSource === 'nexus_bank') || d.paymentSource === 'nexus_bank';
    if (d.s && bankSource) S = norm(d.s);
    else if (bankSource && Number.isFinite(Number(d.balance))) S.bal = Number(d.balance);
    if (d.cfg) SCFG = d.cfg;
    if (d.today) todayS = d.today;
    offline = false;
    if (bankSource) saveLocal(d.cfg);
    emit();
  }
  function sync() {
    if (busy) return Promise.resolve();
    busy = true; lastSync = Date.now();
    if (!(window.NPID && NPID.isAuthenticated())) {
      offline = false;
      S = blank();
      emit();
      busy = false;
      return Promise.resolve();
    }
    return NPID.sync(null).then(function (d) {
      if (!d || !d.bank || d.bank.linked !== true || !d.identity || d.identity.crystalSource !== 'nexus_bank') {
        throw new Error('Nexus Bank kristal hesabı doğrulanamadı. Banka bağlantısı olmadan yerel bakiye kullanılamaz.');
      }
      apply(d);
    }, function (e) {
      offline = true;
      if (e.status === 429) toast(e.message);
      emit();
    }).then(function () { busy = false; }, function () { busy = false; });
  }

  /* ===== Küçük bildirim, kopyalama ===== */
  var toastEl, toastT;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 3800);
  }
  function copy(txt, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { toast(okMsg); }, function () { prompt('Elle kopyala:', txt); });
    else prompt('Elle kopyala:', txt);
  }

  /* ===== Kodlar ===== */
  function normCode(v) { return String(v).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function fmtCode(c) { c = String(c || ''); return c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8); }
  function fmtDate(sec) { try { return new Date(sec * 1000).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; } }
  function passState(p) {
    if (!p.used) return { text: 'Hazır · henüz kullanılmadı', cls: 'new' };
    var left = p.exp - Math.floor(Date.now() / 1000);
    return left > 0 ? { text: 'Aktif · ' + fmtDate(p.exp) + ' tarihine kadar', cls: 'on' } : { text: 'Süresi doldu', cls: 'old' };
  }
  function mantarCfg() { return (SCFG && SCFG.mantar && SCFG.mantar.tiers) ? SCFG.mantar : { days: 7, tiers: [] }; }
  function zamanCfg() { return (SCFG && SCFG.zaman && SCFG.zaman.plans) ? SCFG.zaman : { tiers: [], plans: [], save7: {} }; }
  function retroCfg() { return (SCFG && SCFG.retro && SCFG.retro.plans) ? SCFG.retro : { tiers: [], plans: [], save7: {} }; }
  function rTier(id) { return retroCfg().tiers.filter(function (x) { return x.id === id; })[0]; }
  function rPlanOf(tier, days) { return retroCfg().plans.filter(function (x) { return x.tier === tier && x.days === days; })[0]; }
  function rSave(tier) {
    var v = retroCfg().save7 && retroCfg().save7[tier]; if (typeof v === 'number') return v;
    var a = rPlanOf(tier, 3), b = rPlanOf(tier, 7); return a && b ? Math.round((1 - b.cost / (a.cost * 7 / 3)) * 100) : 0;
  }
  function zTier(id) { return zamanCfg().tiers.filter(function (x) { return x.id === id; })[0]; }
  function mTier(id) { return mantarCfg().tiers.filter(function (x) { return x.id === id; })[0]; }
  function zPlanOf(tier, days) { return zamanCfg().plans.filter(function (x) { return x.tier === tier && x.days === days; })[0]; }
  /* 7 günlük paketin, 3 günlük fiyatla günlük hesaplanınca yüzde kaç ucuz olduğu (sunucu hesaplar; yoksa burada hesaplanır) */
  function zSave(tier) {
    var v = zamanCfg().save7 && zamanCfg().save7[tier]; if (typeof v === 'number') return v;
    var a = zPlanOf(tier, 3), b = zPlanOf(tier, 7); return a && b ? Math.round((1 - b.cost / (a.cost * 7 / 3)) * 100) : 0;
  }
  function daysToAfford(need) { return 0; }

  /* ===== Satın alma (hepsi sunucuda; hata olursa dönen güncel durum da uygulanır) ===== */
  function spend(path, body) {
    return api(path, body).then(function (d) { apply(d); return d; }, function (e) { if (e.data && e.data.s) apply(e.data); throw e; });
  }
  function makeIdem(prefix) { return String(prefix || 'npass_') + (window.crypto && crypto.randomUUID ? crypto.randomUUID().replace(/[^A-Za-z0-9_-]/g, '') : String(Date.now()) + Math.random().toString(36).slice(2)); }
  function bankPurchase(promise) { return promise.then(function (d) { return sync().then(function () { return d; }); }); }
  var buyPack = function (i, cam, idem) {
    if (!(window.NPID && NPID.isAuthenticated())) return Promise.reject(new Error('Kristal harcamak için önce FOREVYE ID ile giriş yap.'));
    return bankPurchase(NPID.packPurchase(i, String(cam || '').slice(0, 60), idem || makeIdem('pack_')));
  };
  var buyMantar = function (tier) { return bankPurchase(NPID.purchase('mantar-' + tier, 1, makeIdem('mantar_'))); };
  var buyZaman = function (tier, days) { return bankPurchase(NPID.purchase('timer-' + tier + '-' + days, 1, makeIdem('timer_'))); };
  var buyRetro = function (tier, days) { return bankPurchase(NPID.purchase('retro-' + tier + '-' + days, 1, makeIdem('retro_'))); };
  var mailDone = function () { return api('/mail-done').then(function (d) { sync(); return d; }); };

  /* ===== Astrophoto Cam: mail talebi ===== */
  function mailAddr() { return CFG.mail.join('@'); }
  function mailSubject(r) { return 'Aktivasyon Kodu Talebi - ' + CFG.app + ' (' + r.pack + ') #' + r.no; }
  function mailBody(r) {
    return ['Merhaba,', '', "Forevye Mağaza'daki ID'm: " + S.id, 'Mağazadan ' + r.cost + ' kristal harcayarak ' + r.pack + ' ' + CFG.app + ' aktivasyon hakkı aldım.', CFG.app + " ID'm: " + r.cam, '',
      'Talep no: ' + r.no, 'Talep zamanı: ' + r.t, 'Nexus Bank kristal bakiyesi: ' + S.bal, '',
      'Talep sunucuda kayıtlıdır; numarayı kontrol edip aktivasyon kodumu gönderebilir misiniz? Gerekirse ekran görüntüsünü bu maile ekleyeceğim.'].join('\r\n');
  }
  var isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  function openGmail(r) {
    var u = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(mailAddr()) + '&su=' + encodeURIComponent(mailSubject(r)) + '&body=' + encodeURIComponent(mailBody(r).replace(/\r\n/g, '\n'));
    if (!window.open(u, '_blank', 'noopener')) location.href = u;
  }
  function openMail(r) {
    if (!isMobile) return openGmail(r);       // bilgisayarda mailto çoğu zaman sessizce hiçbir şey yapmaz
    location.href = 'mailto:' + mailAddr() + '?subject=' + encodeURIComponent(mailSubject(r)) + '&body=' + encodeURIComponent(mailBody(r));
  }
  function mailCopy(r) { copy('Alıcı: ' + mailAddr() + '\nKonu: ' + mailSubject(r) + '\n\n' + mailBody(r).replace(/\r\n/g, '\n'), 'Mail metni kopyalandı.'); }
  function pendingReq() { for (var i = 0; i < S.reqs.length; i++) if (S.reqs[i].no === S.pending) return S.reqs[i]; return null; }

  /* ===== Yönetici (yalnızca kod üretme ve talep doğrulama; yetki sunucudaki ADMIN_TOKEN'dadır) ===== */
  function h53n(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  }
  var isOwnerWord = function (v) { return h53n('mk|' + String(v).trim().toLocaleLowerCase('tr').replace(/ı/g, 'i')).toString(36) === CFG.owner; };
  var admin = {
    passMake: function (k, tier, days) { return api('/admin/pass', { tier: tier, days: days }, k); },
    passList: function (k) { return api('/admin/passes', {}, k); },
    zMake: function (k, tier, days) { return api('/admin/zpass', { tier: tier, days: days }, k); },
    zList: function (k) { return api('/admin/zpasses', {}, k); },
    rMake: function (k, tier, days) { return api('/admin/rpass', { tier: tier, days: days }, k); },
    rList: function (k) { return api('/admin/rpasses', {}, k); },
    verify: function (k, text) { return api('/admin/verify', { text: text }, k); },
    done: function (k, no) { return api('/admin/done', { no: no }, k); }
  };

  function start() {
    loadLocal();
    emit();
    ready = (window.NPID ? NPID.init().then(function () { return sync(); }, function (e) { toast(e.message); return sync(); }) : sync());
    lastSync = Date.now();
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && Date.now() - lastSync > 60000) sync(); });
    return ready;
  }

  window.KR = {
    start: start, onChange: function (f) { listeners.push(f); }, ready: function () { return ready || Promise.resolve(); },
    S: function () { return S; }, cfg: function () { return SCFG; }, creds: function () { return creds; }, offline: function () { return offline; }, today: function () { return todayS; },
    mantarCfg: mantarCfg, zamanCfg: zamanCfg, retroCfg: retroCfg, mTier: mTier, zTier: zTier, rTier: rTier, zPlanOf: zPlanOf, rPlanOf: rPlanOf, zSave: zSave, rSave: rSave, daysToAfford: daysToAfford,
    buyPack: buyPack, buyMantar: buyMantar, buyZaman: buyZaman, buyRetro: buyRetro, mailDone: mailDone,
    pendingReq: pendingReq, mailAddr: mailAddr, openMail: openMail, openGmail: openGmail, mailCopy: mailCopy,
    passState: passState, fmtCode: fmtCode, normCode: normCode, copy: copy, toast: toast,
    appUrl: function (kind, code) { var u = String(({ mantar: P.MANTAR_URL, zaman: P.ZAMAN_URL, retro: P.RETRO_URL })[kind] || ''); return /^https:\/\//.test(u) && code ? u.replace(/#.*$/, '') + '#kod=' + encodeURIComponent(fmtCode(code)) : ''; },
    isOwnerWord: isOwnerWord, admin: admin, app: CFG.app, sync: sync,
    idLogged: function () { return !!(window.NPID && NPID.isAuthenticated()); },
    idLogin: function () { return window.NPID ? NPID.login() : Promise.reject(new Error('FOREVYE ID bağlantısı yüklenemedi.')); },
    idLogout: function () { return window.NPID ? NPID.logout() : Promise.resolve(); },
    bankState: function () { return NPID.bankState(); },
    buySubscription: function (productId, periods, idem) { return NPID.purchase(productId, periods, idem); },
    shareCode: function (productId) { return NPID.shareCode(productId); },
    subscriptionsState: function () { return NPID.subscriptionState(); },
    setAutoRenew: function (productId, enabled) { return NPID.autoRenew(productId, enabled); }
  };
})();
