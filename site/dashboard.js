'use strict';
// Presentation adapted from the approved Legacy Dashboard (UI restoration 22/11). It formats and groups what the API returns;
// it defines no accounting rule. The three layers are drawn separately and never added together. Missing is never shown as 0.
(() => {
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const number = (n, digits = 0) => n === null || n === undefined ? '—' : new Intl.NumberFormat('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  const million = n => n === null ? '—' : number(n / 1e6, 2);
  const dmy = s => s ? s.split('-').reverse().join('/') : '—';
  const percent = (n, d) => n !== null && d > 0 ? 100 * n / d : null;
  const rateText = r => r === null ? '—' : number(r, 2) + '%';
  const METRICS = ['kpi', 'result', 'ps_debt', 'ps_collected', 'cash_sap', 'offset_sap', 'remaining'];
  const sum = rows => Object.fromEntries(METRICS.map(k => {
    const known = rows.filter(s => s[k] !== null);
    return [k, known.length ? known.reduce((v, s) => v + Number(s[k]), 0) : null];
  }));
  const unique = values => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  const STATES = [['UNRECONCILED', 'Chưa đối chiếu'], ['CANDIDATE', 'Có ứng viên, chưa xác nhận'], ['MATCHED', 'Đã xác nhận'], ['PARTIAL', 'Xác nhận một phần'], ['CONFLICT', 'Mâu thuẫn, cần xử lý']];
  // check codes recorded by admission, in the words a reader needs; a code without words here is never shown raw
  const REASONS = { g01_closed: 'cổng nền tảng MD chưa đóng', export_parameters_confirmed: 'chưa xác nhận tham số xuất SAP',
    REPOSTED_DOCUMENTS_ACKNOWLEDGED: 'chưa xác nhận chứng từ hạch toán lại', NO_CUSTOMER_CODE_CHANGE: 'có Shop đổi mã khách hàng chờ Kế toán xác nhận',
    NO_UNEXPLAINED_WITHDRAWAL: 'có chứng từ bị rút chưa giải thích', IN_SCOPE_RECEIPTS_MATCH_MD_SHOP_KEYS: 'có khoản thu trong phạm vi chưa khớp mã Shop trong MD',
    EXPORT_CROSS_CHECK: 'đối chiếu MD với dữ liệu SAP chưa đạt', UNRESOLVED_MATERIAL_DIFFERENCE: 'còn chênh lệch trọng yếu giữa MD và dữ liệu SAP',
    ACCEPTED_SOURCE_EXCEPTIONS: 'còn ngoại lệ nguồn dữ liệu chưa được Kế toán xác minh' };
  const OTHER_REASON = 'còn điều kiện kiểm soát chưa đạt';
  const reasonText = codes => [...new Set(codes.map(c => REASONS[c] || OTHER_REASON))].join('; ');
  const plainNote = t => String(t).replace(/\s*\([A-Z]{2,}[A-Z0-9_]{2,}\)/g, '');  // a system code in brackets means nothing to the reader
  const FLAGS = { LATE_REPORT: 'khai báo muộn', REPEAT_CONFIRMED: 'ghi thêm dù trùng', LATE_SAME_AMOUNT_ON_SHOP: 'muộn, cùng số tiền', POSSIBLE_REPEAT: 'có thể trùng' };
  const pageSize = window.matchMedia('(max-width:760px)').matches ? 10 : 25;
  let actionQueue = null, hidden = new Set();  // metrics this view does not carry (the public view follows the V2 field set)
  let breakdown = null;  // collection breakdown from the Accountant's MD results (public since the 03/12/2026 Owner decision); null when the snapshot has none or it does not reconcile
  let data, shops = [], visible = [], grouped = [], totals = {}, page = 0, planPage = 0, sortKey = 'result', sortAsc = false, shopSortKey = 'kpi', shopSortAsc = false;

  // Collection breakdown (read-only view of what the MD already computed): cash / offset / undetermined for each debt class
  const CB_CLASSES = [['ps', 'Nợ phát sinh'], ['old', 'Nợ cũ'], ['dv', 'Nợ dềnh']];
  const CB_FIELDS = CB_CLASSES.flatMap(([c]) => ['cash', 'offset', 'undet'].map(k => c + '_' + k)).concat('net_negative_adj', 'over_kpi');
  function breakdownOf(rows) {
    const sums = Object.fromEntries(CB_FIELDS.map(f => [f, 0])); let undetermined = 0;
    rows.forEach(s => {
      CB_FIELDS.forEach(f => { sums[f] += Number(s[f]) || 0; });
      if (CB_CLASSES.some(([c]) => Number(s[c + '_undet']) > 0)) undetermined++;
    });
    return { ...sums, undetermined };
  }
  function breakdownTable(b) {
    const cell = v => `<td>${million(v)}</td>`;
    const body = CB_CLASSES.map(([c, label]) => `<tr><td>${label}</td>${cell(b[c + '_cash'])}${cell(b[c + '_offset'])}${cell(b[c + '_undet'])}${cell(b[c + '_cash'] + b[c + '_offset'] + b[c + '_undet'])}</tr>`).join('');
    const col = k => CB_CLASSES.reduce((v, [c]) => v + b[c + '_' + k], 0), all = col('cash') + col('offset') + col('undet');
    return `<div class="scroll"><table><thead><tr><th>Loại nợ</th><th>Qua tiền thực thu</th><th>Qua cấn trừ</th><th>Chưa xác định kênh</th><th>Thu tính KPI</th></tr></thead><tbody>${body}`
      + `<tr><td><b>Cộng</b></td>${cell(col('cash'))}${cell(col('offset'))}${cell(col('undet'))}<td><b>${million(all)}</b></td></tr></tbody></table></div>`;
  }
  function breakdownPanel() {
    const panel = $('cbPanel');
    panel.hidden = !breakdown;
    if (!breakdown) return;
    const b = breakdownOf(visible), collected = totals.cash_sap + totals.offset_sap + b.net_negative_adj;
    $('cbBody').innerHTML = `<p class="muted">Triệu đồng · theo bộ lọc hiện tại. Đây là phân loại của phần <b>Thu tính KPI</b> theo loại nợ và kênh thu (kết quả MD của Kế toán), không phải tổng tiền SAP: Shop vừa có tiền vừa có cấn trừ được MD gộp chung nên để ở “chưa xác định kênh”.</p>`
      + breakdownTable(b)
      + `<p class="muted">Đối chiếu: tiền SAP ${million(totals.cash_sap)} + cấn trừ SAP ${million(totals.offset_sap)} + điều chỉnh ròng âm ${million(b.net_negative_adj)} = tổng thu tiền và cấn trừ ${million(collected)}`
      + `; trừ phần vượt KPI ${million(b.over_kpi)} = thu tính KPI ${million(totals.result)}.`
      + ` Chưa xác định kênh: ${number(b.undetermined)} Shop. Tiền và cấn trừ SAP ở trên là tổng thực nhận, gồm cả Shop chưa xác định kênh, Shop có cấn trừ âm và phần điều chỉnh, nên không bằng các cột kênh trong bảng.</p>`;
  }
  function shopBreakdown(s) {
    if (!breakdown) return '';
    const b = Object.fromEntries(CB_FIELDS.map(f => [f, Number(s[f]) || 0]));
    return `<h3 class="src-head"><span class="src-tag sap">SAP</span> Phân loại Thu tính KPI theo kênh</h3>` + breakdownTable(b)
      + (b.net_negative_adj ? `<p class="dialog-note">Điều chỉnh ròng âm: ${number(b.net_negative_adj)} đ (MD không tính số ròng âm vào tổng thu).</p>` : '');
  }
  function options(select, values, allText, current) {
    select.replaceChildren(new Option(allText, ''), ...values.map(v => new Option(v, v)));
    select.value = values.includes(current) ? current : '';
  }
  function filtered(items) {
    const leader = $('leaderFilter').value, staff = $('staffFilter').value;
    return items.filter(s => (!leader || s.cbld === leader) && (!staff || s.cskh === staff));
  }
  function staffOptions() {
    const leader = $('leaderFilter').value;
    options($('staffFilter'), unique(shops.filter(s => !leader || s.cbld === leader).map(s => s.cskh)), 'Tất cả CSKH', $('staffFilter').value);
  }
  const shopCount = rows => rows.reduce((n, r) => n + (r.count ?? 1), 0);
  function group(rows, key) {
    const map = new Map();
    rows.forEach(s => {
      const id = key === 'cbld' ? s.cbld : s.cbld + '\u0001' + s.cskh;
      if (!map.has(id)) map.set(id, { cbld: s.cbld, cskh: s.cskh, rows: [] });
      map.get(id).rows.push(s);
    });
    return [...map.values()].map(g => { const t = sum(g.rows); return { ...g, ...t, count: shopCount(g.rows), rate: percent(t.result, t.kpi), psrate: percent(t.ps_collected, t.ps_debt) }; });
  }
  const byValue = (key, asc) => (a, b) => {
    const av = a[key], bv = b[key];
    if (av === null || bv === null) return (av === null) - (bv === null);  // unavailable always last
    const cmp = typeof av === 'string' ? av.localeCompare(bv, 'vi') : av - bv;
    return asc ? cmp : -cmp;
  };
  function period() {
    const a = data.accounting, [year, month] = a.period.split('-').map(Number), days = new Date(year, month, 0).getDate();
    const elapsed = a.data_as_of.slice(0, 7) < a.period ? 0 : a.data_as_of.slice(0, 7) > a.period ? days : Number(a.data_as_of.slice(8));
    return { year, month, days, elapsed };
  }
  const svg = (tag, attrs, text) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, String(v)));
    if (text !== undefined) el.textContent = text;
    return el;
  };
  function dailyChart() {
    const host = $('dailyChart'), { days, elapsed, month, year } = period(); host.replaceChildren();
    const kpi = totals.kpi || 0, got = totals.result;
    const maximum = Math.max(kpi, got || 0, 1) * 1.12, width = Math.max(270, host.clientWidth), height = width < 500 ? 240 : 275;
    const left = 51, right = 15, top = 18, bottom = 40, w = width - left - right, h = height - top - bottom;
    const x = d => left + d / days * w, y = v => top + h - v / maximum * h;
    const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `KPI phân bổ lũy kế tháng ${month}/${year} và một mốc thu tính KPI tại ngày chốt` });
    for (let i = 0; i <= 4; i++) {
      const v = maximum * i / 4;
      chart.append(svg('line', { x1: left, y1: y(v), x2: width - right, y2: y(v), stroke: '#e8eeeb' }), svg('text', { x: left - 9, y: y(v) + 4, 'text-anchor': 'end', class: 'svg-text' }, number(v / 1e6)));
    }
    [1, 5, 10, 15, 20, 25, days].forEach(d => chart.append(svg('text', { x: x(d), y: height - 14, 'text-anchor': 'middle', class: 'svg-text' }, String(d).padStart(2, '0'))));
    if (kpi > 0) chart.append(svg('path', { d: `M${x(0)},${y(0)} L${x(days)},${y(kpi)}`, fill: 'none', stroke: '#91aaa0', 'stroke-width': 2.5 }));
    if (elapsed > 0 && got !== null) {
      chart.append(svg('line', { x1: x(elapsed), x2: x(elapsed), y1: y(got), y2: top + h, stroke: '#a8cbbb', 'stroke-dasharray': '3 4' }),
        svg('circle', { cx: x(elapsed), cy: y(got), r: 5.5, fill: '#087f73', stroke: 'white', 'stroke-width': 2 }),
        svg('text', { x: x(elapsed) - 10, y: y(got) - 14, 'text-anchor': 'end', class: 'svg-text svg-actual' }, million(got) + ' tr'));
    }
    host.append(chart);
  }
  function dailyPlan() {
    const { days, month } = period(), kpi = totals.kpi, has = kpi > 0, mm = String(month).padStart(2, '0');
    $('dailyRows').innerHTML = Array.from({ length: days }, (_, i) => `<tr><td>${String(i + 1).padStart(2, '0')}/${mm}</td><td>${has ? number(kpi / days) : '—'}</td><td>${has ? number(kpi * (i + 1) / days) : '—'}</td><td title="Chưa có nguồn thực thu theo ngày">—</td></tr>`).join('');
  }
  // Director board, carried over from the approved Legacy screen (22/11). It ranks what the snapshot already holds; it adds no figure.
  const shortName = name => (data.accounting.meta.display_aliases || {})[name] || String(name).trim().split(/\s+/).slice(-2).join(' ');
  function directionPlans(rows) {
    const { days, elapsed } = period(), ratio = elapsed > 0 ? elapsed / days : null;
    return group(rows.filter(s => s.cbld), 'cbld').map(g => {
      const zero = g.rows.filter(s => !s.quarantined && s.kpi > 0 && s.result === 0)
        .sort((a, b) => b.kpi - a.kpi || a.shop_id.localeCompare(b.shop_id, 'vi'));
      const staff = group(g.rows.filter(s => s.cskh), 'cskh')
        .map(s => ({ ...s, timeGap: ratio === null || s.ps_debt === null ? null : Math.max(0, s.ps_debt * ratio - (s.ps_collected || 0)) }));
      const psFocus = staff.filter(s => s.ps_debt > 0 && s.timeGap > 0).sort((a, b) => b.timeGap - a.timeGap)[0] || null;
      const good = staff.filter(s => s.psrate !== null && ratio !== null && s.psrate >= ratio * 100).sort((a, b) => b.psrate - a.psrate)[0] || null;
      return { ...g, zero, priority: zero.slice(0, Math.ceil(zero.length * .2)), kpiGap: Math.max(0, (g.kpi || 0) - (g.result || 0)), psFocus, good };
    }).sort((a, b) => b.kpiGap - a.kpiGap);
  }
  function directorBoard() {
    const leader = $('leaderFilter').value, staff = $('staffFilter').value, host = $('directorActionBoard');
    $('directionScope').textContent = `${leader ? shortName(leader) : 'Toàn bộ CBLĐ'}${staff ? ' · ' + shortName(staff) : ''} · Số liệu ${data.accounting.channel === 'ACTUAL' ? '' : 'tạm tính '}ngày ${dmy(data.accounting.data_as_of)}`;
    const held = visible.filter(s => s.quarantined).length;
    $('directionExcluded').textContent = held ? `${held} Shop đang cách ly không được đưa vào danh sách ưu tiên.` : '';
    const plans = directionPlans(visible);
    host.replaceChildren(...plans.map((g, index) => {
      const card = document.createElement('article'); card.className = 'director-action-card'; card.dataset.leader = g.cbld;
      const lead = shortName(g.cbld), first = g.zero.slice(0, 2), focus = g.psFocus;
      const owners = unique(first.map(s => s.cskh ? shortName(s.cskh) : '')).join(', ');
      const links = first.map((s, i) => `<button type="button" class="name-button" data-action-shop="${i}">${esc(s.shop_id)} ↗</button>`).join(' và ');
      const firstAction = first.length
        ? `Ưu tiên ${links}: KPI ${million(first.reduce((v, s) => v + s.kpi, 0))} triệu, chưa ghi nhận thu. <b>${esc(lead)}</b>${owners ? ` cùng <b>${esc(owners)}</b>` : ''} làm rõ nguyên nhân, chốt cách xử lý từng Shop.`
        : `<b>${esc(lead)}</b> rà phần KPI chưa đạt, chốt việc cần làm với người đang phụ trách từng Shop.`;
      const focusText = focus ? `<li>Tập trung nhóm của <b>${esc(shortName(focus.cskh))}</b>: Thu PS ${rateText(focus.psrate)}. Chốt hồ sơ đủ điều kiện thu; <b>${esc(lead)}</b> trực tiếp tháo gỡ các khoản còn vướng.</li>`
        : '<li>Giữ nhịp thu PS; chốt người theo dõi và hạn xử lý cho từng hồ sơ còn vướng.</li>';
      const learn = g.good ? `<li><b>${esc(shortName(g.good.cskh))}</b> chia sẻ cách làm tại các Shop đã thu tốt để áp dụng cho hồ sơ tương đồng.</li>` : '';
      card.innerHTML = `<header><span class="action-rank">Ưu tiên ${index + 1}</span><h3>${esc(lead)}</h3><span class="action-metrics">KPI ${rateText(g.rate)} · Thu PS ${rateText(g.psrate)}</span></header><ul class="concrete-actions brief-actions"><li>${firstAction}</li>${focusText}${learn}</ul><div class="action-links">${g.priority.length ? `<button type="button" class="quiet" data-action-queue>Xem ${g.priority.length} Shop ưu tiên</button>` : ''}${focus ? `<button type="button" class="quiet" data-focus-staff>Xem nhóm của ${esc(shortName(focus.cskh))}</button>` : ''}</div>`;
      card.querySelectorAll('[data-action-shop]').forEach(b => b.addEventListener('click', () => showShop(first[Number(b.dataset.actionShop)])));
      card.querySelector('[data-focus-staff]')?.addEventListener('click', () => selectStaff(g.cbld, focus.cskh));
      card.querySelector('[data-action-queue]')?.addEventListener('click', () => {
        const selected = $('staffFilter').value;
        $('leaderFilter').value = g.cbld; staffOptions(); $('staffFilter').value = selected;
        actionQueue = new Set(g.priority.map(s => s.row_key)); $('shopSearch').value = ''; shopSortKey = 'kpi'; shopSortAsc = false; page = 0; render();
        $('shops').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return card;
    }));
    if (!plans.length) host.innerHTML = '<p class="empty">Không có số liệu trong phạm vi này để lập chỉ đạo.</p>';
  }
  function selectStaff(leader, staff) {
    actionQueue = null; $('leaderFilter').value = leader; staffOptions(); $('staffFilter').value = staff; page = planPage = 0; render();
    $('shops').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function psChart() {
    const host = $('psChart'), { days, elapsed } = period(), pace = elapsed / days * 100; host.replaceChildren();
    $('psTimeBenchmark').textContent = `Nhịp ngày lịch tại ngày chốt: ${elapsed}/${days} ngày · ${number(pace, 2)}%`;
    if (!grouped.length) { host.innerHTML = '<p class="empty">Không có CSKH trong phạm vi này.</p>'; return; }
    const max = Math.max(100, ...grouped.map(g => g.psrate ?? 0));
    const plot = document.createElement('div'); plot.className = 'bar-plot';
    [...grouped].sort(byValue('psrate', false)).forEach(g => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'bar-row' + (g.psrate === 0 ? ' bar-zero' : '');
      b.title = `${g.cskh} · Thu PS ${number(g.ps_collected)} / Nợ PS ${number(g.ps_debt)} VND`;
      b.innerHTML = `<span class="bar-name">${esc(g.cskh)}</span><span class="bar-track"><span class="bar-fill"></span></span><span class="bar-value">${g.psrate === null ? '—' : number(g.psrate, 1) + '%'}</span>`;
      b.querySelector('.bar-fill').style.width = (g.psrate === null ? 0 : Math.max(0, g.psrate) / max * 100) + '%';
      b.addEventListener('click', () => selectStaff(g.cbld, g.cskh)); plot.append(b);
    });
    const marker = document.createElement('div'); marker.className = 'ps-time-marker'; marker.setAttribute('aria-hidden', 'true');
    plot.append(marker); host.append(plot);
    const tracks = plot.querySelectorAll('.bar-track'), box = plot.getBoundingClientRect(), first = tracks[0].getBoundingClientRect(), last = tracks[tracks.length - 1].getBoundingClientRect();
    marker.style.left = (first.left - box.left + first.width * pace / max) + 'px';
    marker.style.top = (first.top - box.top - 4) + 'px'; marker.style.height = (last.bottom - first.top + 8) + 'px';
  }
  function leaders() {
    $('leaderCards').replaceChildren(...group(visible.filter(s => s.cbld), 'cbld').sort(byValue('result', false)).map(g => {
      const card = document.createElement('button'); card.type = 'button'; card.className = 'leader-card';
      card.innerHTML = `<div class="leader-name">${esc(g.cbld)}</div><div class="leader-rates"><span>KPI tổng <b>${rateText(g.rate)}</b></span><span>Thu nợ PS <b>${rateText(g.psrate)}</b></span></div><div class="leader-metrics"><span>Thu tính KPI · triệu<b>${million(g.result)}</b></span><span>KPI · triệu<b>${million(g.kpi)}</b></span></div><div class="leader-foot">${g.count} Shop</div>`;
      card.addEventListener('click', () => { actionQueue = null; $('leaderFilter').value = g.cbld; staffOptions(); $('staffFilter').value = ''; page = planPage = 0; render(); });
      return card;
    }));
  }
  const labelCells = (body, labels) => body.querySelectorAll('tr').forEach(row => [...row.cells].forEach((c, i) => { c.dataset.label = labels[i]; }));
  function staffTable() {
    $('staffCount').textContent = grouped.length + ' CSKH · Đơn vị: triệu đồng';
    $('staffRows').innerHTML = [...grouped].sort(byValue(sortKey, sortAsc)).map(g => `<tr><td><button type="button" class="name-button" data-leader="${esc(g.cbld)}" data-staff="${esc(g.cskh)}">${esc(g.cskh)}</button></td><td>${esc(g.cbld)}</td><td>${g.count}</td><td>${million(g.kpi)}</td><td>${million(g.result)}</td><td><span class="rate-chip">${rateText(g.rate)}</span></td><td>${rateText(g.psrate)}</td></tr>`).join('');
    $('staffRows').querySelectorAll('[data-staff]').forEach(b => b.addEventListener('click', () => selectStaff(b.dataset.leader, b.dataset.staff)));
    labelCells($('staffRows'), ['CSKH', 'CBLĐ', 'Shop', 'KPI tháng · triệu', 'Thu tính KPI · triệu', '% KPI', '% Thu PS']);
  }
  function shopTable() {
    const term = $('shopSearch').value.trim().toLocaleLowerCase('vi');
    const scoped = visible.filter(s => !actionQueue || actionQueue.has(s.row_key));
    const rows = scoped.map(s => ({ ...s, rate: percent(s.result, s.kpi) })).filter(s => s.shop_id.toLocaleLowerCase('vi').includes(term))
      .sort((a, b) => byValue(shopSortKey, shopSortAsc)(a, b) || a.shop_id.localeCompare(b.shop_id, 'vi'));
    page = Math.max(0, Math.min(page, Math.ceil(rows.length / pageSize) - 1));
    document.querySelectorAll('[data-shop-sort]').forEach(b => {
      b.dataset.label ||= b.textContent;
      const active = b.dataset.shopSort === shopSortKey;
      b.textContent = b.dataset.label + ' ' + (active ? (shopSortAsc ? '↑' : '↓') : '↕');
      b.parentElement.setAttribute('aria-sort', active ? (shopSortAsc ? 'ascending' : 'descending') : 'none');
    });
    $('shopScope').textContent = actionQueue ? `Nhóm ưu tiên từ chỉ đạo: ${scoped.length} Shop / ${visible.length} Shop trong bộ lọc. KPI phía trên vẫn là toàn bộ bộ lọc, không phải riêng nhóm ưu tiên. Đơn vị: VND` : `${visible.length} dòng Shop trong phạm vi lọc · Đơn vị: VND`;
    $('clearActionQueue').hidden = !actionQueue;
    const shown = rows.slice(page * pageSize, (page + 1) * pageSize);
    $('shopRows').innerHTML = shown.map((s, i) => `<tr><td><button type="button" class="shop-button" data-row="${i}">${esc(s.shop_id)}</button>${s.quarantined ? ' <span class="tag">cách ly</span>' : ''}</td><td>${esc(s.cskh)}<span class="secondary">${esc(s.cbld)}</span></td><td>${number(s.kpi)}</td><td>${number(s.result)}</td><td>${rateText(s.rate)}</td><td>${number(s.ps_debt)}</td><td>${number(s.ps_collected)}</td><td>${number(s.cash_sap)}</td><td>${number(s.remaining)}</td></tr>`).join('');
    $('shopRows').querySelectorAll('[data-row]').forEach(b => b.addEventListener('click', () => showShop(shown[Number(b.dataset.row)])));
    labelCells($('shopRows'), ['Shop', 'CBLĐ / CSKH', 'KPI tháng', 'Thu tính KPI', '% KPI', 'Nợ PS', 'Thu PS', 'Tiền thực thu', 'Còn phải thu KPI']);
    $('paginationInfo').textContent = rows.length ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, rows.length)} / ${rows.length}` : '0 Shop';
    $('prevPage').disabled = page === 0; $('nextPage').disabled = (page + 1) * pageSize >= rows.length;
  }
  // Fallback: the stand-alone entry page for this Shop. Only the Shop code and the current view travel in the address; who may
  // enter for the Shop is decided by the server when the entry is saved, never by this address.
  function staffLink(s) {
    const q = new URLSearchParams({ shop: s.shop_id, from: 'dashboard' });
    const leader = $('leaderFilter').value, staff = $('staffFilter').value, term = $('shopSearch').value.trim();
    if (leader) q.set('l', leader);
    if (staff) q.set('s', staff);
    if (term) q.set('q', term);
    if (shopSortKey !== 'kpi' || shopSortAsc) { q.set('k', shopSortKey); if (shopSortAsc) q.set('a', '1'); }
    if (page) q.set('pg', String(page));
    return `<a class="back-link" id="staffInputLink" href="staff.html?${esc(q.toString())}">Mở trang nhập riêng</a>`;
  }
  // Coming back from the entry page: same filters, same page, and the same Shop open.
  function restoreView() {
    const q = new URLSearchParams(location.search);
    if (![...q.keys()].length) return;
    const leader = q.get('l'), staff = q.get('s'), sortKey = q.get('k'), pageNo = Number(q.get('pg') || 0), open = q.get('open');
    if (leader && unique(shops.map(s => s.cbld)).includes(leader)) { $('leaderFilter').value = leader; staffOptions(); }
    if (staff && [...$('staffFilter').options].some(o => o.value === staff)) $('staffFilter').value = staff;
    $('shopSearch').value = (q.get('q') || '').slice(0, 60);
    if (sortKey && [...document.querySelectorAll('[data-shop-sort]')].some(b => b.dataset.shopSort === sortKey)) { shopSortKey = sortKey; shopSortAsc = q.get('a') === '1'; }
    page = Number.isInteger(pageNo) && pageNo > 0 && pageNo < 1000 ? pageNo : 0;
    render();
    const row = open && (visible.find(s => s.shop_id === open) || shops.find(s => s.shop_id === open));
    if (row) showShop(row);
    history.replaceState(null, '', location.pathname);  // a reload does not reopen the Shop
  }
  // ---- entry inside the Shop detail: same form and same server functions as the stand-alone page (entry.js)
  let dialogShop = null, saved = [];  // saved: entries made in this view that the public layers may not carry yet
  const ENTRY_HTML = s => `<section class="inline-entry" id="inlineEntry"><button type="button" class="action-link" id="entryOpen">Nhập kế hoạch / Thanh toán</button>
<div class="deep" id="entryConfirm" hidden aria-live="polite"><dl class="deep-grid"><div><dt>CBLĐ</dt><dd id="entCbld">—</dd></div><div><dt>CSKH phụ trách</dt><dd id="entCskh">—</dd></div></dl>
<p class="deep-ask" id="entAsk"></p><div class="deep-actions"><button type="button" id="entYes" hidden>Đúng, tôi là người này</button><button type="button" id="entNo" class="quiet" hidden>Không phải tôi</button></div></div>
<div id="entryHost" hidden></div>${staffLink(s)}</section>`;
  function wireEntry(s) {
    const open = $('entryOpen'); if (!open) return;
    const ask = text => { if (dialogShop === s) $('entAsk').textContent = text; };
    open.addEventListener('click', async () => {
      open.hidden = true; $('entryConfirm').hidden = false; $('entCskh').textContent = '—'; $('entCbld').textContent = '—'; ask('Đang kiểm tra phân công hiện hành…');
      const found = await window.NgEntry.findOwner(s.shop_id, s.cskh);
      if (dialogShop !== s) return;  // the detail was closed or another Shop opened meanwhile
      if (!found || found.error) {
        ask(found && found.error ? (found.error === 'UNREACHABLE' ? 'Chưa kết nối được. Vui lòng thử lại.' : window.ngExplain(found.error))
          : 'Không tìm thấy Shop này trong phân công hiện hành. Hãy dùng trang nhập riêng bên dưới.');
        open.hidden = false; return;
      }
      $('entCskh').textContent = found.cskh; $('entCbld').textContent = s.cbld && found.cskh === s.cskh ? s.cbld : '—';  // the Dashboard copy may be older than the assignment
      ask('Xác nhận bạn là người nhập cho Shop này:'); $('entYes').textContent = 'Đúng, tôi là ' + found.cskh; $('entYes').hidden = false; $('entNo').hidden = false;
      $('entNo').onclick = () => { $('entYes').hidden = true; $('entNo').hidden = true; open.hidden = false; $('entryConfirm').hidden = true; };
      $('entYes').onclick = () => {
        $('entYes').hidden = true; $('entNo').hidden = true; $('entryConfirm').querySelector('.deep-grid').hidden = true; ask('Người nhập: ' + found.cskh);
        const host = $('entryHost'), form = window.NgEntry.mount(host, { getOwner: () => ({ cskh: found.cskh, shop: s.shop_id }), onSaved: info => afterSave(s, info) });
        host.hidden = false; form.focus(); host.scrollIntoView({ block: 'nearest' });
      };
    });
  }
  // layers the server carries after a staff entry: only these two travel, the accounting snapshot stays as it is
  async function refreshStaff() {
    try {
      const res = await load();
      if (res.error || !res.payments || !res.plans) return false;
      data.payments = res.payments; data.plans = { ...res.plans, items: window.ngTable(res.plans.items) };
      [data.payments, data.plans].forEach(layer => (layer?.items || []).forEach(i => { if (i.cskh) i.cskh = String(i.cskh).replace(/^CSKH:/, ''); }));
      return true;
    } catch { return false; }
  }
  async function afterSave(s, info) {
    if (info.already) return;
    saved.push({ ...info, shop: s.shop_id }); drawLists(s);
    if (!await refreshStaff()) return;
    // an entry leaves "just saved" only once the refreshed layers really carry it (payments: only when the view lists them)
    const has = x => x.kind === 'plan' ? data.plans.items.some(p => p.shop_id === x.shop && p.expected_date === x.iso && Number(p.amount) === Number(x.amount))
      : (data.payments.items || []).some(p => p.shop_id === x.shop && p.reported_date === x.iso && Number(p.amount) === Number(x.amount));
    saved = saved.filter(x => !has(x));
    paymentLayer(); planLayer(); drawLists(s);
  }
  function drawLists(s) {
    const host = $('dialogLists'); if (!host || dialogShop !== s) return;
    const mine = saved.filter(x => x.shop === s.shop_id), line = (iso, amount, extra) => `<li>${dmy(iso)} · <b>${number(amount)} đ</b>${extra || ''}</li>`;
    const pays = (data.payments.items || []).filter(p => p.shop_id === s.shop_id).map(p => line(p.reported_date, p.amount, ' · ' + esc(stateName(p.state)))),
      newPays = mine.filter(x => x.kind === 'payment').map(x => line(x.iso, x.amount, ' · vừa ghi nhận')),
      plans = data.plans.items.filter(p => p.shop_id === s.shop_id).map(p => line(p.expected_date, p.amount)),
      newPlans = mine.filter(x => x.kind === 'plan').map(x => line(x.iso, x.amount, ' · vừa ghi nhận'));
    const list = (rows, empty) => rows.length ? '<ul class="plain-list">' + rows.join('') + '</ul>' : `<p class="muted">${empty}</p>`;
    host.innerHTML = `<h3 class="src-head"><span class="src-tag cskh">CSKH</span> Khách báo đã thanh toán</h3><p class="muted src-note">Do CSKH khai báo, chưa phải tiền thu trên SAP.</p>`
      + (!data.payments.items ? `<p class="muted">${TOTALS_ONLY}</p>${newPays.length ? list(newPays) : ''}` : list(newPays.concat(pays), 'Chưa có khai báo.'))
      + `<h3 class="src-head"><span class="src-tag cskh">CSKH</span> Kế hoạch thu</h3><p class="muted src-note">Kế hoạch dự kiến, chưa phải tiền đã thu.</p>` + list(newPlans.concat(plans), 'Chưa có kế hoạch.');
  }
  function showShop(s) {
    $('dialogTitle').textContent = s.shop_id; dialogShop = s; saved = [];
    const cells = [['kpi', 'KPI tháng'], ['result', 'Thu tính KPI (gồm bù trừ)'], ['ps_debt', 'Nợ phát sinh'], ['ps_collected', 'Thu nợ phát sinh'],
      ['cash_sap', 'Tiền thực thu SAP'], ['offset_sap', 'Bù trừ SAP'], ['remaining', 'Còn phải thu KPI'], ['in_term', 'Dư nợ SAP trong hạn *'], ['overdue', 'Dư nợ SAP quá hạn *']]
      .filter(([k]) => !hidden.has(k)).map(([k, label]) => [label, s[k]]);
    const who = [s.cbld, s.cskh].filter(Boolean).map(esc).join(' · '), held = s.quarantined ? '<b>đang cách ly</b>' : '';
    $('dialogBody').innerHTML = (who || held ? `<p class="owner-line">${[who, held].filter(Boolean).join(' · ')}</p>` : '') + (s.cskh ? ENTRY_HTML(s) : '')
      + `<h3 class="src-head"><span class="src-tag sap">SAP</span> Số liệu kế toán</h3><div class="dialog-grid">${cells.map(([l, v]) => `<div>${l}<strong>${number(v)}</strong></div>`).join('')}</div>${hidden.has('overdue') ? '' : '<p class="dialog-note">* Dư nợ theo sheet tuổi nợ có sẵn trong MD, không được làm mới trong chu kỳ này.</p>'}<div id="dialogLists"></div>`;
    $('dialogBody').insertAdjacentHTML('beforeend', shopBreakdown(s));
    drawLists(s); wireEntry(s);
    $('shopDialog').showModal();
  }
  const stateName = code => (STATES.find(s => s[0] === code) || [code, code])[1];
  const TOTALS_ONLY = 'Khai báo thanh toán chỉ công bố tổng theo trạng thái.';
  function paymentLayer() {
    // the public view carries totals by state only: they cover everything and do not follow the staff filters
    const totalsOnly = !data.payments.items, items = totalsOnly ? [] : filtered(data.payments.items);
    $('paymentScope').textContent = (data.payments.reconciled_as_of ? `Đối chiếu với dữ liệu SAP chốt ngày ${dmy(data.payments.reconciled_as_of)}` : 'Chưa chạy đối chiếu.')
      + (totalsOnly ? ` ${TOTALS_ONLY} Tổng toàn bộ, không theo bộ lọc.` : '');
    $('paymentStates').innerHTML = STATES.map(([code, label]) => {
      const of = items.filter(i => i.state === code), t = totalsOnly ? (data.payments.totals || []).find(x => x.state === code) : null;
      const count = totalsOnly ? Number(t?.count || 0) : of.length, amount = totalsOnly ? Number(t?.amount || 0) : of.reduce((v, i) => v + Number(i.amount), 0);
      return `<div class="state" data-state="${code}"><span>${label}</span><strong>${count}</strong><small>khai báo ${number(amount)} đ</small></div>`;
    }).join('');
    $('paymentRows').closest('.scroll').hidden = totalsOnly;
    if (totalsOnly) return $('paymentRows').replaceChildren();
    $('paymentRows').innerHTML = items.length ? items.slice().reverse().slice(0, 100).map(i => `<tr><td>${esc(i.shop_id)}</td><td>${esc(i.cskh)}</td><td>${dmy(i.reported_date)}</td><td>${number(i.amount)}</td><td>${esc(stateName(i.state))}</td><td>${i.matched_amount ? number(i.matched_amount) : '—'}</td><td>${esc((i.flags || []).map(f => FLAGS[f] || f).join(', '))}</td></tr>`).join('') : '<tr><td colspan="7" class="empty">Chưa có khai báo trong phạm vi này.</td></tr>';
    labelCells($('paymentRows'), ['Shop', 'CSKH', 'Ngày khách báo', 'Số tiền khai báo', 'Đối chiếu', 'Đã xác nhận', 'Cờ']);
  }
  function planLayer() {
    const all = filtered(data.plans.items), month = data.accounting.period, items = all.filter(p => (p.expected_date || '').startsWith(month));
    const total = items.reduce((v, p) => v + Number(p.amount), 0), size = pageSize;
    planPage = Math.max(0, Math.min(planPage, Math.ceil(items.length / size) - 1));
    $('planScope').textContent = `Kỳ ${month.split('-').reverse().join('/')}: ${items.length} đợt · tổng dự kiến ${number(total)} đ. Ngoài kỳ này: ${all.length - items.length} đợt.`;
    $('planRows').innerHTML = items.length ? items.slice(planPage * size, (planPage + 1) * size).map(p => `<tr><td>${dmy(p.expected_date)}</td><td>${esc(p.shop_id)}</td><td>${esc(p.cskh)}</td><td>${number(p.amount)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">Chưa có kế hoạch trong kỳ.</td></tr>';
    labelCells($('planRows'), ['Ngày dự kiến', 'Shop', 'CSKH', 'Số tiền dự kiến']);
    $('planInfo').textContent = items.length ? `${planPage * size + 1}–${Math.min((planPage + 1) * size, items.length)} / ${items.length}` : '0';
    $('planPrev').disabled = planPage === 0; $('planNext').disabled = (planPage + 1) * size >= items.length;
  }
  function render() {
    visible = filtered(shops); totals = sum(visible); grouped = group(visible.filter(s => s.cbld && s.cskh), 'cskh');  // a Shop without an owner stays in every total; it is never shown as a group
    const rate = percent(totals.result, totals.kpi), ps = percent(totals.ps_collected, totals.ps_debt);
    $('resultMetric').textContent = million(totals.result); $('kpiMetric').textContent = million(totals.kpi);
    $('cashMetric').textContent = million(totals.cash_sap); $('offsetMetric').textContent = million(totals.offset_sap);
    $('rateMetric').textContent = rateText(rate); $('completionBar').style.width = Math.max(0, Math.min(100, rate ?? 0)) + '%';
    $('rateContext').textContent = rate === null ? 'Không có mẫu số dương' : 'Trên KPI tháng';
    $('psRateMetric').textContent = rateText(ps); $('psCompletionBar').style.width = Math.max(0, Math.min(100, ps ?? 0)) + '%';
    const missing = visible.filter(s => s.ps_debt === null || s.ps_collected === null).length;
    $('psAmountMetric').textContent = `${million(totals.ps_collected)} / ${million(totals.ps_debt)} triệu` + (missing ? ` · thiếu số ở ${missing} dòng` : '');
    $('scopeSummary').textContent = `Phạm vi: ${number(shopCount(visible))} dòng Shop · ${unique(visible.map(s => s.cbld)).length} CBLĐ` + ` · ${grouped.length} CSKH`;
    breakdownPanel();
    dailyChart(); dailyPlan(); leaders();
    directorBoard(); psChart(); staffTable(); shopTable(); paymentLayer(); planLayer();
  }
  function header() {
    const a = data.accounting, actual = a.channel === 'ACTUAL';
    $('channelBar').textContent = actual ? 'SỐ KẾ TOÁN ĐÃ CHỐT' : 'TẠM TÍNH · chưa phải số kế toán đã chốt';
    $('channelBar').classList.toggle('actual', actual);
    $('statusText').textContent = actual ? 'Số kế toán đã chốt' : 'Số liệu tạm tính';
    $('asOf').textContent = dmy(a.data_as_of);
    $('periodText').textContent = `Kỳ ${a.period.split('-').reverse().join('/')}`;
    $('actualLegend').textContent = `Thu tính KPI tại ${dmy(a.data_as_of)}`;
    const rows = a.shops || [];
    const outside = a.outside_scope_rows ?? rows.filter(s => s.scope !== 'IN_SCOPE').length;
    const held = a.held_rows ?? rows.filter(s => s.scope === 'IN_SCOPE' && s.quarantined).length;
    const notes = [...(a.meta.notes || []), `Ngày chốt: ${a.meta.data_as_of_basis === 'OWNER_CONFIRMED' ? 'Giám đốc xác nhận' : 'chưa được xác nhận'}.`,
      `${outside} dòng VHM chờ quyết định phạm vi: không nằm trong bất kỳ tổng nào.`, `${held} dòng trong phạm vi đang cách ly (vẫn nằm trong tổng, có gắn nhãn).`];
    if (a.meta.publication_hold?.length) notes.push('Số liệu đang được giữ lại chờ xử lý: ' + reasonText(a.meta.publication_hold) + '.');
    if (!actual && a.meta.not_actual_because?.length) notes.push('Chưa đủ điều kiện là số kế toán đã chốt: ' + reasonText(a.meta.not_actual_because) + '.');
    $('evidenceList').replaceChildren(...notes.map(n => { const li = document.createElement('li'); li.textContent = plainNote(n); return li; }));
  }
  // The last public view is kept in this browser. An unchanged day costs a few bytes; after a staff entry only the staff
  // layers travel, because an accounting snapshot never changes once published.
  const KEY = 'ng-dashboard-v4';  // v4: the public view now carries cash, offset and the breakdown; a view kept under v3 lacks them
  const readKept = () => { try { const k = JSON.parse(localStorage.getItem(KEY)); return k?.version && k.accounting ? k : null; } catch { return null; } };
  const keep = res => { try { localStorage.setItem(KEY, JSON.stringify(res)); } catch { /* storage unavailable: load in full next time */ } };
  const forget = () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } };
  async function load() {
    const kept = readKept(), full = () => window.ngCall('ng_dashboard_view', {});
    let res = await window.ngCall('ng_dashboard_view', kept ? { p_known: kept.version, p_snapshot: kept.accounting.snapshot_id } : {});
    if (res.unchanged) {
      if (kept && res.version === kept.version) return kept;
      res = await full();
    }
    if (res.accounting_unchanged) {
      if (kept?.accounting.snapshot_id === res.accounting_unchanged) res = { ...res, accounting: kept.accounting, accounting_unchanged: undefined };
      else res = await full();
    }
    if (res.view === 'PUBLIC' && res.version && res.accounting) keep(res);
    else if (res.error && res.error !== 'RATE_LIMITED') forget();
    return res;
  }
  // No timer: a page left open asks again only when someone comes back to it, at most every five minutes.
  function watch(version) {
    let checked = Date.now();
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible' || Date.now() - checked < 5 * 60000) return;
      checked = Date.now();
      try {
        const kept = readKept();
        const res = await window.ngCall('ng_dashboard_view', { p_known: version, ...(kept ? { p_snapshot: kept.accounting.snapshot_id } : {}) });
        if (!res.unchanged && !res.error) $('newData').hidden = false;
      } catch { /* try again on the next visit to the page */ }
    });
  }
  async function start() {
    const fail = text => { $('loadError').textContent = text; $('loadError').hidden = false; $('channelBar').textContent = 'KHÔNG CÓ DỮ LIỆU'; };
    let problem = null;
    try { data = await load(); if (data.error) problem = window.ngExplain(data.error); }
    catch { problem = 'Chưa tải được dữ liệu. Vui lòng thử lại.'; }
    if (problem) {
      // too many requests or no connection: show the copy this browser already has, and say so
      const kept = !data?.error || data.error === 'RATE_LIMITED' ? readKept() : null;
      if (!kept) return fail(problem);
      data = kept;
      $('loadError').textContent = problem + ' Đang hiển thị bản đã lưu trên trình duyệt này.'; $('loadError').hidden = false;
    }
    if (!data.accounting) return fail('Chưa có số liệu kế toán để hiển thị.');
    data.accounting = { ...data.accounting, shops: window.ngTable(data.accounting.shops) };
    data.plans = { ...data.plans, items: window.ngTable(data.plans.items) };
    // migrated Legacy events keep the owner as "CSKH:<name>" in the store; show and filter by the name
    [data.payments, data.plans].forEach(layer => (layer?.items || []).forEach(i => { if (i.cskh) i.cskh = String(i.cskh).replace(/^CSKH:/, ''); }));
    // totals and charts cover shops in scope only
    const source = data.accounting.shops.filter(s => s.scope === 'IN_SCOPE');
    hidden = new Set(METRICS.concat('in_term', 'overdue').filter(k => source.length && !source.some(s => k in s)));
    shops = source.map((s, i) => ({ ...s, row_key: i, cbld: s.cbld || '', cskh: s.cskh || '',
      ...Object.fromEntries(METRICS.map(k => [k, s[k] === null || s[k] === undefined ? null : Number(s[k])])) }));
    const cb = data.accounting.meta && data.accounting.meta.collection_breakdown;
    breakdown = cb && cb.version && source.length && CB_FIELDS.every(f => f in source[0]) && Object.values(cb.checks || {}).length && Object.values(cb.checks).every(Boolean) ? cb : null;  // unreconciled or absent: not shown
    if (hidden.has('cash_sap')) {
      document.body.classList.add('public-view');
      ['cashMetric', 'offsetMetric'].forEach(id => { $(id).closest('article').hidden = true; });
    }
    header(); $('content').hidden = false;
    options($('leaderFilter'), unique(shops.map(s => s.cbld)), 'Tất cả CBLĐ', ''); staffOptions();
    $('leaderFilter').addEventListener('change', () => { actionQueue = null; staffOptions(); page = planPage = 0; render(); });
    $('staffFilter').addEventListener('change', () => { actionQueue = null; page = planPage = 0; render(); });
    $('clearActionQueue').addEventListener('click', () => { actionQueue = null; page = 0; shopTable(); });
    $('resetButton').addEventListener('click', () => { actionQueue = null; shopSortKey = 'kpi'; shopSortAsc = false; $('leaderFilter').value = ''; staffOptions(); $('staffFilter').value = ''; $('shopSearch').value = ''; page = planPage = 0; render(); });
    $('shopSearch').addEventListener('input', () => { page = 0; shopTable(); });
    $('prevPage').addEventListener('click', () => { page--; shopTable(); }); $('nextPage').addEventListener('click', () => { page++; shopTable(); });
    $('planPrev').addEventListener('click', () => { planPage--; planLayer(); }); $('planNext').addEventListener('click', () => { planPage++; planLayer(); });
    document.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => { sortAsc = sortKey === b.dataset.sort ? !sortAsc : false; sortKey = b.dataset.sort; staffTable(); }));
    document.querySelectorAll('[data-shop-sort]').forEach(b => b.addEventListener('click', () => { shopSortAsc = shopSortKey === b.dataset.shopSort ? !shopSortAsc : false; shopSortKey = b.dataset.shopSort; page = 0; shopTable(); }));
    $('closeDialog').addEventListener('click', () => $('shopDialog').close());
    $('shopDialog').addEventListener('close', () => { dialogShop = null; });
    $('infoButton').addEventListener('click', () => { $('evidence').open = true; $('evidence').scrollIntoView({ behavior: 'smooth' }); });
    $('newData').addEventListener('click', () => location.reload());
    render();
    restoreView();
    if (data.version) watch(data.version);
    let timer; window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { dailyChart(); psChart(); }, 100); });
  }
  start();
})();
