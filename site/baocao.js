'use strict';
// Monthly collection-plan report. It reads the same public view as the Dashboard, groups it and writes an Excel file in the browser.
// It defines no accounting rule and sends nothing to the server except the same read the Dashboard makes.
(() => {
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const vnd = n => n === null || n === undefined ? '—' : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(n);
  const million = n => n === null || n === undefined ? '—' : new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n / 1e6);
  const pct = r => r === null || r === undefined ? '—' : new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(100 * r) + '%';
  const dmy = s => s ? s.split('-').reverse().join('/') : '—';
  const R = window.NgPlanReport;
  const unique = values => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const pageSize = window.matchMedia('(max-width:760px)').matches ? 10 : 25;
  let data, shops = [], plans = [], current = null, shopPage = 0, itemPage = 0;

  // same browser copy as the Dashboard (an unchanged day costs a few bytes)
  const KEY = 'ng-dashboard-v3';
  const readKept = () => { try { const k = JSON.parse(localStorage.getItem(KEY)); return k?.version && k.accounting ? k : null; } catch { return null; } };
  const keep = res => { try { localStorage.setItem(KEY, JSON.stringify(res)); } catch { /* storage unavailable */ } };
  async function load() {
    const kept = readKept(), full = () => window.ngCall('ng_dashboard_view', {});
    let res = await window.ngCall('ng_dashboard_view', kept ? { p_known: kept.version, p_snapshot: kept.accounting.snapshot_id } : {});
    if (res.unchanged) { if (kept && res.version === kept.version) return kept; res = await full(); }
    if (res.accounting_unchanged) {
      if (kept?.accounting.snapshot_id === res.accounting_unchanged) res = { ...res, accounting: kept.accounting, accounting_unchanged: undefined };
      else res = await full();
    }
    if (res.view === 'PUBLIC' && res.version && res.accounting) keep(res);
    return res;
  }
  const owner = s => String(s || '').replace(/^CSKH:/, '');
  const matches = (o, leader, staff) => (!leader || o.cbld === leader) && (!staff || o.cskh === staff);

  function inputs(full) {
    const leader = full ? '' : $('leaderFilter').value, staff = full ? '' : $('staffFilter').value;
    const sh = shops.filter(s => matches(s, leader, staff)), ids = new Set(sh.map(s => s.shop_id)), known = new Set(shops.map(s => s.shop_id));
    const pl = plans.filter(p => ids.has(p.shop_id) || (!known.has(p.shop_id) && matches(p, leader, staff)));
    const a = data.accounting;
    return { month: $('monthSel').value, today: today(), period: a.period, asOf: a.data_as_of, plans: pl, shops: sh, payments: data.payments };
  }
  const bar = (id, r) => { $(id).style.width = r === null ? '0%' : Math.min(100, 100 * r) + '%'; };
  const cell = (v, cls) => `<td${cls ? ` class="${cls}"` : ''}>${v}</td>`;
  const label = (body, labels) => body.querySelectorAll('tr').forEach(row => [...row.cells].forEach((c, i) => { if (labels[i]) c.dataset.label = labels[i]; }));
  const split = g => `${g.planned} / ${g.unplanned}`;

  function render() {
    const r = current = R.compute(inputs(false)), c = r.city, mm = r.month.split('-').reverse().join('/');
    $('sapNote').textContent = r.hasSap ? `Số SAP kỳ ${mm} tại ngày ${dmy(r.asOf)}. Thực thu so với kế hoạch dùng “Thu tính KPI”.`
      : `Số kế toán (SAP) mới nhất thuộc kỳ ${r.period.split('-').reverse().join('/')}, nên tháng ${mm} chưa có KPI và thực thu để so sánh. Kế hoạch vẫn được tổng hợp đầy đủ.`;
    $('mPlan').textContent = million(c.planTotal); $('mPlanSub').textContent = `Triệu đồng · tháng ${mm}`;
    $('mCover').textContent = pct(c.coverage); bar('mCoverBar', c.coverage);
    $('mCoverSub').textContent = r.hasSap ? `Kế hoạch / KPI ${million(c.kpi)} triệu · KPI có kế hoạch ${pct(c.kpiShare)}` : 'Chưa có KPI của tháng này';
    $('mShops').textContent = `${c.planned} / ${c.shops}`; $('mShopsSub').textContent = `Đã lập · chưa lập ${c.unplanned} Shop`;
    $('mProgress').textContent = pct(c.progress); bar('mProgressBar', c.progress);
    $('mProgressSub').textContent = r.hasSap ? `Thu tính KPI ${million(c.resultPlanned)} triệu · ${c.achieved} Shop đạt kế hoạch` : 'Chưa có số thực thu SAP của tháng này';
    $('mDue').textContent = million(c.dueTotal); $('mDueSub').textContent = `Triệu đồng · đến hết ${dmy(r.today)} · ${pct(c.dueShare)} kế hoạch`;
    $('mItems').textContent = String(c.items); $('mItemsSub').textContent = c.planned ? `${c.planned} Shop · trung bình ${(c.items / c.planned).toFixed(1).replace('.', ',')} đợt/Shop` : 'Chưa có đợt nào';
    const empty = n => `<tr><td colspan="${n}" class="empty">Chưa có kế hoạch trong tháng này.</td></tr>`;
    $('weekRows').innerHTML = r.weeks.map(w => `<tr>${cell(esc(w.label))}${cell(w.items)}${cell(w.shops)}${cell(vnd(w.amount))}${cell(vnd(w.due))}</tr>`).join('')
      + `<tr class="total">${cell('<b>Cộng tháng</b>')}${cell(`<b>${c.items}</b>`)}${cell(`<b>${c.planned}</b>`)}${cell(`<b>${vnd(c.planTotal)}</b>`)}${cell(`<b>${vnd(c.dueTotal)}</b>`)}</tr>`;
    label($('weekRows'), ['Tuần', 'Số đợt', 'Số Shop', 'Kế hoạch · đ', 'Đến hạn · đ']);
    $('dayRows').innerHTML = r.days.length ? r.days.map(d => `<tr>${cell(dmy(d.date))}${cell(d.items)}${cell(d.shops)}${cell(vnd(d.amount))}${cell(vnd(d.cumulative))}${cell(d.due ? 'Đến hạn' : 'Chưa đến hạn')}</tr>`).join('') : empty(6);
    label($('dayRows'), ['Ngày', 'Số đợt', 'Số Shop', 'Kế hoạch · đ', 'Lũy kế · đ', 'Tình trạng']);
    $('leadRows').innerHTML = r.byCbld.length ? r.byCbld.map(g => `<tr>${cell(esc(g.cbld))}${cell(split(g))}${cell(vnd(g.plan))}${cell(r.hasSap ? vnd(g.kpi) : '—')}${cell(pct(g.coverage))}${cell(pct(g.progress))}</tr>`).join('') : empty(6);
    label($('leadRows'), ['CBLĐ', 'Shop đã / chưa lập', 'Kế hoạch · đ', 'KPI tháng · đ', 'Bao phủ KPI', 'Tiến độ']);
    $('staffRows').innerHTML = r.byCskh.length ? r.byCskh.map(g => `<tr>${cell(esc(g.cskh))}${cell(esc(g.cbld))}${cell(split(g))}${cell(vnd(g.plan))}${cell(r.hasSap ? vnd(g.kpi) : '—')}${cell(pct(g.coverage))}${cell(pct(g.progress))}</tr>`).join('') : empty(7);
    label($('staffRows'), ['CSKH', 'CBLĐ', 'Shop đã / chưa lập', 'Kế hoạch · đ', 'KPI tháng · đ', 'Bao phủ KPI', 'Tiến độ']);
    shopPage = itemPage = 0; shopTable(); itemTable();
    const p = r.payments;
    $('payScope').textContent = !p ? 'Chưa có số liệu khai báo.' : p.scope === 'MONTH' ? `Các khoản khách báo có ngày trong tháng ${mm}.`
      : 'Bản công khai chỉ có tổng khai báo theo trạng thái, chưa tách được theo tháng, CBLĐ hay CSKH.';
    $('payRows').innerHTML = p && p.rows.length ? p.rows.map(x => `<tr>${cell(esc(x.name))}${cell(x.count)}${cell(vnd(x.amount))}${cell(vnd(x.matched))}</tr>`).join('')
      + `<tr class="total">${cell('<b>Cộng</b>')}${cell(`<b>${p.total.count}</b>`)}${cell(`<b>${vnd(p.total.amount)}</b>`)}${cell(`<b>${vnd(p.total.matched)}</b>`)}</tr>` : '<tr><td colspan="4" class="empty">Chưa có khoản khai báo.</td></tr>';
    label($('payRows'), ['Đối chiếu', 'Số khoản', 'Số tiền khai báo · đ', 'Đã xác nhận · đ']);
  }
  function shopTable() {
    const q = $('shopSearch').value.trim().toLowerCase(), rows = current.rows.filter(x => !q || x.shop.toLowerCase().includes(q));
    shopPage = Math.max(0, Math.min(shopPage, Math.ceil(rows.length / pageSize) - 1));
    $('shopScope').textContent = `${current.city.shops} Shop cần lập kế hoạch · ${current.city.unplanned} Shop chưa lập`;
    $('shopRows').innerHTML = rows.length ? rows.slice(shopPage * pageSize, (shopPage + 1) * pageSize).map(x => `<tr>${cell(esc(x.shop) + (x.held ? ' <small class="muted">· đang cách ly</small>' : ''))}${cell(`${esc(x.cbld)}<br><small class="muted">${esc(x.cskh)}</small>`)}${cell(x.items || '—')}${cell(x.items ? vnd(x.plan) : '—')}${cell(vnd(x.result))}${cell(pct(x.progress))}${cell(esc(x.status))}</tr>`).join('')
      : '<tr><td colspan="7" class="empty">Không có Shop phù hợp.</td></tr>';
    label($('shopRows'), ['Shop', 'CBLĐ / CSKH', 'Số đợt', 'Kế hoạch · đ', 'Thu tính KPI · đ', 'Tiến độ', 'Tình trạng']);
    $('shopInfo').textContent = rows.length ? `${shopPage * pageSize + 1}–${Math.min((shopPage + 1) * pageSize, rows.length)} / ${rows.length}` : '0';
    $('shopPrev').disabled = shopPage === 0; $('shopNext').disabled = (shopPage + 1) * pageSize >= rows.length;
  }
  function itemTable() {
    const items = current.items; itemPage = Math.max(0, Math.min(itemPage, Math.ceil(items.length / pageSize) - 1));
    $('itemScope').textContent = `${items.length} đợt · tổng ${vnd(current.city.planTotal)} đ`;
    $('itemRows').innerHTML = items.length ? items.slice(itemPage * pageSize, (itemPage + 1) * pageSize).map(p => `<tr>${cell(dmy(p.date))}${cell(esc(p.shop))}${cell(`${p.nth}/${p.of}`)}${cell(esc(p.cskh))}${cell(vnd(p.amount))}${cell(p.dup ? 'Trùng ngày và số tiền, đã xác nhận ghi thêm' : '')}</tr>`).join('')
      : '<tr><td colspan="6" class="empty">Chưa có kế hoạch trong tháng này.</td></tr>';
    label($('itemRows'), ['Ngày dự kiến', 'Shop', 'Đợt', 'CSKH', 'Số tiền · đ', 'Ghi chú']);
    $('itemInfo').textContent = items.length ? `${itemPage * pageSize + 1}–${Math.min((itemPage + 1) * pageSize, items.length)} / ${items.length}` : '0';
    $('itemPrev').disabled = itemPage === 0; $('itemNext').disabled = (itemPage + 1) * pageSize >= items.length;
  }
  function exportExcel() {
    // always the whole of Ocean City, whatever the screen filters show
    const report = R.compute(inputs(true)), a = data.accounting, actual = a.channel === 'ACTUAL';
    const bytes = window.NgXlsx.build(R.sheets(report, { channel: actual ? 'Số kế toán đã chốt' : 'Số liệu tạm tính' }));
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a'), [y, m] = report.month.split('-');
    link.href = URL.createObjectURL(blob); link.download = `Ke_hoach_thu_thang_${m}-${y}.xlsx`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  }
  function options(select, values, allText, current) {
    select.replaceChildren(new Option(allText, ''), ...values.map(v => new Option(v, v)));
    select.value = values.includes(current) ? current : '';
  }
  const staffOptions = () => { const l = $('leaderFilter').value; options($('staffFilter'), unique(shops.filter(s => !l || s.cbld === l).map(s => s.cskh)), 'Tất cả CSKH', $('staffFilter').value); };

  async function start() {
    const fail = text => { $('loadError').textContent = text; $('loadError').hidden = false; $('channelBar').textContent = 'KHÔNG CÓ DỮ LIỆU'; };
    try { data = await load(); } catch { return fail('Chưa tải được dữ liệu. Vui lòng thử lại.'); }
    if (data.error) return fail(window.ngExplain(data.error));
    if (!data.accounting || !data.plans) return fail('Chưa có số liệu để hiển thị.');
    const a = data.accounting; a.shops = window.ngTable(a.shops);
    plans = window.ngTable(data.plans.items).map(p => ({ ...p, cskh: owner(p.cskh), cbld: p.cbld || '' }));
    shops = a.shops.filter(s => s.scope === 'IN_SCOPE').map(s => ({ ...s, cbld: s.cbld || '', cskh: owner(s.cskh),
      kpi: s.kpi === null || s.kpi === undefined ? null : Number(s.kpi), result: s.result === null || s.result === undefined ? null : Number(s.result) }));
    const actual = a.channel === 'ACTUAL';
    $('channelBar').textContent = actual ? 'SỐ KẾ TOÁN ĐÃ CHỐT' : 'TẠM TÍNH · chưa phải số kế toán đã chốt'; $('channelBar').classList.toggle('actual', actual);
    $('statusText').textContent = actual ? 'Số kế toán đã chốt' : 'Số liệu tạm tính';
    const list = R.months(plans, a.period, today()), asked = new URLSearchParams(location.search).get('month');
    $('monthSel').replaceChildren(...list.map(m => new Option('Tháng ' + m.split('-').reverse().join('/'), m)));
    $('monthSel').value = list.includes(asked) ? asked : today().slice(0, 7);  // the current month unless a link names another
    options($('leaderFilter'), unique(shops.map(s => s.cbld)), 'Tất cả CBLĐ', ''); staffOptions();
    $('leaderFilter').addEventListener('change', () => { staffOptions(); render(); });
    ['staffFilter', 'monthSel'].forEach(id => $(id).addEventListener('change', render));
    $('resetButton').addEventListener('click', () => { $('leaderFilter').value = ''; staffOptions(); $('staffFilter').value = ''; $('shopSearch').value = ''; render(); });
    $('shopSearch').addEventListener('input', () => { shopPage = 0; shopTable(); });
    $('shopPrev').addEventListener('click', () => { shopPage--; shopTable(); }); $('shopNext').addEventListener('click', () => { shopPage++; shopTable(); });
    $('itemPrev').addEventListener('click', () => { itemPage--; itemTable(); }); $('itemNext').addEventListener('click', () => { itemPage++; itemTable(); });
    $('exportBtn').addEventListener('click', exportExcel);
    $('notesList').replaceChildren(...R.NOTES.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
    $('content').hidden = false; render();
  }
  start();
})();
