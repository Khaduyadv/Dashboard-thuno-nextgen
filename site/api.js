'use strict';
// One adapter for the cloud Data API and the local development server: POST <apiBase>/rpc/<function>.
window.ngCall = async function ngCall(fn, args = {}) {
  const { apiBase, publishableKey } = window.NG_CONFIG;
  const headers = { 'Content-Type': 'application/json' };
  if (publishableKey) headers.apikey = publishableKey;
  const response = await fetch(`${apiBase}/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args), cache: 'no-store' });
  if (!response.ok) throw new Error('HTTP_' + response.status);
  return response.json();
};
// The public view sends a table as column names once plus rows; a coded column points into the list of names.
window.ngTable = function ngTable(table) {
  if (!table || Array.isArray(table)) return table || [];
  const constants = Object.entries(table.constants || {});
  return table.rows.map(row => Object.fromEntries(constants.concat(table.columns.map((column, i) =>
    [column, table.coded.includes(column) && row[i] !== null ? table.names[row[i]] : row[i]]))));
};
window.NG_MESSAGES = Object.freeze({
  WORKSPACE_CLOSED: 'Trang nhập liệu đang đóng.', NOT_AUTHORIZED: 'Bạn chưa được cấp quyền xem trang này.',
  AMOUNT_NOT_WHOLE_VND: 'Số tiền phải là số đồng nguyên.', AMOUNT_OUT_OF_RANGE: 'Số tiền ngoài giới hạn.',
  DATE_INVALID: 'Ngày không hợp lệ.', REPORTED_DATE_IN_FUTURE: 'Ngày khách báo thanh toán không được ở tương lai.',
  DUPLICATE_SUSPECTED: 'Đã có bản ghi cùng shop, số tiền và ngày.', RATE_LIMITED: 'Đang có quá nhiều lượt truy cập, vui lòng thử lại sau ít phút.',
  SHOP_RATE_LIMITED: 'Shop này đã nhận nhiều khai báo trong một giờ qua, vui lòng thử lại sau.',
  SHOP_NOT_IN_ASSIGNMENT: 'Shop chưa có trong phân công.', SHOP_NOT_ASSIGNED_TO_SELECTED_CSKH: 'Shop không thuộc CSKH đã chọn.',
  IDEMPOTENCY_KEY_REUSED: 'Mã yêu cầu đã dùng cho nội dung khác.', REQUEST_ID_REQUIRED: 'Trang đã cũ, vui lòng tải lại.',
  SERVER_BUSY: 'Hệ thống đang bận, bấm gửi lại (không bị ghi trùng).'
});
// A code the person cannot act on is never shown; it falls back to a plain sentence.
window.ngExplain = code => window.NG_MESSAGES[code] || 'Chưa ghi nhận được. Vui lòng thử lại hoặc báo quản trị viên.';
