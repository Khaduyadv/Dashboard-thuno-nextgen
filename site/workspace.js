'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const say = text => { $('msg').textContent = text; };
  const explain = code => window.NG_MESSAGES[code] || 'Không ghi nhận được: ' + code;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  $('payForm').date.max = today;
  let shops = [];
  const known = new Map();  // shop list per CSKH, kept while the page is open
  function drawShops() {
    const term = $('shopSearch').value.trim().toLocaleLowerCase('vi'), keep = $('shop').value;
    const found = shops.filter(s => !term || s.shop_id.toLocaleLowerCase('vi').includes(term));
    $('shop').replaceChildren(new Option(shops.length ? `— chọn shop (${found.length}) —` : '— chọn CSKH trước —', ''),
      ...found.map(s => new Option(s.area ? `${s.shop_id} · ${s.area}` : s.shop_id, s.shop_id)));
    if (found.some(s => s.shop_id === keep)) $('shop').value = keep;
    else if (found.length === 1 && term) $('shop').value = found[0].shop_id;
  }
  async function start() {
    try {
      const res = await window.ngCall('ng_ws_staff');
      if (res.error) return say(explain(res.error));
      $('cskh').append(...res.staff.map(n => new Option(n, n)));
    } catch { say('Chưa kết nối được. Vui lòng tải lại trang.'); }
  }
  $('cskh').addEventListener('change', async () => {
    shops = []; $('shopSearch').value = ''; drawShops();
    if (!$('cskh').value) return;
    const wanted = $('cskh').value;
    try {
      const res = known.get(wanted) || await window.ngCall('ng_ws_shops', { p_cskh: wanted });
      if (!res.error) known.set(wanted, res);
      if (wanted !== $('cskh').value) return;  // a slower answer for a previous choice
      if (res.error) return say(explain(res.error));
      shops = res.shops; say(''); drawShops();
    } catch { say('Chưa tải được danh sách shop.'); }
  });
  $('shopSearch').addEventListener('input', drawShops);
  for (const [tab, form] of [['tabPay', 'payForm'], ['tabPlan', 'planForm']]) {
    $(tab).addEventListener('click', () => {
      for (const [t, f] of [['tabPay', 'payForm'], ['tabPlan', 'planForm']]) { $(t).setAttribute('aria-selected', String(t === tab)); $(f).hidden = f !== form; }
      say('');
    });
  }
  const newId = () => crypto.randomUUID();
  for (const form of document.querySelectorAll('form.entry')) {
    let id = newId(), last = '';
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!$('cskh').value || !$('shop').value) return say('Hãy chọn CSKH và Shop.');
      const button = form.querySelector('button'); button.disabled = true;
      const body = { p_cskh: $('cskh').value, p_shop_id: $('shop').value, p_amount: form.amount.value, [form.dataset.date]: form.date.value };
      const signature = JSON.stringify(body);
      if (signature !== last) { id = newId(); last = signature; }  // same content keeps its id, so a retry cannot duplicate
      body.p_request_id = id;
      try {
        let res = await window.ngCall(form.dataset.fn, body);
        if (res.error === 'DUPLICATE_SUSPECTED') {
          $('dup').hidden = false; say(explain(res.error));
          const yes = await new Promise(done => { $('dupYes').onclick = () => done(true); $('dupNo').onclick = () => done(false); });
          $('dup').hidden = true;
          if (!yes) return say('Không ghi thêm.');
          res = await window.ngCall(form.dataset.fn, { ...body, p_confirm_duplicate: true });
        }
        if (res.error) return say(explain(res.error));
        say(res.status === 'ALREADY_RECORDED' ? 'Nội dung này đã được ghi nhận trước đó.'
          : (res.flags || []).includes('LATE_REPORT') ? 'Đã ghi nhận. Ngày thanh toán đã cũ nên được gắn cờ để kiểm tra.' : 'Đã ghi nhận.');
        form.reset(); last = ''; document.dispatchEvent(new Event('ng-saved'));
      } catch { say('Chưa gửi được. Bấm gửi lại (không bị ghi trùng).'); }
      finally { button.disabled = false; }
    });
  }
  // ---- Opened from the Dashboard (staff.html?shop=…). The address only names the Shop and the Dashboard view to return to;
  // it grants nothing. Who owns the Shop is read from the server's current assignment (ng_ws_shops), the person confirms
  // their own name (no login), and every save is checked again by the server (SHOP_NOT_ASSIGNED_TO_SELECTED_CSKH).
  const params = new URLSearchParams(location.search);
  const wantShop = (params.get('shop') || '').trim();
  const fromDashboard = params.get('from') === 'dashboard';
  const RETURN_KEYS = ['l', 's', 'q', 'k', 'a', 'pg'];
  function backUrl() {
    const q = new URLSearchParams();
    for (const key of RETURN_KEYS) { const v = params.get(key); if (v !== null && v.length <= 80) q.set(key, v); }
    if (wantShop) q.set('open', wantShop);
    return 'index.html' + (q.toString() ? '?' + q : '');
  }
  let deep = null;  // {cskh, shop} once the person confirmed
  function showPicker() {
    $('deep').hidden = true; $('picker').hidden = false; $('entry').hidden = false; $('after').hidden = true; deep = null;
  }
  async function dashboardRow(shop) {
    const find = view => view && view.accounting ? (window.ngTable(view.accounting.shops).find(s => s.shop_id === shop) || null) : null;
    let row = null;
    try { row = find(JSON.parse(localStorage.getItem('ng-dashboard-v3'))); } catch { /* nothing kept */ }
    if (row) return row;
    try { const view = await window.ngCall('ng_dashboard_view', {}); if (!view.error) row = find(view); } catch { /* the hint is optional */ }
    return row;
  }
  async function findOwner(shop, hint) {
    const names = [...$('cskh').options].map(o => o.value).filter(Boolean);
    const order = (hint && names.includes(hint) ? [hint, ...names.filter(n => n !== hint)] : names).slice(0, 20);
    for (const name of order) {
      let res = known.get(name);
      if (!res) { try { res = await window.ngCall('ng_ws_shops', { p_cskh: name }); } catch { return { error: 'UNREACHABLE' }; } }
      if (res.error) { if (res.error === 'RATE_LIMITED' || res.error === 'WORKSPACE_CLOSED') return { error: res.error }; continue; }
      known.set(name, res);
      if (res.shops.some(s => s.shop_id === shop)) return { cskh: name };
    }
    return null;
  }
  async function openFromDashboard() {
    if (!wantShop) return;
    if (fromDashboard) { $('deepBack').href = backUrl(); $('deepBack').hidden = false; $('afterBack').href = backUrl(); }
    else $('afterBack').hidden = true;
    if (!/^[\p{L}\p{N} ._\-\/]{1,60}$/u.test(wantShop)) { say('Liên kết Shop không hợp lệ. Hãy chọn CSKH và Shop thủ công.'); return; }
    $('deep').hidden = false; $('picker').hidden = true; $('entry').hidden = true;
    $('deepShop').textContent = wantShop; $('deepAsk').textContent = 'Đang kiểm tra phân công hiện hành…';
    const row = await dashboardRow(wantShop), hint = row && row.cskh ? String(row.cskh).replace(/^CSKH:/, '') : '';
    const found = await findOwner(wantShop, hint);
    if (!found || found.error) {
      showPicker(); $('deep').hidden = false;
      $('deepCskh').textContent = '—'; $('deepCbld').textContent = '—'; $('deepAsk').textContent = 'Chưa xác định được người phụ trách Shop này.';
      say(found && found.error ? (found.error === 'UNREACHABLE' ? 'Chưa kết nối được. Vui lòng tải lại trang.' : explain(found.error))
        : 'Không tìm thấy Shop này trong phân công hiện hành. Hãy chọn CSKH và Shop thủ công.');
      return;
    }
    $('deepCskh').textContent = found.cskh;
    $('deepCbld').textContent = row && row.cbld && hint === found.cskh ? row.cbld : '—';  // the Dashboard copy may be older than the assignment
    $('deepAsk').textContent = 'Xác nhận bạn là người nhập cho Shop này:';
    $('deepYes').textContent = 'Đúng, tôi là ' + found.cskh;
    $('deepYes').hidden = false; $('deepNo').hidden = false; $('deepChange').hidden = true;
    $('deepYes').onclick = () => {
      deep = { cskh: found.cskh, shop: wantShop };
      $('cskh').value = found.cskh; shops = known.get(found.cskh).shops; $('shopSearch').value = ''; drawShops(); $('shop').value = wantShop;
      $('deepAsk').textContent = 'Người nhập: ' + found.cskh;
      $('deepYes').hidden = true; $('deepNo').hidden = true; $('deepChange').hidden = false; $('entry').hidden = false; say('');
    };
    $('deepNo').onclick = () => { showPicker(); $('cskh').value = ''; shops = []; drawShops(); say(''); };
    $('deepChange').onclick = $('deepNo').onclick;
  }
  document.addEventListener('ng-saved', () => { if (deep && fromDashboard) { $('after').hidden = false; $('after').scrollIntoView({ block: 'nearest' }); } });
  start().then(openFromDashboard);
})();
