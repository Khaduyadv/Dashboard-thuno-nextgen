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
        form.reset(); last = '';
      } catch { say('Chưa gửi được. Bấm gửi lại (không bị ghi trùng).'); }
      finally { button.disabled = false; }
    });
  }
  start();
})();
