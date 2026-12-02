'use strict';
// Monthly collection-plan report. Pure functions over what the public view already carries: it reads, groups and adds up.
// It defines no accounting rule and writes nothing. A figure the data does not carry is null and is never shown as 0.
(() => {
  const STATES = { UNRECONCILED: 'Chưa đối chiếu', CANDIDATE: 'Có ứng viên, chưa xác nhận', MATCHED: 'Đã xác nhận', PARTIAL: 'Xác nhận một phần', CONFLICT: 'Mâu thuẫn, cần xử lý' };
  const num = v => v === null || v === undefined || v === '' ? null : Number(v);
  const add = (a, b) => b === null ? a : (a === null ? b : a + b);
  const ratio = (n, d) => n !== null && d !== null && d > 0 ? n / d : null;
  const pad = n => String(n).padStart(2, '0');
  const monthOf = iso => String(iso || '').slice(0, 7);
  const dmy = iso => iso ? iso.split('-').reverse().join('/') : '';
  const daysIn = month => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const weekLabelOf = (month, w) => {
    const n = daysIn(month), a = (w - 1) * 7 + 1, b = w === 4 ? (n <= 28 ? n : 28) : w === 5 ? n : w * 7;
    return `Tuần ${w} (${pad(a)}–${pad(b)}/${month.slice(5)})`;
  };
  const weekIndex = (day, n) => day > 28 ? 5 : Math.ceil(day / 7);

  function months(plans, period, today) {
    const set = new Set([today.slice(0, 7)]); if (period) set.add(period);
    plans.forEach(p => { if (p.expected_date) set.add(monthOf(p.expected_date)); });
    return [...set].filter(Boolean).sort().reverse();
  }

  // input: { month, today, period, asOf, plans[], shops[], payments }
  function compute(input) {
    const { month, today } = input, period = input.period || null, hasSap = period === month;
    const shops = input.shops || [], byShop = new Map(shops.map(s => [s.shop_id, s]));
    const raw = (input.plans || []).filter(p => monthOf(p.expected_date) === month)
      .map(p => ({ shop: p.shop_id, date: p.expected_date, amount: Number(p.amount), cskhAt: p.cskh || '', cbldAt: p.cbld || '' }));
    // one owner per Shop: the one in force now, else the one recorded when the plan was made
    raw.forEach(p => { const s = byShop.get(p.shop); p.cskh = (s && s.cskh) || p.cskhAt; p.cbld = (s && s.cbld) || p.cbldAt; });
    raw.sort((a, b) => a.date.localeCompare(b.date) || a.shop.localeCompare(b.shop, 'vi') || a.amount - b.amount);
    const perShop = new Map();
    raw.forEach(p => { if (!perShop.has(p.shop)) perShop.set(p.shop, []); perShop.get(p.shop).push(p); });
    const same = new Map(); raw.forEach(p => { const k = p.shop + '|' + p.date + '|' + p.amount; same.set(k, (same.get(k) || 0) + 1); });
    const n = daysIn(month);
    raw.forEach(p => {
      const list = perShop.get(p.shop); p.nth = list.indexOf(p) + 1; p.of = list.length;
      p.day = Number(p.date.slice(8)); p.week = weekIndex(p.day, n); p.due = p.date <= today;
      p.dup = same.get(p.shop + '|' + p.date + '|' + p.amount) > 1;
    });

    // Shops the report covers: those with a person in charge, plus any Shop that already has a plan
    const owned = shops.filter(s => s.cskh && s.cbld);
    const cover = new Map(owned.map(s => [s.shop_id, s]));
    perShop.forEach((_, id) => { if (!cover.has(id)) { const p = perShop.get(id)[0]; cover.set(id, byShop.get(id) || { shop_id: id, cskh: p.cskh, cbld: p.cbld, kpi: null, result: null }); } });
    const rowsOf = [...cover.values()].map(s => {
      const list = perShop.get(s.shop_id) || [], plan = list.reduce((v, p) => v + p.amount, 0);
      const kpi = hasSap ? num(s.kpi) : null, result = hasSap ? num(s.result) : null;
      const owner = { cskh: s.cskh || (list[0] && list[0].cskh) || '', cbld: s.cbld || (list[0] && list[0].cbld) || '' };
      let status;
      if (!hasSap) status = list.length ? 'Đã lập kế hoạch · chưa có số SAP của tháng này' : 'Chưa lập kế hoạch';
      else if (!list.length) status = 'Chưa lập kế hoạch';
      else if (result === null) status = 'Chưa có số thu';
      else status = result >= plan ? 'Đạt kế hoạch' : 'Chưa đạt kế hoạch';
      return { shop: s.shop_id, ...owner, held: !!s.quarantined, items: list.length, plan: list.length ? plan : 0, kpi, result,
        diff: list.length && result !== null ? result - plan : null, progress: list.length ? ratio(result, plan) : null, status };
    }).sort((a, b) => a.cbld.localeCompare(b.cbld, 'vi') || a.cskh.localeCompare(b.cskh, 'vi') || a.shop.localeCompare(b.shop, 'vi'));

    const sumRows = rows => {
      const planned = rows.filter(r => r.items > 0);
      const plan = rows.reduce((v, r) => v + r.plan, 0), kpi = hasSap ? rows.reduce((v, r) => add(v, r.kpi), null) : null;
      const kpiPlanned = hasSap ? planned.reduce((v, r) => add(v, r.kpi), null) : null;
      const result = hasSap ? rows.reduce((v, r) => add(v, r.result), null) : null;
      const resultPlanned = hasSap ? planned.reduce((v, r) => add(v, r.result), null) : null;
      return { shops: rows.length, planned: planned.length, unplanned: rows.length - planned.length, items: rows.reduce((v, r) => v + r.items, 0), plan,
        kpi, coverage: ratio(plan, kpi), kpiShare: ratio(kpiPlanned, kpi), result, resultPlanned, progress: planned.length ? ratio(resultPlanned, plan) : null,
        achieved: hasSap ? planned.filter(r => r.status === 'Đạt kế hoạch').length : null };
    };
    const group = (rows, keyOf, label) => {
      const m = new Map(); rows.forEach(r => { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
      return [...m.entries()].map(([k, list]) => ({ ...label(list[0]), staff: new Set(list.map(r => r.cskh)).size, ...sumRows(list) }))
        .sort((a, b) => (a.cbld || '').localeCompare(b.cbld || '', 'vi') || (a.cskh || '').localeCompare(b.cskh || '', 'vi'));
    };
    const city = sumRows(rowsOf);
    const planTotal = raw.reduce((v, p) => v + p.amount, 0), dueTotal = raw.filter(p => p.due).reduce((v, p) => v + p.amount, 0);
    const days = []; const dm = new Map(); raw.forEach(p => { if (!dm.has(p.date)) dm.set(p.date, { date: p.date, items: 0, shops: new Set(), amount: 0 }); const d = dm.get(p.date); d.items++; d.shops.add(p.shop); d.amount += p.amount; });
    let run = 0; [...dm.values()].sort((a, b) => a.date.localeCompare(b.date)).forEach(d => { run += d.amount; days.push({ date: d.date, items: d.items, shops: d.shops.size, amount: d.amount, cumulative: run, due: d.date <= today }); });
    const weeks = []; for (let w = 1; w <= (n > 28 ? 5 : 4); w++) {
      const list = raw.filter(p => p.week === w); weeks.push({ week: w, label: weekLabelOf(month, w), items: list.length, shops: new Set(list.map(p => p.shop)).size, amount: list.reduce((v, p) => v + p.amount, 0), due: list.filter(p => p.due).reduce((v, p) => v + p.amount, 0) });
    }
    // declared payments: a separate layer, never added to the SAP figures. The public view carries totals by state only.
    let payments = null;
    const pay = input.payments;
    if (pay && Array.isArray(pay.items)) {
      const items = pay.items.filter(i => monthOf(i.reported_date) === month);
      const m = new Map(); items.forEach(i => { const s = i.state || 'UNRECONCILED'; const r = m.get(s) || { state: s, count: 0, amount: 0, matched: 0 }; r.count++; r.amount += Number(i.amount); r.matched += Number(i.matched_amount || 0); m.set(s, r); });
      payments = { scope: 'MONTH', rows: [...m.values()], byShop: new Map() };
      items.forEach(i => payments.byShop.set(i.shop_id, (payments.byShop.get(i.shop_id) || 0) + Number(i.amount)));
    } else if (pay && Array.isArray(pay.totals)) {
      payments = { scope: 'ALL_TIME', rows: pay.totals.map(t => ({ state: t.state, count: Number(t.count), amount: Number(t.amount), matched: Number(t.matched_amount || 0) })), byShop: null };
    }
    if (payments) { payments.rows.forEach(r => { r.name = STATES[r.state] || 'Khác'; }); payments.total = payments.rows.reduce((v, r) => ({ count: v.count + r.count, amount: v.amount + r.amount, matched: v.matched + r.matched }), { count: 0, amount: 0, matched: 0 }); }
    return { month, today, period, hasSap, asOf: input.asOf || null, items: raw, rows: rowsOf, city: { ...city, planTotal, dueTotal, dueShare: ratio(dueTotal, planTotal) },
      byCbld: group(rowsOf, r => r.cbld, r => ({ cbld: r.cbld })), byCskh: group(rowsOf, r => r.cbld + '\u0001' + r.cskh, r => ({ cbld: r.cbld, cskh: r.cskh })), days, weeks, payments };
  }

  const NOTES = [
    'Kế hoạch là dự kiến của CSKH, chưa phải số đã thu. Số kế toán (SAP) và số khách báo đã thanh toán được tách riêng, không cộng vào nhau.',
    'Thực thu SAP = “Thu tính KPI” của kỳ kế toán, chỉ so sánh được khi tháng báo cáo trùng kỳ kế toán.',
    'Tiến độ = Thu tính KPI của các Shop đã lập kế hoạch / Tổng kế hoạch của các Shop đó. Shop đạt khi thu tính KPI không thấp hơn tổng kế hoạch của Shop.',
    'Bao phủ KPI = Tổng kế hoạch / KPI tháng. Tỷ trọng KPI có kế hoạch = KPI của các Shop đã lập kế hoạch / KPI tháng.',
    'Shop cần lập kế hoạch: Shop trong phạm vi đã có CBLĐ và CSKH phụ trách, cộng Shop đã có kế hoạch.',
    'Tuần chia theo ngày: 1–7, 8–14, 15–21, 22–28, và 29 đến hết tháng.',
    'Một Shop có thể có nhiều đợt thu trong tháng. Đợt trùng ngày và số tiền chỉ có khi người nhập đã xác nhận ghi thêm.'
  ];

  // ---- Excel sheets (values only)
  function sheets(r, meta) {
    const P = (v, k) => ({ v, k }), money = v => v === null ? null : P(v, 'money'), pct = v => v === null ? null : P(v, 'pct'), head = list => list.map(h => P(h, 'head'));
    const mm = r.month.split('-').reverse().join('/');
    const title = (text, sub) => [[P(text, 'title')], [P(sub, 'note')], []];
    const sap = r.hasSap ? `Số SAP kỳ ${mm}${r.asOf ? ' tại ngày ' + dmy(r.asOf) : ''}` : `Chưa có số SAP của tháng ${mm} (số SAP mới nhất thuộc kỳ ${r.period ? r.period.split('-').reverse().join('/') : '—'})`;
    const sub = `${meta.channel} · ${sap} · Lập ngày ${dmy(r.today)}`;
    const c = r.city, none = 'Chưa có';
    const s1 = title(`Kế hoạch thu nợ tháng ${mm} · Toàn Ocean City`, sub);
    s1.push(head(['Chỉ tiêu', 'Giá trị']),
      ['Tổng kế hoạch thu (đ)', P(c.planTotal, 'moneyb')], ['Số đợt kế hoạch', P(c.items, 'bold')], ['Số Shop cần lập kế hoạch', P(c.shops, 'bold')],
      ['Shop đã lập kế hoạch', P(c.planned, 'bold')], ['Shop chưa lập kế hoạch', P(c.unplanned, 'bold')],
      ['KPI tháng (đ)', c.kpi === null ? none : P(c.kpi, 'moneyb')], ['Bao phủ KPI (Kế hoạch / KPI)', c.coverage === null ? none : P(c.coverage, 'pctb')],
      ['Tỷ trọng KPI có kế hoạch', c.kpiShare === null ? none : P(c.kpiShare, 'pctb')],
      ['Kế hoạch đến hạn tính đến ' + dmy(r.today) + ' (đ)', P(c.dueTotal, 'moneyb')], ['Tỷ lệ kế hoạch đến hạn', c.dueShare === null ? none : P(c.dueShare, 'pctb')],
      ['Thu tính KPI (SAP) của Shop có kế hoạch (đ)', c.resultPlanned === null ? none : P(c.resultPlanned, 'moneyb')],
      ['Tiến độ thực hiện kế hoạch', c.progress === null ? none : P(c.progress, 'pctb')],
      ['Shop đạt kế hoạch', c.achieved === null ? none : P(c.achieved, 'bold')], []);
    s1.push([P('Theo tuần', 'bold')], head(['Tuần', 'Số đợt', 'Số Shop', 'Kế hoạch (đ)', 'Đến hạn (đ)']));
    r.weeks.forEach(w => s1.push([w.label, w.items, w.shops, money(w.amount), money(w.due)]));
    s1.push([P('Cộng tháng', 'bold'), P(c.items, 'bold'), P(c.planned, 'bold'), P(c.planTotal, 'moneyb'), P(c.dueTotal, 'moneyb')], []);
    s1.push([P('Theo ngày dự kiến thu', 'bold')], head(['Ngày', 'Số đợt', 'Số Shop', 'Kế hoạch (đ)', 'Lũy kế (đ)', 'Đến hạn']));
    r.days.forEach(d => s1.push([P(d.date, 'date'), d.items, d.shops, money(d.amount), money(d.cumulative), d.due ? 'Đến hạn' : 'Chưa đến hạn']));
    s1.push([]);
    s1.push([P('Khách báo đã thanh toán (CSKH khai báo) — tách riêng, không cộng vào thực thu SAP', 'bold')]);
    if (r.payments) {
      s1.push([P(r.payments.scope === 'MONTH' ? `Khai báo có ngày trong tháng ${mm}` : 'Bản công khai chỉ có tổng khai báo theo trạng thái, chưa tách theo tháng', 'note')],
        head(['Đối chiếu', 'Số khoản', 'Số tiền khai báo (đ)', 'Đã xác nhận với SAP (đ)']));
      r.payments.rows.forEach(x => s1.push([x.name, x.count, money(x.amount), money(x.matched)]));
      s1.push([P('Cộng', 'bold'), P(r.payments.total.count, 'bold'), P(r.payments.total.amount, 'moneyb'), P(r.payments.total.matched, 'moneyb')]);
    } else s1.push(['Chưa có số liệu khai báo.']);
    s1.push([], [P('Quy ước', 'bold')], ...NOTES.map(t => [P(t, 'note')]));
    const out = [{ name: 'Tổng hợp Ocean City', rows: s1, cols: [52, 20, 20, 22, 22, 18] }];

    // CBLĐ sheet: name col + Số CSKH ; CSKH sheet: CBLĐ + CSKH
    const lead = title(`Kế hoạch thu tháng ${mm} · Theo CBLĐ`, sub);
    lead.push(head(['CBLĐ', 'Số CSKH', 'Shop cần lập KH', 'Đã lập KH', 'Chưa lập KH', 'Số đợt', 'Tổng kế hoạch (đ)', 'KPI tháng (đ)', 'Bao phủ KPI', 'Tỷ trọng KPI có KH', 'Thu tính KPI Shop có KH (đ)', 'Tiến độ', 'Shop đạt KH']));
    r.byCbld.forEach(g => lead.push([g.cbld, g.staff, g.shops, g.planned, g.unplanned, g.items, money(g.plan), money(g.kpi), pct(g.coverage), pct(g.kpiShare), money(g.resultPlanned), pct(g.progress), g.achieved]));
    lead.push([P('Toàn Ocean City', 'bold'), r.byCskh.length, c.shops, c.planned, c.unplanned, c.items, money(c.plan), money(c.kpi), pct(c.coverage), pct(c.kpiShare), money(c.resultPlanned), pct(c.progress), c.achieved]);
    out.push({ name: 'Theo CBLĐ', rows: lead, cols: [28, 10, 14, 12, 12, 10, 20, 20, 12, 14, 22, 11, 11], freeze: 4 });
    const staff = title(`Kế hoạch thu tháng ${mm} · Theo CSKH`, sub);
    staff.push(head(['CBLĐ', 'CSKH', 'Shop cần lập KH', 'Đã lập KH', 'Chưa lập KH', 'Số đợt', 'Tổng kế hoạch (đ)', 'KPI tháng (đ)', 'Bao phủ KPI', 'Tỷ trọng KPI có KH', 'Thu tính KPI Shop có KH (đ)', 'Tiến độ', 'Shop đạt KH']));
    r.byCskh.forEach(g => staff.push([g.cbld, g.cskh, g.shops, g.planned, g.unplanned, g.items, money(g.plan), money(g.kpi), pct(g.coverage), pct(g.kpiShare), money(g.resultPlanned), pct(g.progress), g.achieved]));
    staff.push([P('Toàn Ocean City', 'bold'), '', c.shops, c.planned, c.unplanned, c.items, money(c.plan), money(c.kpi), pct(c.coverage), pct(c.kpiShare), money(c.resultPlanned), pct(c.progress), c.achieved]);
    out.push({ name: 'Theo CSKH', rows: staff, cols: [28, 28, 14, 12, 12, 10, 20, 20, 12, 14, 22, 11, 11], freeze: 4 });

    const det = title(`Kế hoạch thu tháng ${mm} · Chi tiết từng Shop, từng đợt`, sub);
    const hrow = det.length + 1;
    det.push(head(['STT', 'Ngày dự kiến thu', 'Tuần', 'CBLĐ', 'CSKH phụ trách', 'CSKH khi lập', 'Shop', 'Đợt thứ', 'Số tiền dự kiến (đ)', 'Tình trạng', 'Lưu ý']));
    r.items.forEach((p, i) => det.push([i + 1, P(p.date, 'date'), weekLabelOf(r.month, p.week), p.cbld, p.cskh, p.cskhAt || p.cskh, p.shop, `${p.nth}/${p.of}`, money(p.amount), p.due ? 'Đến hạn' : 'Chưa đến hạn',
      p.dup ? 'Trùng ngày và số tiền với đợt khác của Shop (đã xác nhận ghi thêm)' : null]));
    det.push([P('Cộng', 'bold'), '', '', '', '', '', '', P(r.items.length + ' đợt', 'bold'), P(c.planTotal, 'moneyb')]);
    out.push({ name: 'Kế hoạch chi tiết', rows: det, cols: [7, 16, 20, 26, 26, 26, 18, 9, 20, 15, 52], freeze: hrow, filterRow: hrow });

    const trk = title(`Theo dõi kế hoạch và thực hiện · tháng ${mm}`, sub);
    const th = trk.length + 1, showPay = r.payments && r.payments.byShop;
    trk.push(head(['CBLĐ', 'CSKH', 'Shop', 'Số đợt', 'Kế hoạch (đ)', 'KPI tháng (đ)', 'Thu tính KPI SAP (đ)', 'Thực thu − Kế hoạch (đ)', 'Tiến độ', 'Tình trạng', ...(showPay ? ['Khách báo thanh toán (đ) — tách riêng'] : [])]));
    r.rows.forEach(x => trk.push([x.cbld, x.cskh, x.shop, x.items, money(x.items ? x.plan : null), money(x.kpi), money(x.result), money(x.diff), pct(x.progress), x.status + (x.held ? ' · đang cách ly' : ''),
      ...(showPay ? [money(r.payments.byShop.get(x.shop) ?? null)] : [])]));
    trk.push([P('Cộng', 'bold'), '', '', P(c.items, 'bold'), P(c.plan, 'moneyb'), c.kpi === null ? '' : P(c.kpi, 'moneyb'), c.result === null ? '' : P(c.result, 'moneyb')]);
    out.push({ name: 'Theo dõi thực hiện', rows: trk, cols: [26, 26, 18, 9, 20, 20, 22, 22, 11, 44, 26], freeze: th, filterRow: th });
    return out;
  }
  const api = { compute, sheets, months, NOTES, weekLabelOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.NgPlanReport = api;
})();
