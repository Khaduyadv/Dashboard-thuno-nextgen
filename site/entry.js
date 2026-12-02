'use strict';
// One entry form for payments and plans, shared by the Dashboard Shop detail and the stand-alone page: one set of fields,
// one call path to the same server functions. The owner of a Shop is always decided by the server (ng_ws_shops, and again on save).
(() => {
  const digits = s => String(s ?? '').replace(/\D/g, '');
  const MAX_DIGITS = 13;
  const dots = d => d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fmtMoney = v => dots(digits(v).replace(/^0+(?=\d)/, '').slice(0, MAX_DIGITS));
  const fmtDate = v => { const d = digits(v).slice(0, 8); return d.slice(0, 2) + (d.length > 2 ? '/' + d.slice(2, 4) : '') + (d.length > 4 ? '/' + d.slice(4) : ''); };
  const isoToDmy = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
  const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const shiftIso = (iso, days) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  function dmyToIso(text) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text).trim());
    if (!m) return null;
    const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])], d = new Date(Date.UTC(year, month - 1, day));
    if (year < 2000 || year > 2100 || d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
    return `${m[3]}-${m[2]}-${m[1]}`;
  }
  // keep the caret after the same number of digits, so typing, deleting and editing in the middle never jump
  function retype(input, format) {
    const pos = input.selectionStart ?? input.value.length, left = digits(input.value.slice(0, pos)).length, text = format(input.value);
    if (text !== input.value) input.value = text;
    let seen = 0, at = 0;
    while (at < text.length && seen < left) { if (text[at] >= '0' && text[at] <= '9') seen++; at++; }
    try { input.setSelectionRange(at, at); } catch { /* no caret on this input */ }
  }
  // pasted text: "1.000.000", "1,000,000 đ", "1 000 000" are whole amounts; a nonzero fraction is refused, never silently rescaled
  function pastedAmount(text) {
    const t = String(text).replace(/[^\d.,\s]/g, '').replace(/\s+/g, '');
    if (!t) return { digits: '' };
    const m = /^([\d.,]*\d)[.,](\d{1,2})$/.exec(t);
    if (m) { if (/[1-9]/.test(m[2])) return { fraction: true }; return { digits: digits(m[1]) }; }
    return { digits: digits(t) };
  }
  function bindMoney(input, refuse) {
    input.addEventListener('input', () => retype(input, fmtMoney));
    input.addEventListener('paste', event => {
      const text = (event.clipboardData || window.clipboardData).getData('text');
      event.preventDefault();
      const got = pastedAmount(text);
      if (got.fraction) return refuse('Số tiền phải là số đồng nguyên, không có phần lẻ.');
      if (!got.digits) return;
      input.setRangeText(got.digits, input.selectionStart, input.selectionEnd, 'end');
      retype(input, fmtMoney);
    });
  }
  function bindDate(input) {
    input.addEventListener('input', () => retype(input, fmtDate));
    input.addEventListener('paste', event => {
      const text = String((event.clipboardData || window.clipboardData).getData('text')).trim();
      event.preventDefault();
      const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text), d = iso ? iso[3] + iso[2] + iso[1] : digits(text);
      input.setRangeText(d, input.selectionStart, input.selectionEnd, 'end');
      retype(input, fmtDate);
    });
  }
  const amountOf = input => digits(input.value).replace(/^0+(?=\d)/, '');

  // ---- who owns a Shop: read from the server's current assignment
  const cache = { staff: null, shops: new Map() };
  async function staffNames() {
    if (cache.staff) return { staff: cache.staff };
    const res = await window.ngCall('ng_ws_staff');
    if (!res.error) cache.staff = res.staff;
    return res.error ? { error: res.error } : { staff: res.staff };
  }
  async function shopsOf(name) {
    if (cache.shops.has(name)) return cache.shops.get(name);
    const res = await window.ngCall('ng_ws_shops', { p_cskh: name });
    if (!res.error) cache.shops.set(name, res);
    return res;
  }
  const STOP = new Set(['RATE_LIMITED', 'WORKSPACE_CLOSED']);
  async function findOwner(shop, hint) {
    try {
      if (hint) {
        const first = await shopsOf(hint);
        if (!first.error && first.shops.some(s => s.shop_id === shop)) return { cskh: hint };
        if (first.error && STOP.has(first.error)) return { error: first.error };
      }
      const list = await staffNames();
      if (list.error) return { error: list.error };
      const order = (hint && list.staff.includes(hint) ? [hint, ...list.staff.filter(n => n !== hint)] : list.staff).slice(0, 20);
      for (const name of order) {
        const res = await shopsOf(name);
        if (res.error) { if (STOP.has(res.error)) return { error: res.error }; continue; }
        if (res.shops.some(s => s.shop_id === shop)) return { cskh: name };
      }
      return null;
    } catch { return { error: 'UNREACHABLE' }; }
  }

  const TEMPLATE = `<div class="tabs" role="tablist"><button type="button" role="tab" id="tabPay" aria-selected="true" aria-controls="payForm">Khách báo đã thanh toán</button>
<button type="button" role="tab" id="tabPlan" aria-selected="false" aria-controls="planForm">Kế hoạch thu</button></div>
<form class="panel entry" id="payForm" data-kind="payment" data-fn="ng_ws_report_payment" data-date="p_reported_date" novalidate>
<label>Số tiền khách báo đã thanh toán (đồng)<input name="amount" inputmode="numeric" autocomplete="off" placeholder="Ví dụ: 12.500.000" required></label>
<label>Ngày khách báo thanh toán<input name="date" inputmode="numeric" autocomplete="off" placeholder="dd/mm/yyyy" maxlength="10" required></label>
<div class="chips"><button type="button" class="chip" data-day="0">Hôm nay</button><button type="button" class="chip" data-day="-1">Hôm qua</button></div>
<button type="submit">Ghi nhận thanh toán</button></form>
<form class="panel entry" id="planForm" data-kind="plan" data-fn="ng_ws_create_plan" data-date="p_expected_date" novalidate hidden>
<label>Số tiền dự kiến thu (đồng) — một đợt<input name="amount" inputmode="numeric" autocomplete="off" placeholder="Ví dụ: 12.500.000" required></label>
<label>Ngày dự kiến thu<input name="date" inputmode="numeric" autocomplete="off" placeholder="dd/mm/yyyy" maxlength="10" required></label>
<div class="chips"><button type="button" class="chip" data-day="0">Hôm nay</button><button type="button" class="chip" data-day="1">Ngày mai</button></div>
<button type="submit">Lưu kế hoạch thu</button></form>
<p id="msg" role="status" aria-live="polite"></p>
<div id="dup" class="panel" hidden><p>Đã có khoản cùng Shop, số tiền và ngày. Đây có phải một giao dịch <b>khác</b> không?</p><button type="button" id="dupYes">Đúng, ghi thêm</button>
<button type="button" id="dupNo" class="quiet">Không, bỏ qua</button></div>`;

  // host: element to fill. getOwner() -> {cskh, shop} or null. onSaved({kind, amount, iso, flags, already}).
  function mount(host, { getOwner, onSaved }) {
    host.classList.add('entry-box'); host.innerHTML = TEMPLATE;
    const $ = id => host.querySelector('#' + id), say = text => { $('msg').textContent = text; };
    const today = todayIso();
    for (const [tab, form] of [['tabPay', 'payForm'], ['tabPlan', 'planForm']]) {
      $(tab).addEventListener('click', () => {
        for (const [t, f] of [['tabPay', 'payForm'], ['tabPlan', 'planForm']]) { $(t).setAttribute('aria-selected', String(t === tab)); $(f).hidden = f !== form; }
        say('');
      });
    }
    for (const form of host.querySelectorAll('form.entry')) {
      bindMoney(form.amount, say); bindDate(form.date);
      form.querySelectorAll('.chip').forEach(chip => chip.addEventListener('click', () => { form.date.value = isoToDmy(shiftIso(today, Number(chip.dataset.day))); say(''); }));
      let id = crypto.randomUUID(), last = '';
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const who = getOwner();
        if (!who || !who.cskh || !who.shop) return say('Hãy chọn CSKH và Shop.');
        const amount = amountOf(form.amount), iso = dmyToIso(form.date.value);
        if (!amount || amount === '0') return say('Hãy nhập số tiền lớn hơn 0.');
        if (!iso) return say('Ngày không hợp lệ. Nhập theo dạng dd/mm/yyyy.');
        if (form.dataset.kind === 'payment' && iso > today) return say(window.ngExplain('REPORTED_DATE_IN_FUTURE'));
        const button = form.querySelector('button[type=submit]'); button.disabled = true;
        const body = { p_cskh: who.cskh, p_shop_id: who.shop, p_amount: amount, [form.dataset.date]: iso };
        const signature = JSON.stringify(body);
        if (signature !== last) { id = crypto.randomUUID(); last = signature; }  // same content keeps its id, so a retry cannot duplicate
        body.p_request_id = id;
        try {
          let res = await window.ngCall(form.dataset.fn, body);
          if (res.error === 'DUPLICATE_SUSPECTED') {
            $('dup').hidden = false; say('');
            const yes = await new Promise(done => { $('dupYes').onclick = () => done(true); $('dupNo').onclick = () => done(false); });
            $('dup').hidden = true;
            if (!yes) return say('Không ghi thêm.');
            res = await window.ngCall(form.dataset.fn, { ...body, p_confirm_duplicate: true });
          }
          if (res.error) return say(window.ngExplain(res.error));
          const already = res.status === 'ALREADY_RECORDED', flags = res.flags || [], what = form.dataset.kind === 'plan' ? 'kế hoạch thu' : 'khoản khách báo đã thanh toán';
          say(already ? 'Nội dung này đã được ghi nhận trước đó.'
            : flags.includes('LATE_REPORT') ? `Đã ghi nhận ${what} ${dots(amount)} đ ngày ${isoToDmy(iso)}. Ngày thanh toán đã cũ nên được gắn cờ để kiểm tra.`
              : `Đã ghi nhận ${what} ${dots(amount)} đ ngày ${isoToDmy(iso)}.`);
          form.reset(); last = '';
          if (onSaved) onSaved({ kind: form.dataset.kind, amount, iso, flags, already });
        } catch { say('Chưa gửi được. Bấm gửi lại (không bị ghi trùng).'); }
        finally { button.disabled = false; }
      });
    }
    return { say, focus: () => host.querySelector('#payForm [name=amount]').focus({ preventScroll: true }) };
  }
  window.NgEntry = Object.freeze({ mount, findOwner, staffNames, shopsOf, fmtMoney, fmtDate, dmyToIso, isoToDmy, pastedAmount });
})();
