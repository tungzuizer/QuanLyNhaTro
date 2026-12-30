// Nơi DUY NHẤT quyết định "chỉ số điện cũ" của một phòng trong một tháng.
// Hóa đơn, nhập điện (từng phòng / hàng loạt) và trợ lý chat đều dùng chung để không lệch số nhau.

const toYM = (year, month) => parseInt(year, 10) * 100 + parseInt(month, 10);

function dateToYM(date) {
  if (!date) return 0;
  if (typeof date === 'string') {
    const [y, m] = date.split('T')[0].split('-');
    return toYM(y, m) || 0;
  }
  return toYM(date.getFullYear(), date.getMonth() + 1) || 0;
}

// saved:  bản ghi điện của chính tháng đang xét (nếu đã nhập)
// prior:  bản ghi điện gần nhất TRƯỚC tháng đang xét (không bắt buộc là tháng liền trước)
// tenant: người thuê mới nhất { handover_electricity, start_date }
function pickOldReading({ year, month, saved, prior, tenant }) {
  if (saved) return { value: saved.old_reading, source: 'saved' };

  const ym = toYM(year, month);
  const handover = tenant ? parseFloat(tenant.handover_electricity) || 0 : 0;
  const startYM = tenant ? dateToYM(tenant.start_date) : 0;

  // Số bàn giao chỉ dùng cho kỳ đầu tiên của khách hiện tại, không áp cho các tháng trước khi khách vào
  if (handover > 0 && ym >= startYM && (!prior || toYM(prior.year, prior.month) < startYM)) {
    return { value: handover, source: 'handover' };
  }
  if (prior) return { value: prior.new_reading, source: 'history' };
  return { value: 0, source: 'none' };
}

async function getOldReading(db, roomId, year, month) {
  const saved = await db.prepare(
    'SELECT * FROM electricity_readings WHERE room_id = ? AND year = ? AND month = ?'
  ).get(roomId, parseInt(year, 10), parseInt(month, 10));

  const prior = await db.prepare(
    'SELECT new_reading, year, month FROM electricity_readings WHERE room_id = ? AND (year * 100 + month) < ? ORDER BY year DESC, month DESC LIMIT 1'
  ).get(roomId, toYM(year, month));

  const tenant = await db.prepare(
    'SELECT handover_electricity, start_date FROM tenants WHERE room_id = ? ORDER BY id DESC LIMIT 1'
  ).get(roomId);

  return { ...pickOldReading({ year, month, saved, prior, tenant }), saved, tenant };
}

module.exports = { pickOldReading, getOldReading };
