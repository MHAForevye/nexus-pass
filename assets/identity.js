/* FOREVYE ID client for Nexus Pass.
   OAuth/PKCE and app tokens belong to the Mikro-Klima Identity Worker; never send ID passwords here. */
(function () {
  'use strict';
  var C = window.NEXUS_PASS_CONFIG || {};
  var API = String(C.ID_API_BASE || C.KRISTAL_API_BASE || '').replace(/\/+$/, '');
  var ID_URL = String(C.ID_URL || 'https://mhaforevye.github.io/forevye-id/').replace(/\/?$/, '/');
  var REDIRECT = String(C.ID_REDIRECT_URI || 'https://mhaforevye.github.io/nexus-pass/');
  var APP = 'nexus-pass', KEY = 'nexus_pass_id_refresh_v1', PENDING = 'nexus_pass_id_pkce_v1';
  var accessToken = '', refreshToken = '', walletLinked = null;
  try { refreshToken = localStorage.getItem(KEY) || ''; } catch (_) {}

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function randomToken(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a); }
  async function challenge(verifier) {
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return b64url(new Uint8Array(digest));
  }
  function remember(rt) {
    refreshToken = String(rt || '');
    try { if (refreshToken) localStorage.setItem(KEY, refreshToken); else localStorage.removeItem(KEY); } catch (_) {}
  }
  function sharedId() { return window.FOREVYE_ID || null; }
  function errorFor(data, status) {
    var msg = data && (data.err || data.message || data.error && data.error.message) || 'FOREVYE ID bağlantısı kurulamadı.';
    var e = new Error(msg); e.status = status; e.data = data || {}; return e;
  }
  async function rawPost(path, body, bearer) {
    var headers = { 'content-type': 'application/json' };
    if (bearer) headers.authorization = 'Bearer ' + bearer;
    var response = await fetch(API + path, { method: 'POST', headers: headers, body: JSON.stringify(body || {}), cache: 'no-store' });
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok) throw errorFor(data, response.status);
    return data;
  }
  async function refresh() {
    var shared = sharedId();
    if (shared) {
      await shared.ready;
      var refreshed = await shared.refresh();
      accessToken = refreshed || await shared.getAccessToken(false) || '';
      if (!accessToken) throw new Error('FOREVYE ID oturumu bulunamadı.');
      return true;
    }
    if (!refreshToken) throw new Error('FOREVYE ID oturumu bulunamadı.');
    var d = await rawPost('/identity/app/refresh', { refreshToken: refreshToken });
    accessToken = d.accessToken || '';
    remember(d.refreshToken || '');
    if (!accessToken || !refreshToken) throw new Error('FOREVYE ID yeni oturum anahtarı vermedi.');
    return true;
  }
  async function callback() {
    var q = new URLSearchParams(location.search || ''), code = q.get('code'), state = q.get('state');
    if (!code && !state) return false;
    var pending = null;
    try { pending = JSON.parse(sessionStorage.getItem(PENDING) || 'null'); } catch (_) {}
    try { history.replaceState(null, '', REDIRECT + '#home'); } catch (_) { location.replace(REDIRECT + '#home'); }
    if (!pending || !code || !state || state !== pending.state) {
      try { sessionStorage.removeItem(PENDING); } catch (_) {}
      throw new Error('FOREVYE ID dönüş doğrulaması başarısız. Giriş işlemini yeniden başlat.');
    }
    var d = await rawPost('/identity/token/exchange', {
      code: code, verifier: pending.verifier, app: APP, redirect: REDIRECT, tokens: true
    });
    try { sessionStorage.removeItem(PENDING); } catch (_) {}
    accessToken = d.accessToken || '';
    remember(d.refreshToken || '');
    if (!accessToken || !refreshToken) throw new Error('FOREVYE ID uygulama oturumu vermedi.');
    return true;
  }
  async function init() {
    var shared = sharedId();
    if (shared) {
      await shared.ready;
      accessToken = shared.isAuthenticated() ? (await shared.getAccessToken(false) || '') : '';
      walletLinked = null;
      return !!accessToken;
    }
    if (!API) return false;
    var hadCallback = false;
    try { hadCallback = await callback(); }
    catch (e) { if (window.KR && KR.toast) KR.toast(e.message); return false; }
    if (hadCallback) return true;
    if (refreshToken) {
      try { await refresh(); return true; }
      catch (_) { accessToken = ''; remember(''); }
    }
    return false;
  }
  async function api(path, body, retry) {
    var shared = sharedId();
    if (shared) {
      await shared.ready;
      var bearer = await shared.getAccessToken(false);
      if (!bearer) throw new Error('Önce FOREVYE ID ile giriş yap.');
      try { return await rawPost(path, body, bearer); }
      catch (e) {
        if (e.status === 401 && retry !== false) {
          await shared.refresh();
          var nextBearer = await shared.getAccessToken(false);
          if (!nextBearer) throw new Error('FOREVYE ID oturumu yenilenemedi.');
          return rawPost(path, body, nextBearer);
        }
        throw e;
      }
    }
    if (!accessToken && refreshToken) await refresh();
    if (!accessToken) throw new Error('Önce FOREVYE ID ile giriş yap.');
    try { return await rawPost(path, body, accessToken); }
    catch (e) {
      if (e.status === 401 && retry !== false && refreshToken) {
        await refresh();
        return rawPost(path, body, accessToken);
      }
      throw e;
    }
  }
  async function login() {
    var shared = sharedId();
    if (shared) { await shared.ready; return shared.connect(); }
    if (!API) throw new Error('FOREVYE ID API adresi tanımlı değil.');
    var verifier = randomToken(48), state = randomToken(24), pkce = await challenge(verifier);
    try { sessionStorage.setItem(PENDING, JSON.stringify({ verifier: verifier, state: state })); }
    catch (_) { throw new Error('Güvenli giriş oturumu başlatılamadı. Tarayıcı depolamasına izin ver.'); }
    var q = new URLSearchParams({ app: APP, redirect: REDIRECT, state: state, challenge: pkce });
    location.href = ID_URL + '#/baglan?' + q.toString();
  }
  async function logout() {
    var shared = sharedId();
    if (shared) {
      try { await shared.disconnect(); } finally { accessToken = ''; remember(''); walletLinked = null; }
      return;
    }
    if (refreshToken) { try { await rawPost('/identity/app/revoke', { refreshToken: refreshToken }); } catch (_) {} }
    accessToken = ''; remember(''); walletLinked = null;
  }
  function loggedIn() { var shared = sharedId(); return shared ? shared.isAuthenticated() : (!!accessToken || !!refreshToken); }
  async function walletPayload() {
    if (walletLinked === null) {
      var status = await api('/api/npass/link/status', {});
      walletLinked = !!status.linked;
    }
    return walletLinked ? {} : { hesap: legacyPair() };
  }
  async function walletApi(path, body) {
    var extra = await walletPayload();
    var data = await api(path, Object.assign({}, body || {}, extra));
    walletLinked = true;
    return data;
  }
  function legacyPair() {
    try { var c = window.KR && KR.creds && KR.creds(); return c && c.id && c.token ? c.id + '.' + c.token : ''; }
    catch (_) { return ''; }
  }
  window.NPID = {
    init: init, login: login, logout: logout, api: api, isAuthenticated: loggedIn,
    legacyPair: legacyPair, refresh: refresh,
    sync: function (hint) { return walletApi('/api/npass/id/sync', { hint: hint || null }); },
    bankState: function () { return api('/api/npass/id/crystal/state', {}); },
    catalog: function () { return walletApi('/api/npass/id/subscriptions/catalog', {}); },
    subscriptionState: function () { return walletApi('/api/npass/id/subscriptions/state', {}); },
    purchase: function (productId, periods, idem) { return walletApi('/api/npass/id/subscriptions/purchase', { product_id: productId, periods: periods || 1, idem: idem }); },
    packPurchase: function (pack, cam, idem) { return walletApi('/api/npass/id/pack/purchase', { pack: pack, cam: cam, idem: idem }); },
    autoRenew: function (productId, enabled) { return walletApi('/api/npass/id/subscriptions/auto-renew', { product_id: productId, enabled: !!enabled }); },
    shareCode: function (productId) { return walletApi('/api/npass/id/subscriptions/share-code', { product_id: productId }); },
    passState: function () { return api('/api/npass/id/pass/state', {}); },
    passCatalog: function () { return api('/api/npass/id/pass/catalog', {}); },
    passPurchases: function (page, size) { return api('/api/npass/id/pass/purchases', { page: page || 0, size: size || 5 }); },
    passPurchase: function (pid, idem) { return api('/api/npass/id/pass/purchase', { pid: pid, idem: idem }); },
    passShareCreate: function (purchaseId, requestKey, maxUses, expiresInHours) {
      return api('/api/npass/id/pass/share/create', { purchase_id: purchaseId, request_key: requestKey, max_uses: maxUses, expires_in_hours: expiresInHours });
    },
    passShareRedeem: function (code) { return api('/api/npass/id/pass/share/redeem', { code: code }); },
    passShareRevoke: function (shareId) { return api('/api/npass/id/pass/share/revoke', { share_id: shareId }); }
  };
})();
