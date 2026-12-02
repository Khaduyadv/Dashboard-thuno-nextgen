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
  let data, shops = [], plans = [], current = null, shopPage = 0, itemPage = 0, histPage = 0, locks = [], events = [], monthSeen = '', notice = '';
  const NONE = 'Chưa có';
  const vn = R.vnTime;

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

  const versionLabel = key => key === 'cur' ? 'Kế hoạch hiện hành' : `V${key} · chốt ${vn(locks.find(v => String(v.version) === String(key))?.locked_utc).slice(0, 10)}`;
  // the read of one month: its locked versions and the history of its plans (two small public reads)
  async function loadMonth(month) {
    if (monthSeen === month) return; monthSeen = month; locks = []; events = []; notice = '';
    const [l, h] = await Promise.all([window.ngCall('ng_dashboard_plan_locks', { p_month: month }), window.ngCall('ng_dashboard_plan_history', { p_month: month })]);
    if (l.error || h.error) notice = 'Chưa tải được các phiên bản đã chốt hoặc lịch sử kế hoạch. Phần còn lại của báo cáo vẫn dùng kế hoạch hiện hành.';
    else { locks = l.versions.map(v => ({ ...v, items: window.ngTable(v.items).map(p => ({ ...p, cskh: owner(p.cskh), cbld: p.cbld || '' })) })); events = window.ngTable(h.events).map(e => ({ ...e, cskh: owner(e.cskh), cbld: e.cbld || '' })); }
    const keep = $('versionSel').value;
    $('versionSel').replaceChildren(new Option('Hiện hành', 'cur'), ...locks.map(v => new Option(`V${v.version} · chốt ${vn(v.locked_utc).slice(0, 10)}`, String(v.version))));
    $('versionSel').value = [...$('versionSel').options].some(o => o.value === keep) ? keep : 'cur';
  }
  const inScope = (list, ids, known, leader, staff) => list.filter(p => ids.has(p.shop_id) || (!known.has(p.shop_id) && matches(p, leader, staff)));
  function inputs(full) {
    const leader = full ? '' : $('leaderFilter').value, staff = full ? '' : $('staffFilter').value;
    const sh = shops.filter(s => matches(s, leader, staff)), ids = new Set(sh.map(s => s.shop_id)), known = new Set(shops.map(s => s.shop_id));
    const cut = list => inScope(list, ids, known, leader, staff);
    const pick = $('versionSel').value || 'cur', chosen = pick === 'cur' ? null : locks.find(v => String(v.version) === pick), v1 = locks.find(v => v.version === 1);
    const cur = cut(plans), a = data.accounting;
    return { month: $('monthSel').value, today: today(), period: a.period, asOf: a.data_as_of, plans: chosen ? cut(chosen.items) : cur, current: cur, baseline: v1 ? cut(v1.items) : null,
      history: events.filter(e => ids.has(e.shop_id) || (!known.has(e.shop_id) && matches(e, leader, staff))), versions: locks.map(v => ({ version: v.version, locked_utc: v.locked_utc, locked_by: v.locked_by, reason: v.reason, item_count: v.item_count, total_amount: v.total_amount })),
      selectedLabel: chosen ? `V${chosen.version} (chốt ${vn(chosen.locked_utc).slice(0, 10)})` : 'Kế hoạch hiện hành', shops: sh, payments: data.payments };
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
    $('mCoverSub').textContent = r.hasSap ? `Kế hoạch ${million(c.planScoped)} / KPI ${million(c.kpi)} triệu · KPI có kế hoạch ${pct(c.kpiShare)}` : 'Chưa có KPI của tháng này';
    $('mShops').textContent = `${c.planned} / ${c.shops}`; $('mShopsSub').textContent = `Đã lập · chưa lập ${c.unplanned} Shop`;
    $('mProgress').textContent = pct(c.progress); bar('mProgressBar', c.progress);
    $('mProgressSub').textContent = r.hasSap ? `Thu tính KPI ${million(c.resultPlanned)} / kế hoạch ${million(c.planScoped)} triệu · ${c.achieved} Shop đạt` : 'Chưa có số thực thu SAP của tháng này';
    $('basisNote').textContent = r.hasSap
      ? `Phạm vi: ${c.shops} Shop trong phạm vi KPI cần lập kế hoạch (còn ${c.noOwnerShops} Shop chưa có người phụ trách, KPI ${million(c.noOwnerKpi)} triệu vẫn nằm trong mẫu số). ${c.outsidePlanned ? `${c.outsidePlanned} Shop ngoài phạm vi KPI có kế hoạch ${million(c.outsidePlan)} triệu: liệt kê riêng, không vào bao phủ hay tiến độ.` : 'Không có Shop ngoài phạm vi KPI có kế hoạch.'} Bao phủ KPI = kế hoạch Shop trong phạm vi / KPI Shop trong phạm vi. Tiến độ = thu tính KPI Shop đã lập / kế hoạch của các Shop đó.`
      : `Phạm vi: ${c.shops} Shop cần lập kế hoạch. Chưa có KPI và thực thu SAP của tháng ${mm}, nên bao phủ và tiến độ hiển thị “${NONE}”, không tính bằng 0.`;
    $('versionNote').textContent = notice || (locks.length ? `Đang xem: ${r.selectedLabel}. Tháng này có ${locks.length} phiên bản đã chốt; V1 là căn cứ đánh giá kế hoạch ban đầu.` : 'Tháng này chưa có bản chốt: đang xem kế hoạch hiện hành. Kế hoạch ban đầu V1 sẽ có khi Giám đốc chốt.');
    $('mDue').textContent = million(c.dueTotal); $('mDueSub').textContent = `Triệu đồng · đến hết ${dmy(r.today)} · ${pct(c.dueShare)} kế hoạch`;
    $('mItems').textContent = String(c.items); $('mItemsSub').textContent = c.planned ? `${c.planned} Shop · trung bình ${(c.items / c.planned).toFixed(1).replace('.', ',')} đợt/Shop` : 'Chưa có đợt nào';
    const empty = n => `<tr><td colspan="${n}" class="empty">Chưa có kế hoạch trong tháng này.</td></tr>`;
    const S = r.scenarios, v1 = x => x === null ? NONE : vnd(x);
    $('weekRows').innerHTML = r.weeks.map(w => `<tr>${cell(esc(w.label))}${cell(w.items)}${cell(w.shops)}${cell(vnd(w.amount))}${cell(vnd(w.due))}${cell(v1(w.base))}${cell(vnd(w.cur))}</tr>`).join('')
      + `<tr class="total">${cell('<b>Cộng tháng</b>')}${cell(`<b>${c.items}</b>`)}${cell(`<b>${c.planned}</b>`)}${cell(`<b>${vnd(c.planTotal)}</b>`)}${cell(`<b>${vnd(c.dueTotal)}</b>`)}${cell(`<b>${S.base ? vnd(S.base.plan) : NONE}</b>`)}${cell(`<b>${vnd(S.cur.plan)}</b>`)}</tr>`;
    label($('weekRows'), ['Tuần', 'Số đợt', 'Số Shop', 'Kế hoạch · đ', 'Đến hạn · đ', 'KH ban đầu V1 · đ', 'KH hiện hành · đ']);
    versionTables(r); histTable();
    document.body.dataset.month = r.month;  // the month on screen is fully drawn (its locked versions and history included)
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
  const signed = n => n === null || n === undefined ? NONE : (n > 0 ? '+' : '') + vnd(n);
  const delta = (a, b) => a === null || b === null ? null : b - a;
  function versionTables(r) {
    const S = r.scenarios, none = '<tr><td colspan="7" class="empty">Tháng này chưa có bản chốt. Kế hoạch ban đầu V1 sẽ có khi Giám đốc chốt.</td></tr>';
    $('verRows').innerHTML = locks.length ? locks.map(v => `<tr>${cell('V' + v.version)}${cell(vn(v.locked_utc))}${cell(esc(v.locked_by))}${cell(v.item_count)}${cell(vnd(Number(v.total_amount)))}${cell(esc(v.reason))}${cell(v.intact ? 'Nguyên vẹn' : 'Cần kiểm tra')}</tr>`).join('') : none;
    label($('verRows'), ['Phiên bản', 'Thời điểm chốt', 'Người chốt', 'Số đợt', 'Tổng kế hoạch · đ', 'Lý do', 'Toàn vẹn']);
    $('cmpScope').textContent = `Phạm vi: ${$('leaderFilter').value || $('staffFilter').value ? 'theo bộ lọc đang chọn' : 'toàn Ocean City'}. Bản chọn: ${r.selectedLabel}.`;
    const same = !$('versionSel').value || $('versionSel').value === 'cur';  // the plan shown is the plan in force: one column, not two
    $('cmpSelHead').textContent = r.selectedLabel; $('cmpSelHead').hidden = same;
    const m = n => n === null || n === undefined ? NONE : vnd(n), p2 = n => pct(n);
    const lines = [['Tổng kế hoạch · đ', x => x.plan, m], ['Kế hoạch Shop trong phạm vi · đ', x => x.planScoped, m], ['Shop đã lập kế hoạch', x => x.planned, m], ['KPI tháng · đ', x => x.kpi, m], ['Bao phủ KPI', x => x.coverage, p2],
      ['Thực thu SAP (Thu tính KPI Shop có kế hoạch) · đ', x => x.resultPlanned, m], ['Tỷ lệ hoàn thành kế hoạch', x => x.progress, p2], ['Shop đạt kế hoạch', x => x.achieved, m]];
    const noV1 = 'Chưa có bản chốt V1';
    $('cmpRows').innerHTML = lines.map(([name, get, f]) => `<tr>${cell(esc(name))}${cell(S.base ? f(get(S.base)) : noV1)}${same ? '' : cell(f(get(S.sel)))}${cell(f(get(S.cur)))}${cell(S.base && f !== p2 ? signed(delta(get(S.base), get(S.cur))) : (S.base ? '' : noV1))}</tr>`).join('');
    label($('cmpRows'), same ? ['Chỉ tiêu', 'Kế hoạch ban đầu V1', 'Kế hoạch hiện hành', 'Hiện hành − V1'] : ['Chỉ tiêu', 'Kế hoạch ban đầu V1', r.selectedLabel, 'Kế hoạch hiện hành', 'Hiện hành − V1']);
    const row = (g, extra) => `${extra}${cell(g.cmp.base ? vnd(g.cmp.base.plan) : noV1)}${cell(vnd(g.cmp.cur.plan))}${cell(g.cmp.base ? signed(g.cmp.cur.plan - g.cmp.base.plan) : noV1)}${cell(g.cmp.base ? pct(g.cmp.base.progress) : noV1)}${cell(pct(g.cmp.cur.progress))}`;
    $('cmpLeadRows').innerHTML = r.byCbld.length ? r.byCbld.map(g => `<tr>${row(g, cell(esc(g.cbld)))}</tr>`).join('') : '<tr><td colspan="6" class="empty">Chưa có kế hoạch trong tháng này.</td></tr>';
    label($('cmpLeadRows'), ['CBLĐ', 'KH V1 · đ', 'KH hiện hành · đ', 'Chênh lệch · đ', 'Hoàn thành V1', 'Hoàn thành hiện hành']);
    $('cmpStaffRows').innerHTML = r.byCskh.length ? r.byCskh.map(g => `<tr>${row(g, cell(esc(g.cskh)) + cell(esc(g.cbld)))}</tr>`).join('') : '<tr><td colspan="7" class="empty">Chưa có kế hoạch trong tháng này.</td></tr>';
    label($('cmpStaffRows'), ['CSKH', 'CBLĐ', 'KH V1 · đ', 'KH hiện hành · đ', 'Chênh lệch · đ', 'Hoàn thành V1', 'Hoàn thành hiện hành']);
  }
  function histTable() {
    const h = current.history; histPage = Math.max(0, Math.min(histPage, Math.ceil(h.length / pageSize) - 1));
    $('histScope').textContent = `${current.hist.added} bổ sung · ${current.hist.changed} điều chỉnh · ${current.hist.cancelled} hủy. Gồm mọi đợt có ngày dự kiến thu trong tháng, kể cả đợt đã dời sang tháng khác.`;
    $('histRows').innerHTML = h.length ? h.slice(histPage * pageSize, (histPage + 1) * pageSize).map(e => `<tr>${cell(vn(e.at))}${cell(esc(e.kind) + `<br><small class="muted">${esc(e.source)}</small>`)}${cell(esc(e.shop))}${cell(esc(e.cskh))}${cell(e.prevAmount === null ? '—' : vnd(e.prevAmount))}${cell(e.type === 'CANCELLED' ? '—' : vnd(e.amount))}${cell(`${e.prevDate ? dmy(e.prevDate) + ' → ' : ''}${e.type === 'CANCELLED' ? 'hủy' : dmy(e.date)}`)}${cell(signed(e.effect))}</tr>`).join('')
      : '<tr><td colspan="8" class="empty">Chưa có lịch sử cho phạm vi này.</td></tr>';
    label($('histRows'), ['Thời điểm', 'Loại', 'Shop', 'CSKH', 'Số tiền trước · đ', 'Số tiền sau · đ', 'Ngày', 'Chênh lệch · đ']);
    $('histInfo').textContent = h.length ? `${histPage * pageSize + 1}–${Math.min((histPage + 1) * pageSize, h.length)} / ${h.length}` : '0';
    $('histPrev').disabled = histPage === 0; $('histNext').disabled = (histPage + 1) * pageSize >= h.length;
  }
  function shopTable() {
    const q = $('shopSearch').value.trim().toLowerCase(), rows = current.rows.filter(x => !q || x.shop.toLowerCase().includes(q));
    shopPage = Math.max(0, Math.min(shopPage, Math.ceil(rows.length / pageSize) - 1));
    $('shopScope').textContent = `${current.city.shops} Shop trong phạm vi cần lập kế hoạch · ${current.city.unplanned} chưa lập${current.city.outsidePlanned ? ` · ${current.city.outsidePlanned} Shop ngoài phạm vi KPI có kế hoạch` : ''}`;
    $('shopRows').innerHTML = rows.length ? rows.slice(shopPage * pageSize, (shopPage + 1) * pageSize).map(x => `<tr>${cell(esc(x.shop) + (x.held ? ' <small class="muted">· đang cách ly</small>' : ''))}${cell(`${esc(x.cbld)}<br><small class="muted">${esc(x.cskh)}</small>`)}${cell(x.items || '—')}${cell(x.items ? vnd(x.plan) : '—')}${cell(x.planBase === null ? NONE : vnd(x.planBase))}${cell(vnd(x.result))}${cell(pct(x.progress))}${cell(esc(x.status))}</tr>`).join('')
      : '<tr><td colspan="8" class="empty">Không có Shop phù hợp.</td></tr>';
    label($('shopRows'), ['Shop', 'CBLĐ / CSKH', 'Số đợt', 'Kế hoạch · đ', 'KH ban đầu V1 · đ', 'Thu tính KPI · đ', 'Tiến độ', 'Tình trạng']);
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
    // the whole of Ocean City, or the screen filters; the scope is written into the file
    const whole = $('exportScope').value !== 'filter', leader = $('leaderFilter').value, staff = $('staffFilter').value;
    const scope = whole || (!leader && !staff) ? 'Toàn Ocean City' : `Theo bộ lọc: ${[leader && 'CBLĐ ' + leader, staff && 'CSKH ' + staff].filter(Boolean).join(' · ')}`;
    const report = R.compute(inputs(whole)), a = data.accounting, actual = a.channel === 'ACTUAL';
    const bytes = window.NgXlsx.build(R.sheets(report, { channel: actual ? 'Số kế toán đã chốt' : 'Số liệu tạm tính', scope }));
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a'), [y, m] = report.month.split('-');
    link.href = URL.createObjectURL(blob); const tag = $('versionSel').value === 'cur' ? 'hien-hanh' : 'V' + $('versionSel').value, suffix = scope === 'Toàn Ocean City' ? 'toan-OC' : 'bo-loc';
    link.download = `Ke_hoach_thu_thang_${m}-${y}_${tag}_${suffix}.xlsx`;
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
    $('leaderFilter').addEventListener('change', () => { staffOptions(); histPage = 0; render(); });
    $('monthSel').addEventListener('change', async () => { histPage = 0; await loadMonth($('monthSel').value); render(); });
    ['staffFilter', 'versionSel'].forEach(id => $(id).addEventListener('change', () => { histPage = 0; render(); }));
    $('resetButton').addEventListener('click', () => { $('leaderFilter').value = ''; staffOptions(); $('staffFilter').value = ''; $('shopSearch').value = ''; render(); });
    $('shopSearch').addEventListener('input', () => { shopPage = 0; shopTable(); });
    $('shopPrev').addEventListener('click', () => { shopPage--; shopTable(); }); $('shopNext').addEventListener('click', () => { shopPage++; shopTable(); });
    $('histPrev').addEventListener('click', () => { histPage--; histTable(); }); $('histNext').addEventListener('click', () => { histPage++; histTable(); });
    $('itemPrev').addEventListener('click', () => { itemPage--; itemTable(); }); $('itemNext').addEventListener('click', () => { itemPage++; itemTable(); });
    $('exportBtn').addEventListener('click', exportExcel);
    $('notesList').replaceChildren(...R.NOTES.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
    await loadMonth($('monthSel').value); $('content').hidden = false; render();
  }
  start();
})();
