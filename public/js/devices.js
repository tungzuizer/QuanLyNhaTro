// Danh sách thiết bị được phép truy cập (tab Cài đặt). Dùng fetchAPI, escapeHtml, showToast, showConfirm của app.js

async function loadDevices() {
  const list = document.getElementById('device-list');
  if (!list) return;
  try {
    const devices = await fetchAPI('/api/devices');
    const time = ms => new Date(Number(ms)).toLocaleString('vi-VN');
    list.innerHTML = devices.map(d => `
      <div class="device-row">
        <div>
          <strong>${escapeHtml(d.name)}</strong>${d.current ? ' <span class="device-current">Thiết bị này</span>' : ''}
          <div class="help-text">Cho phép lúc ${time(d.created_at)} · Dùng gần nhất ${time(d.last_seen)} · IP ${escapeHtml(d.ip)}</div>
        </div>
        <button type="button" class="btn btn-sm btn-danger" onclick="removeDevice(${Number(d.id)}, ${d.current})">${d.current ? 'Đăng xuất' : 'Thu hồi'}</button>
      </div>
    `).join('');
  } catch (err) {
    console.error(err);
  }
}

async function removeDevice(id, isCurrent) {
  const ok = await showConfirm(isCurrent
    ? 'Đăng xuất thiết bị này? Lần sau bạn cần mật khẩu và mã gửi qua email.'
    : 'Thu hồi quyền của thiết bị này? Thiết bị sẽ bị đăng xuất ngay.');
  if (!ok) return;
  try {
    await fetchAPI(`/api/devices/${id}`, { method: 'DELETE' });
    if (isCurrent) {
      localStorage.removeItem('isAuthenticated');
      location.reload();
      return;
    }
    showToast('Đã thu hồi quyền truy cập', 'success');
    loadDevices();
  } catch (err) {
    console.error(err);
  }
}
