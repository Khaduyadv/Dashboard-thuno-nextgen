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
  const vnTime = iso => { if (!iso) return ''; const d = new Date(new Date(iso).getTime() + 7 * 3600e3), q = n => String(n).padStart(2, '0'); return `${q(d.getUTCDate())}/${q(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${q(d.getUTCHours())}:${q(d.getUTCMinutes())}`; };
  const weekIndex = (day, n) => day > 28 ? 5 : Math.ceil(day / 7);

  function months(plans, period, today) {
    const set = new Set([today.slice(0, 7)]); if (period) set.add(period);
    plans.forEach(p => { if (p.expected_date) set.add(monthOf(p.expected_date)); });
    return [...set].filter(Boolean).sort().reverse();
  }

  const KIND = { CREATED: 'Bổ sung', CHANGED: 'Điều chỉnh', CANCELLED: 'Hủy' };
  // input: { month, today, period, asOf, plans[] (the plan shown), baseline[] (V1) | null, current[] (in force now), history[], versions[], selectedLabel, shops[] (every in-scope Shop), payments }
  function compute(input) {
    const { month, today } = input, period = input.period || null, hasSap = period === month;
    const shops = input.shops || [], byShop = new Map(shops.map(s => [s.shop_id, s]));
    const ownerOf = p => { const s = byShop.get(p.shop); p.cskh = (s && s.cskh) || p.cskhAt; p.cbld = (s && s.cbld) || p.cbldAt; return p; };
    const rawOf = list => (list || []).filter(p => monthOf(p.expected_date) === month)
      .map(p => ownerOf({ shop: p.shop_id, date: p.expected_date, amount: Number(p.amount), cskhAt: p.cskh || '', cbldAt: p.cbld || '' }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.shop.localeCompare(b.shop, 'vi') || a.amount - b.amount);
    const raw = rawOf(input.plans), baseRaw = input.baseline ? rawOf(input.baseline) : null, curRaw = input.current ? rawOf(input.current) : raw;
    const perShop = new Map();
    raw.forEach(p => { if (!perShop.has(p.shop)) perShop.set(p.shop, []); perShop.get(p.shop).push(p); });
    const same = new Map(); raw.forEach(p => { const k = p.shop + '|' + p.date + '|' + p.amount; same.set(k, (same.get(k) || 0) + 1); });
    const n = daysIn(month);
    raw.forEach(p => {
      const list = perShop.get(p.shop); p.nth = list.indexOf(p) + 1; p.of = list.length;
      p.day = Number(p.date.slice(8)); p.week = weekIndex(p.day, n); p.due = p.date <= today;
      p.dup = same.get(p.shop + '|' + p.date + '|' + p.amount) > 1;
    });
    const planBy = list => { const m = new Map(); (list || []).forEach(p => m.set(p.shop, (m.get(p.shop) || 0) + p.amount)); return m; };
    const mBase = baseRaw ? planBy(baseRaw) : null, mCur = planBy(curRaw), mSel = planBy(raw);
    const weekOf = p => weekIndex(Number(p.date.slice(8)), n);

    // Shops the report covers: every in-scope Shop with a person in charge, plus any Shop that has a plan in one of the three plans.
    // A Shop outside the KPI scope that has a plan is listed apart: it has no KPI and no SAP figure, so it never enters a ratio.
    const owned = shops.filter(s => s.cskh && s.cbld);
    const cover = new Map(owned.map(s => [s.shop_id, s]));
    const planned = new Set([...mSel.keys(), ...mCur.keys(), ...(mBase ? mBase.keys() : [])]);
    const firstOwner = id => [...raw, ...(baseRaw || []), ...curRaw].find(p => p.shop === id);
    planned.forEach(id => { if (!cover.has(id)) { const p = firstOwner(id), s = byShop.get(id); cover.set(id, s ? { ...s, cskh: s.cskh || p.cskh, cbld: s.cbld || p.cbld } : { shop_id: id, cskh: p.cskh, cbld: p.cbld, kpi: null, result: null, outside: true }); } });
    const rowsOf = [...cover.values()].map(s => {
      const list = perShop.get(s.shop_id) || [], plan = list.reduce((v, p) => v + p.amount, 0), outside = !!s.outside;
      const kpi = hasSap && !outside ? num(s.kpi) : null, result = hasSap && !outside ? num(s.result) : null;
      const owner = { cskh: s.cskh || (list[0] && list[0].cskh) || '', cbld: s.cbld || (list[0] && list[0].cbld) || '' };
      let status;
      if (outside) status = list.length ? 'Ngoài phạm vi KPI · không có số SAP để so sánh' : 'Ngoài phạm vi KPI';
      else if (!hasSap) status = list.length ? 'Đã lập kế hoạch · chưa có số SAP của tháng này' : 'Chưa lập kế hoạch';
      else if (!list.length) status = 'Chưa lập kế hoạch';
      else if (result === null) status = 'Chưa có số thu';
      else status = result >= plan ? 'Đạt kế hoạch' : 'Chưa đạt kế hoạch';
      return { shop: s.shop_id, ...owner, outside, held: !!s.quarantined, items: list.length, plan: list.length ? plan : 0, kpi, result,
        planBase: mBase ? (mBase.get(s.shop_id) || 0) : null, planCur: mCur.get(s.shop_id) || 0,
        diff: list.length && result !== null ? result - plan : null, progress: list.length ? ratio(result, plan) : null, status };
    }).sort((a, b) => a.cbld.localeCompare(b.cbld, 'vi') || a.cskh.localeCompare(b.cskh, 'vi') || a.shop.localeCompare(b.shop, 'vi'));

    // One summary of a set of Shops for one plan (pf gives the plan amount of a Shop). Ratios use only Shops inside the KPI scope:
    //   coverage = plan of in-scope Shops / KPI of in-scope Shops;  progress = SAP result of planned in-scope Shops / plan of those Shops.
    const sumRows = (rows, pf, kpiAll) => {
      const inS = rows.filter(r => !r.outside), out = rows.filter(r => r.outside), pl = inS.filter(r => pf(r) > 0);
      const plan = rows.reduce((v, r) => v + pf(r), 0), planScoped = inS.reduce((v, r) => v + pf(r), 0);
      const kpi = hasSap ? (kpiAll !== undefined ? kpiAll : inS.reduce((v, r) => add(v, r.kpi), null)) : null;
      const kpiPlanned = hasSap ? pl.reduce((v, r) => add(v, r.kpi), null) : null;
      const result = hasSap ? inS.reduce((v, r) => add(v, r.result), null) : null, resultPlanned = hasSap ? pl.reduce((v, r) => add(v, r.result), null) : null;
      const withSap = pl.filter(r => r.result !== null);
      return { shops: inS.length, planned: pl.length, unplanned: inS.length - pl.length, outsidePlanned: out.filter(r => pf(r) > 0).length, outsidePlan: plan - planScoped,
        items: rows.reduce((v, r) => v + r.items, 0), plan, planScoped, kpi, coverage: ratio(planScoped, kpi), kpiShare: ratio(kpiPlanned, kpi), result, resultPlanned,
        progress: pl.length && withSap.length === pl.length ? ratio(resultPlanned, planScoped) : (pl.length && hasSap ? ratio(resultPlanned, withSap.reduce((v, r) => v + pf(r), 0)) : null),
        achieved: hasSap ? pl.filter(r => r.result !== null && r.result >= pf(r)).length : null };
    };
    const cityKpi = hasSap ? shops.reduce((v, s) => add(v, num(s.kpi)), null) : null;
    const noOwner = shops.filter(s => !(s.cskh && s.cbld));
    const sel = r => r.plan, cur = r => r.planCur, base = r => r.planBase;
    const group = (rows, keyOf, label) => {
      const m = new Map(); rows.forEach(r => { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
      return [...m.entries()].map(([k, list]) => ({ ...label(list[0]), staff: new Set(list.map(r => r.cskh)).size, ...sumRows(list, sel),
        cmp: { base: mBase ? sumRows(list, base) : null, sel: sumRows(list, sel), cur: sumRows(list, cur) } }))
        .sort((a, b) => (a.cbld || '').localeCompare(b.cbld || '', 'vi') || (a.cskh || '').localeCompare(b.cskh || '', 'vi'));
    };
    const city = sumRows(rowsOf, sel, cityKpi);
    const planTotal = raw.reduce((v, p) => v + p.amount, 0), dueTotal = raw.filter(p => p.due).reduce((v, p) => v + p.amount, 0);
    const days = []; const dm = new Map(); raw.forEach(p => { if (!dm.has(p.date)) dm.set(p.date, { date: p.date, items: 0, shops: new Set(), amount: 0 }); const d = dm.get(p.date); d.items++; d.shops.add(p.shop); d.amount += p.amount; });
    let run = 0; [...dm.values()].sort((a, b) => a.date.localeCompare(b.date)).forEach(d => { run += d.amount; days.push({ date: d.date, items: d.items, shops: d.shops.size, amount: d.amount, cumulative: run, due: d.date <= today }); });
    const sumW = (list, w) => list.filter(p => weekOf(p) === w).reduce((v, p) => v + p.amount, 0);
    const weeks = []; for (let w = 1; w <= (n > 28 ? 5 : 4); w++) {
      const list = raw.filter(p => p.week === w);
      weeks.push({ week: w, label: weekLabelOf(month, w), items: list.length, shops: new Set(list.map(p => p.shop)).size, amount: list.reduce((v, p) => v + p.amount, 0), due: list.filter(p => p.due).reduce((v, p) => v + p.amount, 0),
        base: baseRaw ? sumW(baseRaw, w) : null, cur: sumW(curRaw, w) });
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
    // history of adding, changing and cancelling: the events the caller passes, oldest first. The amount effect of one event is its own change.
    const history = (input.history || []).map(e => {
      const prev = e.prev_amount === null || e.prev_amount === undefined ? null : Number(e.prev_amount), amount = Number(e.amount);
      const effect = e.event_type === 'CREATED' ? amount : e.event_type === 'CHANGED' ? amount - (prev === null ? 0 : prev) : -(prev === null ? amount : prev);
      return { seq: Number(e.seq), at: e.recorded_utc, kind: KIND[e.event_type] || e.event_type, type: e.event_type, shop: e.shop_id, plan: e.plan_id, cskh: e.cskh || '', cbld: e.cbld || '', source: e.source === 'ADMIN' ? 'Quản trị viên' : 'CSKH',
        amount, date: e.expected_date, prevAmount: prev, prevDate: e.prev_date || null, effect };
    }).sort((a, b) => a.seq - b.seq);
    const hist = { added: history.filter(h => h.type === 'CREATED').length, changed: history.filter(h => h.type === 'CHANGED').length, cancelled: history.filter(h => h.type === 'CANCELLED').length };
    const scenarios = { base: mBase ? sumRows(rowsOf, base, cityKpi) : null, sel: sumRows(rowsOf, sel, cityKpi), cur: sumRows(rowsOf, cur, cityKpi) };
    return { month, today, period, hasSap, asOf: input.asOf || null, items: raw, rows: rowsOf, city: { ...city, planTotal, dueTotal, dueShare: ratio(dueTotal, planTotal), noOwnerShops: noOwner.length, noOwnerKpi: hasSap ? noOwner.reduce((v, s) => add(v, num(s.kpi)), null) : null },
      byCbld: group(rowsOf, r => r.cbld, r => ({ cbld: r.cbld })), byCskh: group(rowsOf, r => r.cbld + '\u0001' + r.cskh, r => ({ cbld: r.cbld, cskh: r.cskh })), days, weeks, payments,
      versions: input.versions || [], selectedLabel: input.selectedLabel || 'Kế hoạch hiện hành', scenarios, hasBase: !!mBase, history, hist };
  }

  const NOTES = [
    'Kế hoạch là dự kiến của CSKH, chưa phải số đã thu. Số kế toán (SAP) và số khách báo đã thanh toán được tách riêng, không cộng vào nhau.',
    'Thực thu SAP = “Thu tính KPI” của kỳ kế toán, chỉ so sánh được khi tháng báo cáo trùng kỳ kế toán. Chưa có số thì ghi “Chưa có”, không tính bằng 0.',
    'Phạm vi Shop: Shop trong phạm vi KPI (IN_SCOPE) của kỳ kế toán đang hiển thị. “Shop cần lập kế hoạch” là Shop trong phạm vi đã có CBLĐ và CSKH phụ trách, cộng Shop trong phạm vi đã có kế hoạch. Shop ngoài phạm vi KPI có kế hoạch được liệt kê riêng, không có KPI và SAP nên không vào mẫu số hay tử số của tỷ lệ nào.',
    'Bao phủ KPI = Tổng kế hoạch của Shop trong phạm vi / Tổng KPI của toàn bộ Shop trong phạm vi (cùng mẫu số với KPI tổng trên Dashboard, kể cả Shop chưa có người phụ trách). Khi lọc theo CBLĐ hoặc CSKH, mẫu số là KPI của các Shop thuộc bộ lọc.',
    'Tiến độ = Thu tính KPI của các Shop trong phạm vi đã lập kế hoạch / Tổng kế hoạch của chính các Shop đó. Shop đạt khi thu tính KPI không thấp hơn tổng kế hoạch của Shop. Shop chưa có số thu SAP được loại khỏi cả tử số lẫn mẫu số, không tính như thu bằng 0.',
    'Tỷ trọng KPI có kế hoạch = KPI của các Shop đã lập kế hoạch / KPI tháng.',
    'Kế hoạch ban đầu V1 là bản kế hoạch được Giám đốc chốt đầu tiên của tháng; bản đã chốt không bị sửa hay xóa. Kế hoạch hiện hành là các đợt đang hiệu lực. Sau khi chốt, CSKH vẫn nhập thêm, điều chỉnh và hủy theo quy tắc hiện hành.',
    'Chênh lệch = Kế hoạch hiện hành − Kế hoạch ban đầu V1 (dương là tăng). Tỷ lệ hoàn thành của từng bản tính theo cùng công thức tiến độ trên các Shop có kế hoạch trong bản đó.',
    'Tuần chia theo ngày: 1–7, 8–14, 15–21, 22–28, và 29 đến hết tháng.',
    'Một Shop có thể có nhiều đợt thu trong tháng. Đợt trùng ngày và số tiền chỉ có khi người nhập đã xác nhận ghi thêm.'
  ];

  // ---- Excel sheets (values only)
  function sheets(r, meta) {
    const P = (v, k) => ({ v, k }), money = v => v === null ? null : P(v, 'money'), pct = v => v === null ? null : P(v, 'pct'), head = list => list.map(h => P(h, 'head'));
    const mm = r.month.split('-').reverse().join('/');
    const title = (text, sub) => [[P(text, 'title')], [P(sub, 'note')], []];
    const sap = r.hasSap ? `Số SAP kỳ ${mm}${r.asOf ? ' tại ngày ' + dmy(r.asOf) : ''}` : `Chưa có số SAP của tháng ${mm} (số SAP mới nhất thuộc kỳ ${r.period ? r.period.split('-').reverse().join('/') : '—'})`;
    const scope = meta.scope || 'Toàn Ocean City', ver = r.selectedLabel;
    const sub = `${meta.channel} · ${sap} · Lập ngày ${dmy(r.today)}`;
    const c = r.city, none = 'Chưa có';
    const s1 = title(`Kế hoạch thu nợ tháng ${mm} · ${scope}`, sub);
    s1.push(head(['Chỉ tiêu', 'Giá trị']), ['Phạm vi xuất', scope], ['Phiên bản kế hoạch', ver],
      ['Tổng kế hoạch thu (đ)', P(c.planTotal, 'moneyb')], ['Kế hoạch của Shop trong phạm vi (đ)', P(c.planScoped, 'moneyb')], ['Số đợt kế hoạch', P(c.items, 'bold')], ['Số Shop cần lập kế hoạch', P(c.shops, 'bold')],
      ['Shop đã lập kế hoạch', P(c.planned, 'bold')], ['Shop chưa lập kế hoạch', P(c.unplanned, 'bold')],
      ['KPI tháng của Shop trong phạm vi (đ)', c.kpi === null ? none : P(c.kpi, 'moneyb')], ['Shop trong phạm vi chưa có người phụ trách', P(c.noOwnerShops, 'bold')],
      ['Kế hoạch Shop ngoài phạm vi KPI (đ)', P(c.outsidePlan, 'moneyb')], ['Số Shop ngoài phạm vi KPI có kế hoạch', P(c.outsidePlanned, 'bold')], ['Bao phủ KPI (Kế hoạch / KPI)', c.coverage === null ? none : P(c.coverage, 'pctb')],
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
    s1.push([], [P('Các phiên bản kế hoạch đã chốt của tháng', 'bold')]);
    if (r.versions.length) { s1.push(head(['Phiên bản', 'Thời điểm chốt', 'Người chốt', 'Số đợt', 'Tổng kế hoạch (đ)', 'Lý do']));
      r.versions.forEach(v => s1.push([`V${v.version}`, vnTime(v.locked_utc), v.locked_by, v.item_count, money(Number(v.total_amount)), v.reason])); }
    else s1.push(['Tháng này chưa có bản chốt. Kế hoạch ban đầu V1 sẽ có khi Giám đốc chốt.']);
    s1.push([], [P('Quy ước', 'bold')], ...NOTES.map(t => [P(t, 'note')]));
    const out = [{ name: 'Tổng hợp Ocean City', rows: s1, cols: [52, 20, 20, 22, 22, 18] }];

    // CBLĐ sheet: name col + Số CSKH ; CSKH sheet: CBLĐ + CSKH
    const lead = title(`Kế hoạch thu tháng ${mm} · Theo CBLĐ · ${scope} · ${ver}`, sub);
    lead.push(head(['CBLĐ', 'Số CSKH', 'Shop cần lập KH', 'Đã lập KH', 'Chưa lập KH', 'Số đợt', 'Tổng kế hoạch (đ)', 'KPI tháng (đ)', 'Bao phủ KPI', 'Tỷ trọng KPI có KH', 'Thu tính KPI Shop có KH (đ)', 'Tiến độ', 'Shop đạt KH']));
    r.byCbld.forEach(g => lead.push([g.cbld, g.staff, g.shops, g.planned, g.unplanned, g.items, money(g.plan), money(g.kpi), pct(g.coverage), pct(g.kpiShare), money(g.resultPlanned), pct(g.progress), g.achieved]));
    lead.push([P('Toàn Ocean City', 'bold'), r.byCskh.length, c.shops, c.planned, c.unplanned, c.items, money(c.plan), money(c.kpi), pct(c.coverage), pct(c.kpiShare), money(c.resultPlanned), pct(c.progress), c.achieved]);
    out.push({ name: 'Theo CBLĐ', rows: lead, cols: [28, 10, 14, 12, 12, 10, 20, 20, 12, 14, 22, 11, 11], freeze: 4 });
    const staff = title(`Kế hoạch thu tháng ${mm} · Theo CSKH · ${scope} · ${ver}`, sub);
    staff.push(head(['CBLĐ', 'CSKH', 'Shop cần lập KH', 'Đã lập KH', 'Chưa lập KH', 'Số đợt', 'Tổng kế hoạch (đ)', 'KPI tháng (đ)', 'Bao phủ KPI', 'Tỷ trọng KPI có KH', 'Thu tính KPI Shop có KH (đ)', 'Tiến độ', 'Shop đạt KH']));
    r.byCskh.forEach(g => staff.push([g.cbld, g.cskh, g.shops, g.planned, g.unplanned, g.items, money(g.plan), money(g.kpi), pct(g.coverage), pct(g.kpiShare), money(g.resultPlanned), pct(g.progress), g.achieved]));
    staff.push([P('Toàn Ocean City', 'bold'), '', c.shops, c.planned, c.unplanned, c.items, money(c.plan), money(c.kpi), pct(c.coverage), pct(c.kpiShare), money(c.resultPlanned), pct(c.progress), c.achieved]);
    out.push({ name: 'Theo CSKH', rows: staff, cols: [28, 28, 14, 12, 12, 10, 20, 20, 12, 14, 22, 11, 11], freeze: 4 });

    const det = title(`Kế hoạch thu tháng ${mm} · Chi tiết từng Shop, từng đợt · ${scope} · ${ver}`, sub);
    const hrow = det.length + 1;
    det.push(head(['STT', 'Ngày dự kiến thu', 'Tuần', 'CBLĐ', 'CSKH phụ trách', 'CSKH khi lập', 'Shop', 'Đợt thứ', 'Số tiền dự kiến (đ)', 'Tình trạng', 'Lưu ý']));
    r.items.forEach((p, i) => det.push([i + 1, P(p.date, 'date'), weekLabelOf(r.month, p.week), p.cbld, p.cskh, p.cskhAt || p.cskh, p.shop, `${p.nth}/${p.of}`, money(p.amount), p.due ? 'Đến hạn' : 'Chưa đến hạn',
      p.dup ? 'Trùng ngày và số tiền với đợt khác của Shop (đã xác nhận ghi thêm)' : null]));
    det.push([P('Cộng', 'bold'), '', '', '', '', '', '', P(r.items.length + ' đợt', 'bold'), P(c.planTotal, 'moneyb')]);
    out.push({ name: 'Kế hoạch chi tiết', rows: det, cols: [7, 16, 20, 26, 26, 26, 18, 9, 20, 15, 52], freeze: hrow, filterRow: hrow });

    const trk = title(`Theo dõi kế hoạch và thực hiện · tháng ${mm} · ${scope} · ${ver}`, sub);
    const th = trk.length + 1, showPay = r.payments && r.payments.byShop;
    trk.push(head(['CBLĐ', 'CSKH', 'Shop', 'Số đợt', 'Kế hoạch (đ)', 'KPI tháng (đ)', 'Thu tính KPI SAP (đ)', 'Thực thu − Kế hoạch (đ)', 'Tiến độ', 'Tình trạng', ...(showPay ? ['Khách báo thanh toán (đ) — tách riêng'] : [])]));
    r.rows.forEach(x => trk.push([x.cbld, x.cskh, x.shop, x.items, money(x.items ? x.plan : null), money(x.kpi), money(x.result), money(x.diff), pct(x.progress), x.status + (x.held ? ' · đang cách ly' : ''),
      ...(showPay ? [money(r.payments.byShop.get(x.shop) ?? null)] : [])]));
    trk.push([P('Cộng', 'bold'), '', '', P(c.items, 'bold'), P(c.plan, 'moneyb'), c.kpi === null ? '' : P(c.kpi, 'moneyb'), c.result === null ? '' : P(c.result, 'moneyb')]);
    out.push({ name: 'Theo dõi thực hiện', rows: trk, cols: [26, 26, 18, 9, 20, 20, 22, 22, 11, 44, 26], freeze: th, filterRow: th });
    // ---- comparison: initial plan (V1), the plan shown, the plan in force
    const cm = title(`So sánh kế hoạch tháng ${mm} · ${scope}`, sub), S = r.scenarios, noV1 = 'Chưa có bản chốt V1';
    const cols = [['Kế hoạch ban đầu V1', 'base'], [ver, 'sel'], ['Kế hoạch hiện hành', 'cur']];
    const dif = (a, b) => a === null || b === null ? null : a - b;
    const view = (v, f) => v === null || v === undefined ? noV1 : f(v);
    cm.push(head(['Chỉ tiêu', ...cols.map(x => x[0]), 'Hiện hành − V1', 'Hiện hành − bản chọn']));
    const line = (name, get, k) => cm.push([name, ...cols.map(([, key]) => S[key] ? (get(S[key]) === null ? 'Chưa có' : P(get(S[key]), k)) : noV1),
      S.base && get(S.cur) !== null && get(S.base) !== null && k !== 'pct' ? P(get(S.cur) - get(S.base), k === 'money' ? 'money' : 'bold') : (S.base ? '' : noV1),
      get(S.cur) !== null && get(S.sel) !== null && k !== 'pct' ? P(get(S.cur) - get(S.sel), k === 'money' ? 'money' : 'bold') : '']);
    line('Tổng kế hoạch (đ)', x => x.plan, 'money'); line('Kế hoạch Shop trong phạm vi (đ)', x => x.planScoped, 'money'); line('Shop đã lập kế hoạch (trong phạm vi)', x => x.planned, 'bold');
    line('Shop ngoài phạm vi KPI có kế hoạch', x => x.outsidePlanned, 'bold'); line('KPI tháng (đ)', x => x.kpi, 'money'); line('Bao phủ KPI', x => x.coverage, 'pct');
    line('Thực thu SAP · Thu tính KPI Shop có kế hoạch (đ)', x => x.resultPlanned, 'money'); line('Tỷ lệ hoàn thành kế hoạch', x => x.progress, 'pct'); line('Shop đạt kế hoạch', x => x.achieved, 'bold');
    cm.push([]);
    const block = (title2, first, list, label) => {
      cm.push([P(title2, 'bold')], head([...first, 'KH V1 (đ)', `KH ${ver} (đ)`, 'KH hiện hành (đ)', 'Hiện hành − V1 (đ)', 'Hoàn thành V1', `Hoàn thành ${ver}`, 'Hoàn thành hiện hành']));
      list.forEach(g => cm.push([...label(g), g.cmp.base ? money(g.cmp.base.plan) : noV1, money(g.cmp.sel.plan), money(g.cmp.cur.plan), g.cmp.base ? money(g.cmp.cur.plan - g.cmp.base.plan) : noV1,
        g.cmp.base ? pct(g.cmp.base.progress) : noV1, pct(g.cmp.sel.progress), pct(g.cmp.cur.progress)]), []);
    };
    cm.push([P('Theo tuần (ngày dự kiến thu)', 'bold')], head(['Tuần', 'KH V1 (đ)', `KH ${ver} (đ)`, 'KH hiện hành (đ)', 'Hiện hành − V1 (đ)']));
    r.weeks.forEach(w => cm.push([w.label, w.base === null ? noV1 : money(w.base), money(w.amount), money(w.cur), w.base === null ? noV1 : money(w.cur - w.base)]));
    cm.push([]);
    block('Theo CBLĐ', ['CBLĐ'], r.byCbld, g => [g.cbld]);
    block('Theo CSKH', ['CBLĐ', 'CSKH'], r.byCskh, g => [g.cbld, g.cskh]);
    const sh = cm.length + 1;
    cm.push([P('Theo Shop', 'bold')], head(['CBLĐ', 'CSKH', 'Shop', 'KH V1 (đ)', `KH ${ver} (đ)`, 'KH hiện hành (đ)', 'Hiện hành − V1 (đ)', 'KPI tháng (đ)', 'Thu tính KPI SAP (đ)', 'Ghi chú']));
    r.rows.filter(x => x.plan || x.planCur || x.planBase).forEach(x => cm.push([x.cbld, x.cskh, x.shop, x.planBase === null ? noV1 : money(x.planBase), money(x.plan), money(x.planCur),
      x.planBase === null ? noV1 : money(x.planCur - x.planBase), money(x.kpi), money(x.result), x.outside ? 'Ngoài phạm vi KPI' : (x.planBase === 0 && x.planCur > 0 ? 'Bổ sung sau khi chốt V1' : (x.planBase > 0 && x.planCur === 0 ? 'Đã hủy sau khi chốt V1' : null))]));
    out.push({ name: 'So sánh kế hoạch', rows: cm, cols: [30, 26, 22, 22, 22, 22, 22, 20, 22, 30], freeze: 4 });

    // ---- history of adding, changing and cancelling
    const hs = title(`Lịch sử bổ sung, điều chỉnh và hủy kế hoạch · tháng ${mm} · ${scope}`, `${sub} · ${r.hist.added} bổ sung · ${r.hist.changed} điều chỉnh · ${r.hist.cancelled} hủy`);
    const hh = hs.length + 1;
    hs.push(head(['STT', 'Thời điểm ghi nhận', 'Loại', 'CBLĐ', 'CSKH', 'Shop', 'Người ghi', 'Số tiền trước (đ)', 'Số tiền sau (đ)', 'Ngày trước', 'Ngày sau', 'Chênh lệch số tiền (đ)']));
    r.history.forEach((e, i) => hs.push([i + 1, vnTime(e.at), e.kind, e.cbld, e.cskh, e.shop, e.source, money(e.prevAmount), e.type === 'CANCELLED' ? null : money(e.amount), e.prevDate ? P(e.prevDate, 'date') : null,
      e.type === 'CANCELLED' ? null : P(e.date, 'date'), money(e.effect)]));
    if (!r.history.length) hs.push(['Chưa có lịch sử cho phạm vi này.']);
    hs.push([], [P('Lưu ý: lịch sử gồm mọi đợt có ngày dự kiến thu trong tháng ở bất kỳ phiên bản nào, kể cả đợt đã dời sang tháng khác. Lý do và tên người quản trị không được công bố trong bản công khai.', 'note')]);
    out.push({ name: 'Lịch sử điều chỉnh', rows: hs, cols: [7, 22, 13, 26, 26, 18, 16, 20, 20, 14, 14, 22], freeze: hh, filterRow: hh });
    return out;
  }
  const api = { compute, sheets, months, NOTES, weekLabelOf, vnTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.NgPlanReport = api;
})();
