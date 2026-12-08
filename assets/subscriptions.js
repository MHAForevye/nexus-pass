/* FOREVYE ID hesabına bağlı abonelikler. Paylaşım kodu yalnızca kullanıcı istediğinde üretilir. */
(function () {
  'use strict';
  var C = window.NEXUS_PASS_CONFIG || {};
  var API = String(C.KRISTAL_API_BASE || '').replace(/\/+$/, '');
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var money = function (n) { return Number(n || 0).toLocaleString('tr-TR') + ' KRS'; };
  var duration = function (s) { return s % 86400 === 0 ? (s / 86400) + ' gün' : Math.round(s / 3600) + ' saat'; };
  var say = function (m) { if (window.KR && KR.toast) KR.toast(m); else alert(m); };
  var modal = null, products = [], state = null, qty = {};

  function makeIdem() {
    var raw = window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    return 'sub_' + raw.replace(/[^A-Za-z0-9_-]/g, '');
  }
  function idReady() { return !!(window.NPID && NPID.isAuthenticated()); }
  var entrySlot = null, entryCard = null;
  function updateEntry() {
    if (!entryCard) return;
    var connected = idReady();
    var stateText = connected ? 'FiD hesabın bağlı. Üyeliklerin bu hesaba tanımlanır.' : 'Üyelikleri görüntülemek için önce aynı FiD hesabını bağla.';
    entryCard.querySelector('.npass-entry-state').textContent = stateText;
    entryCard.querySelector('.npass-entry-status').textContent = connected ? 'Hesap bağlı' : 'Giriş gerekli';
    entryCard.querySelector('.npass-entry-status').classList.toggle('is-on', connected);
  }
  function ensure() {
    if (modal) return true;
    var ID = window.FOREVYE_ID;
    entrySlot = ID && ID.getPassSlot ? ID.getPassSlot() : null;
    if (!entrySlot) return false;
    entrySlot.innerHTML = '<style>' +
      '.npass-entry{padding:11px;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.045);color:#f4f5f7;font:12px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}' +
      '.npass-entry-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.npass-entry-head b{font-size:12px}' +
      '.npass-entry-state{margin:6px 0;color:#aeb7c5;font-size:11px}.npass-entry-status{font-size:10px;color:#f1c65f}.npass-entry-status.is-on{color:#53d99a}' +
      '.npass-entry button{width:100%;min-height:34px;padding:8px 10px;border:0;border-radius:9px;background:#d9bb83;color:#1c1a16;font:inherit;font-weight:800;cursor:pointer}' +
      '</style><div class="npass-entry"><div class="npass-entry-head"><b>Nexus Pass üyelikleri</b><span class="npass-entry-status">Kontrol ediliyor</span></div><p class="npass-entry-state"></p><button id="npass-open-memberships" type="button">Üyelikleri yönet</button></div>';
    entryCard = entrySlot.querySelector('.npass-entry');
    entryCard.querySelector('#npass-open-memberships').onclick = open;
    updateEntry();

    modal = document.createElement('div');
    modal.id = 'krs-sub-modal'; modal.className = 'overlay sf-overlay'; modal.hidden = true;
    modal.innerHTML = '<div class="sheet sf-sheet" role="dialog" aria-modal="true" aria-labelledby="sfT">' +
      '<div class="sf-head"><h2 id="sfT">Abonelikler</h2><button class="icon-btn" id="krs-sub-close" type="button" aria-label="Kapat">' + IC.x + '</button></div>' +
      '<p id="krs-sub-balance" class="sf-bal"></p><div id="krs-link-apps" class="sf-link"></div>' +
      '<div id="krs-sub-list"></div><h3 class="grp">Aktif üyeliklerim</h3><div id="krs-sub-owned"></div>' +
      '<p class="mut sf-note">Satın alınan üyelik FOREVYE ID hesabına otomatik tanımlanır. Mantar Pano ve Zamanlayıcı gibi mevcut uygulamalarda etkinleştirmek için paylaşım kodu oluşturup ilgili uygulamada kullan. Başka cihaza veya birine vermek için kodu istediğin zaman alabilirsin. Kod üyeliğin bitiş tarihinde geçersiz olur.</p>' +
      '</div>';
    document.body.appendChild(modal);
    $('#krs-sub-close').onclick = function () { modal.hidden = true; };
    modal.addEventListener('click', function (e) { if (e.target === modal) modal.hidden = true; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) modal.hidden = true; });
    window.addEventListener('forevye-id:change', updateEntry);
    return true;
  }
  function loginView(message) {
    $('#krs-sub-balance').textContent = '';
    $('#krs-link-apps').innerHTML = '';
    $('#krs-sub-list').innerHTML = '<div class="card"><p>' + esc(message || 'Aboneliklerini görüntülemek ve satın almak için FOREVYE ID hesabınla giriş yap.') + '</p><button class="btn primary" id="krs-id-login" type="button">FOREVYE ID ile giriş yap</button></div>';
    $('#krs-sub-owned').innerHTML = '<div class="empty">Giriş yaptıktan sonra ID hesabına bağlı üyeliklerin burada görünür.</div>';
    $('#krs-id-login').onclick = function () {
      if (!window.NPID) return say('FOREVYE ID bağlantısı yüklenemedi.');
      NPID.login().catch(function (e) { say(e.message); });
    };
  }
  async function open() {
    if (!ensure()) return;
    modal.hidden = false;
    $('#krs-sub-list').innerHTML = '<div class="skel"></div>';
    $('#krs-sub-owned').innerHTML = '';
    if (!idReady()) { loginView(); return; }
    try {
      var result = await Promise.all([NPID.catalog(), NPID.subscriptionState()]);
      products = result[0].products || [];
      state = result[1];
      render();
    } catch (e) {
      $('#krs-sub-list').innerHTML = '<p class="err">' + esc(e.message) + '</p>';
      $('#krs-sub-owned').innerHTML = '';
    }
  }
  function render() {
    var targets = [['Mantar Pano', C.MANTAR_URL], ['Zamanlayıcı', C.ZAMAN_URL], ['Retro Camera', C.RETRO_URL]];
    $('#krs-link-apps').innerHTML = '<b>Bağlı uygulamalar</b><div class="sf-chips">' +
      targets.filter(function (x) { return !!x[1]; }).map(function (x) {
        return '<a class="btn sm" href="' + esc(x[1]) + '" target="_blank" rel="noopener">' + esc(x[0]) + '’yı aç ' + IC.ext + '</a>';
      }).join('') + '</div><p class="mut">Üyelikler Pass üzerinde FOREVYE ID hesabına bağlıdır. Bağlı uygulamalar henüz doğrudan ID üyelik doğrulamasına bağlanmadı; etkinleştirmek için üyelik kartından paylaşım kodu oluşturup ilgili uygulamada kullan.</p>';
    $('#krs-sub-balance').textContent = 'Kristal bakiyesi: ' + money(state.balance);
    $('#krs-sub-list').innerHTML = products.map(function (p) {
      var n = Math.max(1, Math.min(99, qty[p.id] || 1));
      var image = p.image ? (String(p.image).charAt(0) === '/' ? API + esc(p.image) : esc(p.image)) : '';
      return '<article class="sf-prod">' + (image ? '<img src="' + image + '" alt="" loading="lazy">' : '') +
        '<div><b>' + esc(p.name) + '</b><div class="mut">' + esc(p.description || '') + '</div>' +
        '<div class="sf-meta">' + money(p.price) + ' · ' + esc(p.durationLabel || duration(p.durationSec)) + '</div>' +
        '<div class="sf-qty"><button class="icon-btn" data-minus="' + esc(p.id) + '" type="button" aria-label="Dönemi azalt">' + IC.minus + '</button><b>' + n + ' dönem</b>' +
        '<button class="icon-btn" data-plus="' + esc(p.id) + '" type="button" aria-label="Dönemi artır">' + IC.plus + '</button><b class="sf-total">' + money(p.price * n) + '</b></div>' +
        '<button class="btn primary" data-buy="' + esc(p.id) + '" type="button">Kristal ile satın al</button></div></article>';
    }).join('') || '<div class="empty">Şu anda satışta abonelik yok.</div>';

    var owned = (state.subscriptions || []).filter(function (x) { return x.active || x.status === 'payment_failed'; });
    $('#krs-sub-owned').innerHTML = owned.length ? owned.map(function (x) {
      var expiry = x.expires_at ? new Date(x.expires_at * 1000).toLocaleString('tr-TR') : '—';
      return '<div class="card"><b>' + esc(x.name) + '</b><div class="' + (x.status === 'payment_failed' ? 'err' : 'mut') + '">' +
        (x.status === 'payment_failed' ? 'Ödeme tamamlanmadı. Nexus Bank bakiyeni kontrol edip süreyi elle uzatabilirsin.' : 'Bitiş: ' + expiry) +
        ' · ' + (x.purchased_periods || 1) + ' dönem · elle yenileme' + '</div>' +
        ((x.app === 'mantarpano' || x.app === 'zamanlayici')
          ? '<div class="sf-chips"><button class="btn sm" data-share="' + esc(x.product_id) + '" type="button">Paylaşım kodunu al</button></div>' +
            '<p class="mut" data-share-output="' + esc(x.product_id) + '" aria-live="polite"></p>'
          : '<p class="mut">Bu üyelik FOREVYE ID hesabına doğrudan tanımlıdır; ayrıca paylaşım kodu gerekmez.</p>') + '</div>';
    }).join('') : '<div class="empty">Henüz aktif üyeliğin yok.</div>';

    modal.querySelectorAll('[data-plus]').forEach(function (b) { b.onclick = function () { qty[b.dataset.plus] = Math.min(99, (qty[b.dataset.plus] || 1) + 1); render(); }; });
    modal.querySelectorAll('[data-minus]').forEach(function (b) { b.onclick = function () { qty[b.dataset.minus] = Math.max(1, (qty[b.dataset.minus] || 1) - 1); render(); }; });
    modal.querySelectorAll('[data-buy]').forEach(function (b) {
      b.onclick = async function () {
        var p = products.find(function (x) { return x.id === b.dataset.buy; });
        if (!p) return;
        var n = qty[p.id] || 1;
        var yes = await UI.confirm({ title: 'Satın alma onayı', body: p.name + ' · ' + n + ' dönem · ' + money(p.price * n) + ' harcanacak. Üyelik FOREVYE ID hesabına tanımlanacak.', ok: 'Satın al' });
        if (!yes) return;
        b.disabled = true; b.textContent = 'İşleniyor…';
        try { await NPID.purchase(p.id, n, makeIdem()); qty[p.id] = 1; await open(); }
        catch (e) { say(e.message); b.disabled = false; b.textContent = 'Kristal ile satın al'; }
      };
    });
    modal.querySelectorAll('[data-renew]').forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true;
        try { await NPID.autoRenew(b.dataset.renew, b.dataset.enabled === '1'); await open(); }
        catch (e) { say(e.message); b.disabled = false; }
      };
    });
    modal.querySelectorAll('[data-share]').forEach(function (b) {
      b.onclick = async function () {
        b.disabled = true; b.textContent = 'Kod hazırlanıyor…';
        try {
          var d = await NPID.shareCode(b.dataset.share);
          var code = window.KR && KR.fmtCode ? KR.fmtCode(d.code) : d.code;
          var out = Array.from(modal.querySelectorAll('[data-share-output]')).find(function (el) { return el.dataset.shareOutput === b.dataset.share; });
          if (out) out.textContent = 'Paylaşım kodu: ' + code + ' · ' + new Date(d.expiresAt * 1000).toLocaleDateString('tr-TR') + ' tarihine kadar geçerli · en fazla ' + d.maxDevices + ' cihaz.';
          if (window.KR && KR.copy) KR.copy(code, d.name + ' paylaşım kodu kopyalandı: ' + code);
          else if (navigator.clipboard) await navigator.clipboard.writeText(code);
          b.textContent = 'Kodu yeniden al';
        } catch (e) { say(e.message); b.textContent = 'Paylaşım kodunu al'; }
        b.disabled = false;
      };
    });
  }
  function init() { ensure(); }
  window.addEventListener('forevye-id:panel-open', init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
