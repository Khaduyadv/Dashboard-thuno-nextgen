'use strict';
// Stand-alone entry page (also the fallback of the Dashboard's inline entry). The form itself lives in entry.js.
(() => {
  const $ = id => document.getElementById(id);
  let owner = null;  // {cskh, shop}: from the pickers, or from the person's confirmation when opened from the Dashboard
  const entry = window.NgEntry.mount($('entryForms'), { getOwner: () => owner, onSaved: () => { if (deep && fromDashboard) { $('after').hidden = false; $('after').scrollIntoView({ block: 'nearest' }); } } });
  const say = entry.say;
  const explain = window.ngExplain;
  let shops = [];
  function chosen() { owner = $('cskh').value && $('shop').value ? { cskh: $('cskh').value, shop: $('shop').value } : null; }
  function drawShops() {
    const term = $('shopSearch').value.trim().toLocaleLowerCase('vi'), keep = $('shop').value;
    const found = shops.filter(s => !term || s.shop_id.toLocaleLowerCase('vi').includes(term));
    $('shop').replaceChildren(new Option(shops.length ? `— chọn Shop (${found.length}) —` : '— chọn CSKH trước —', ''),
      ...found.map(s => new Option(s.area ? `${s.shop_id} · ${s.area}` : s.shop_id, s.shop_id)));
    if (found.some(s => s.shop_id === keep)) $('shop').value = keep;
    else if (found.length === 1 && term) $('shop').value = found[0].shop_id;
    chosen();
  }
  async function start() {
    try {
      const res = await window.NgEntry.staffNames();
      if (res.error) return say(explain(res.error));
      $('cskh').append(...res.staff.map(n => new Option(n, n)));
    } catch { say('Chưa kết nối được. Vui lòng tải lại trang.'); }
  }
  $('cskh').addEventListener('change', async () => {
    shops = []; $('shopSearch').value = ''; drawShops();
    if (!$('cskh').value) return;
    const wanted = $('cskh').value;
    try {
      const res = await window.NgEntry.shopsOf(wanted);
      if (wanted !== $('cskh').value) return;  // a slower answer for a previous choice
      if (res.error) return say(explain(res.error));
      shops = res.shops; say(''); drawShops();
    } catch { say('Chưa tải được danh sách Shop.'); }
  });
  $('shopSearch').addEventListener('input', drawShops);
  $('shop').addEventListener('change', chosen);
  // ---- Opened from the Dashboard (staff.html?shop=…). The address only names the Shop and the Dashboard view to return to;
  // it grants nothing. Who owns the Shop is read from the server's current assignment, the person confirms their own name
  // (no login), and every save is checked again by the server.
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
  function showPicker() { $('deep').hidden = true; $('picker').hidden = false; $('entry').hidden = false; $('after').hidden = true; deep = null; chosen(); }
  async function dashboardRow(shop) {
    const find = view => view && view.accounting ? (window.ngTable(view.accounting.shops).find(s => s.shop_id === shop) || null) : null;
    let row = null;
    try { row = find(JSON.parse(localStorage.getItem('ng-dashboard-v3'))); } catch { /* nothing kept */ }
    if (row) return row;
    try { const view = await window.ngCall('ng_dashboard_view', {}); if (!view.error) row = find(view); } catch { /* the hint is optional */ }
    return row;
  }
  async function openFromDashboard() {
    if (!wantShop) return;
    if (fromDashboard) { $('deepBack').href = backUrl(); $('deepBack').hidden = false; $('afterBack').href = backUrl(); }
    else $('afterBack').hidden = true;
    if (!/^[\p{L}\p{N} ._\-\/]{1,60}$/u.test(wantShop)) { say('Liên kết Shop không hợp lệ. Hãy chọn CSKH và Shop thủ công.'); return; }
    $('deep').hidden = false; $('picker').hidden = true; $('entry').hidden = true;
    $('deepShop').textContent = wantShop; $('deepAsk').textContent = 'Đang kiểm tra phân công hiện hành…';
    const row = await dashboardRow(wantShop), hint = row && row.cskh ? String(row.cskh).replace(/^CSKH:/, '') : '';
    const found = await window.NgEntry.findOwner(wantShop, hint);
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
    $('deepYes').onclick = async () => {
      deep = { cskh: found.cskh, shop: wantShop }; owner = deep;
      $('cskh').value = found.cskh;
      const res = await window.NgEntry.shopsOf(found.cskh); shops = res.shops || []; $('shopSearch').value = ''; drawShops(); $('shop').value = wantShop; owner = deep;
      $('deepAsk').textContent = 'Người nhập: ' + found.cskh;
      $('deepYes').hidden = true; $('deepNo').hidden = true; $('deepChange').hidden = false; $('entry').hidden = false; say('');
    };
    $('deepNo').onclick = () => { showPicker(); $('cskh').value = ''; shops = []; drawShops(); say(''); };
    $('deepChange').onclick = $('deepNo').onclick;
  }
  start().then(openFromDashboard);
})();
