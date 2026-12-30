// API Base URL (Dùng relative path vì chạy cùng server)
const API_BASE = '';

// Khởi tạo State toàn cục
let currentState = {
  currentTab: 'dashboard',
  rooms: [],
  selectedRoomId: null,
  selectedRoomData: null,
  electricityPrice: 3500
};

// Khởi chạy khi DOM load xong
document.addEventListener('DOMContentLoaded', () => {
  checkAuthentication();
});

// ==========================================
// XÁC THỰC MẬT KHẨU
// ==========================================
async function checkAuthentication() {
  const overlay = document.getElementById('login-overlay');
  const form = document.getElementById('login-form');
  const passwordInput = document.getElementById('login-password');
  const errorMsg = document.getElementById('login-error');

  const codeInput = document.getElementById('login-code');
  const codeGroup = document.getElementById('login-code-group');
  let challenge = null; // khác null: mật khẩu đã đúng, đang chờ mã gửi qua email

  const setStep = (newChallenge, sentTo = '') => {
    challenge = newChallenge;
    passwordInput.value = '';
    codeInput.value = '';
    passwordInput.style.display = challenge ? 'none' : '';
    passwordInput.required = !challenge;
    codeGroup.style.display = challenge ? '' : 'none';
    document.getElementById('login-code-hint').textContent = `Thiết bị mới. Nhập mã 6 số đã gửi tới ${sentTo}`;
    (challenge ? codeInput : passwordInput).focus();
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = form.querySelector('button[type="submit"]');
    errorMsg.style.display = 'none';
    submitBtn.disabled = true;
    try {
      const res = await fetch(`${API_BASE}/api/login${challenge ? '/verify' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(challenge ? { challenge, code: codeInput.value } : { password: passwordInput.value })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // 410: mã hết hạn hoặc sai quá nhiều lần -> quay lại bước mật khẩu
        if (res.status === 410) setStep(null);
        throw new Error(data.error || `Lỗi hệ thống (${res.status})`);
      }
      if (data.needCode) {
        setStep(data.challenge, data.sentTo);
        return;
      }
    } catch (err) {
      errorMsg.textContent = err instanceof TypeError ? 'Không kết nối được tới máy chủ!' : err.message;
      errorMsg.style.display = 'block';
      const input = challenge ? codeInput : passwordInput;
      input.value = '';
      input.focus();
      return;
    } finally {
      submitBtn.disabled = false;
    }
    setStep(null);
    localStorage.setItem('isAuthenticated', 'true');
    overlay.style.display = 'none';
    startAppOnce();
  });

  // Cờ này chỉ để khỏi nháy màn hình đăng nhập; quyền truy cập do cookie phiên ở server quyết định
  if (localStorage.getItem('isAuthenticated') !== 'true') {
    showLogin();
    return;
  }
  const session = await fetch(`${API_BASE}/api/session`).catch(() => null);
  if (session && session.status === 401) {
    showLogin();
  } else {
    startAppOnce();
  }
}

function showLogin() {
  localStorage.removeItem('isAuthenticated');
  document.getElementById('login-overlay').style.display = 'flex';
}

// Đăng nhập lại khi phiên hết hạn giữa chừng thì không khởi tạo app lần hai
let appStarted = false;
function startAppOnce() {
  if (appStarted) return;
  appStarted = true;
  initApp();
}

// ==========================================
// KHỞI TẠO ỨNG DỤNG
// ==========================================
function initApp() {
  // Khởi tạo menu điều hướng trên mobile
  initMobileMenu();

  // 1. Quản lý Router / Tabs
  initTabs();

  // 2. Load Dữ liệu ban đầu
  loadSettings();
  loadDashboardData();

  // 3. Đăng ký các Event Listeners
  registerEventListeners();

  // 4. Khởi tạo dropdown tháng/năm ở Tab điện năng
  initElectricDateDropdowns();

  // Khôi phục Tab đã chọn từ localStorage
  const savedTab = localStorage.getItem('currentTab') || 'dashboard';
  switchTab(savedTab);



  const savedElecRoom = localStorage.getItem('selectedElecRoomId');
  if (savedElecRoom) {
    setTimeout(() => {
      const select = document.getElementById('elec-room-select');
      if (select) {
        select.value = savedElecRoom;
        select.dispatchEvent(new Event('change'));
      }
    }, 200);
  }

  // 5. Tải thông báo phòng chưa đóng tiền
  loadNotifications();
  // Tự động làm mới thông báo mỗi 5 phút
  setInterval(loadNotifications, 5 * 60 * 1000);

  // 6. Khởi tạo cài đặt quyền thông báo đẩy
  initPushNotifications();

  // 7. Khởi tạo WebGL Liquid Glass cho bottom nav (mobile)
  initLiquidGlassWebGL();

}

// ==========================================
// TABS & ROUTING LOGIC
// ==========================================
function initTabs() {
  const navItems = document.querySelectorAll('.nav-item');
  const bottomNavItems = document.querySelectorAll('.bottom-nav-item[data-tab]');

  const handleTabClick = (item) => {
    const tabId = item.getAttribute('data-tab');
    switchTab(tabId);
  };

  navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      handleTabClick(item);
    });
  });

  bottomNavItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      handleTabClick(item);
    });
  });

  initMobileDrawer();
}

function initMobileDrawer() {
  const btnMore = document.getElementById('btn-more-menu');
  const overlay = document.getElementById('mobile-drawer-overlay');
  const drawer = document.getElementById('mobile-drawer');
  const drawerItems = document.querySelectorAll('.mobile-drawer-item');

  if (!btnMore || !overlay) return;

  const openDrawer = () => {
    overlay.classList.add('open');
  };

  const closeDrawer = () => {
    overlay.classList.remove('open');
  };

  btnMore.addEventListener('click', (e) => {
    e.preventDefault();
    openDrawer();
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeDrawer();
  });

  drawerItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const tabId = item.getAttribute('data-tab');
      if (tabId) {
        switchTab(tabId);
        closeDrawer();
      }
    });
  });
}

function initMobileMenu() {
  const mobileToggle = document.getElementById('mobile-menu-toggle');
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const navItems = document.querySelectorAll('.nav-item');

  if (mobileToggle && sidebar && overlay) {
    mobileToggle.addEventListener('click', () => {
      sidebar.classList.toggle('active');
      overlay.classList.toggle('active');
    });

    overlay.addEventListener('click', () => {
      sidebar.classList.remove('active');
      overlay.classList.remove('active');
    });

    // Khi chọn 1 mục lục trên mobile, tự động đóng menu
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        sidebar.classList.remove('active');
        overlay.classList.remove('active');
      });
    });
  }
}

function initLiquidGlassWebGL() {
  // Pure CSS Frosted Glass (Floating Island) is used for iOS styling
  return;
}

function switchTab(tabId) {
  currentState.currentTab = tabId;
  localStorage.setItem('currentTab', tabId);

  // Cập nhật Active class trên Sidebar
  document.querySelectorAll('.nav-item').forEach(item => {
    if (item.getAttribute('data-tab') === tabId) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });

  // Cập nhật Active class & icon outline/fill trên Bottom Navigation (iOS Style)
  const navIconMap = {
    dashboard: { active: 'bi-house-door-fill', inactive: 'bi-house-door' },
    rooms: { active: 'bi-key-fill', inactive: 'bi-key' },
    electricity: { active: 'bi-lightning-charge-fill', inactive: 'bi-lightning' },
    payments: { active: 'bi-wallet-fill', inactive: 'bi-wallet2' },
    invoice: { active: 'bi-receipt-cutoff', inactive: 'bi-receipt' }
  };

  document.querySelectorAll('.bottom-nav-item[data-tab]').forEach(item => {
    const tId = item.getAttribute('data-tab');
    const iconEl = item.querySelector('.bottom-nav-icon i, .center-btn-bubble i');
    if (tId === tabId) {
      item.classList.add('active');
      if (iconEl && navIconMap[tId]) {
        iconEl.className = `bi ${navIconMap[tId].active}`;
      }
    } else {
      item.classList.remove('active');
      if (iconEl && navIconMap[tId]) {
        iconEl.className = `bi ${navIconMap[tId].inactive}`;
      }
    }
  });

  // Cập nhật trạng thái nút Cài đặt trên Mobile Topbar
  const btnMobileSettings = document.getElementById('btn-mobile-settings');
  if (btnMobileSettings) {
    if (tabId === 'settings') {
      btnMobileSettings.classList.add('active');
    } else {
      btnMobileSettings.classList.remove('active');
    }
  }

  // Cập nhật Page Title
  const titles = {
    dashboard: 'Dashboard',
    rooms: 'Quản Lý Phòng',
    electricity: 'Quản Lý Điện',
    payments: 'Thu Tiền Tháng',

    invoice: 'Tạo Hóa Đơn',
    settings: 'Cài Đặt Hệ Thống'
  };
  document.getElementById('page-title').textContent = titles[tabId] || 'Nhà Trọ Home';

  // Hiển thị Tab Pane tương ứng
  document.querySelectorAll('.tab-pane').forEach(pane => {
    if (pane.id === `tab-${tabId}`) {
      pane.classList.add('active');
    } else {
      pane.classList.remove('active');
    }
  });

  // Load lại dữ liệu đặc thù của từng tab
  if (tabId === 'dashboard') {
    loadDashboardData();
  } else if (tabId === 'rooms') {
    loadRoomsData();
  } else if (tabId === 'electricity') {
    loadRoomsDropdown();
    initElectricityModeTabs();
    if (bulkElecMode === 'bulk') {
      initBulkDropdowns();
    }
    checkAiOcrStatus(false, true);
  } else if (tabId === 'payments') {
    initPaymentsTab();
  } else if (tabId === 'invoice') {
    initInvoiceTab();
  } else if (tabId === 'settings') {
    updateNotifPermissionUI();
    loadDevices();
  }
}

// ==========================================
// EVENT LISTENERS REGISTER
// ==========================================
function registerEventListeners() {
  // --- FORM CẬP NHẬT PHÒNG ---
  const editRoomForm = document.getElementById('edit-room-form');
  editRoomForm.addEventListener('submit', handleRoomUpdateSubmit);

  const btnEditRoomTrigger = document.getElementById('btn-edit-room-trigger');
  const btnCancelEditRoom = document.getElementById('btn-cancel-edit-room');

  btnEditRoomTrigger.addEventListener('click', () => {
    if (currentState.selectedRoomData) {
      const room = currentState.selectedRoomData.room;
      document.getElementById('edit-rent-price').value = room.rent_price;
      document.getElementById('edit-deposit').value = room.deposit;
      document.getElementById('edit-status').value = room.status;
      document.getElementById('edit-member-count').value = room.member_count || 0;
      const billingDaySelect = document.getElementById('edit-billing-day');
      if (billingDaySelect) billingDaySelect.value = room.billing_day || 30;
      editRoomForm.style.display = 'block';
      btnEditRoomTrigger.style.display = 'none';
    }
  });

  btnCancelEditRoom.addEventListener('click', () => {
    editRoomForm.style.display = 'none';
    btnEditRoomTrigger.style.display = 'block';
  });

  // --- FORM THÊM/SỬA NGƯỜI THUÊ ---
  const tenantForm = document.getElementById('tenant-form');
  tenantForm.addEventListener('submit', handleTenantSubmit);

  const btnAddTenantTrigger = document.getElementById('btn-add-tenant-trigger');
  const btnCancelTenant = document.getElementById('btn-cancel-tenant');

  btnAddTenantTrigger.addEventListener('click', () => {
    // Reset form tenant sang trạng thái Thêm Mới
    document.getElementById('tenant-id').value = '';
    document.getElementById('tenant-name').value = '';
    document.getElementById('tenant-phone').value = '';
    document.getElementById('tenant-cccd').value = '';
    document.getElementById('tenant-notes').value = '';

    // Set ngày bắt đầu là hôm nay
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('tenant-start-date').value = today;
    document.getElementById('tenant-end-date').value = '';

    const handoverElecInput = document.getElementById('tenant-handover-elec');
    if (handoverElecInput) handoverElecInput.value = '';

    const memberGroup = document.getElementById('tenant-member-count-group');
    if (memberGroup) {
      memberGroup.style.display = 'block';
      const currentMembers = currentState.selectedRoomData?.room?.member_count;
      document.getElementById('tenant-member-count').value = (currentMembers && currentMembers > 0) ? currentMembers : 1;
    }

    document.getElementById('tenant-form-title').textContent = 'Thêm người thuê mới';
    tenantForm.style.display = 'block';
  });

  btnCancelTenant.addEventListener('click', () => {
    tenantForm.style.display = 'none';
  });

  // --- TAB ĐIỆN NĂNG EVENTS ---
  const elecRoomSelect = document.getElementById('elec-room-select');
  elecRoomSelect.addEventListener('change', () => {
    const roomId = elecRoomSelect.value;
    localStorage.setItem('selectedElecRoomId', roomId);
    if (roomId) {
      loadElectricityReadingForRoom(roomId);
    } else {
      document.getElementById('electric-history-table-body').innerHTML = `
        <tr><td colspan="6" class="text-center text-muted">Vui lòng chọn phòng để xem lịch sử</td></tr>
      `;
      document.getElementById('elec-calc-summary').style.display = 'none';
    }
  });

  // Đổi tháng/năm -> tải lại chỉ số cũ đúng của tháng đó
  ['elec-month', 'elec-year'].forEach(id => {
    document.getElementById(id).addEventListener('change', () => {
      if (elecRoomSelect.value) loadElectricityReadingForRoom(elecRoomSelect.value);
    });
  });

  // Sự kiện nhập số điện cũ/mới tự động tính toán
  const elecOld = document.getElementById('elec-old');
  const elecNew = document.getElementById('elec-new');
  [elecOld, elecNew].forEach(input => {
    input.addEventListener('input', calculateLiveElectricity);
  });

  const electricForm = document.getElementById('electric-form');
  electricForm.addEventListener('submit', handleElectricitySubmit);

  // --- TAB CÀI ĐẶT ---
  const settingsForm = document.getElementById('settings-form');
  settingsForm.addEventListener('submit', handleSettingsSubmit);



  // --- ZONE FILTER TABS ---
  const zoneBtns = document.querySelectorAll('.zone-tab-btn');
  const floorFilterContainer = document.getElementById('floor-filter-container');
  const floorFilter = document.getElementById('floor-filter');

  zoneBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      zoneBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const zone = btn.getAttribute('data-zone');
      if (zone === 'A' || zone === 'B') {
        floorFilterContainer.style.display = 'block';
      } else {
        floorFilterContainer.style.display = 'none';
        floorFilter.value = 'ALL'; // Reset về tất cả tầng khi đổi sang khu khác
      }
      loadRoomsData();
    });
  });

  const statusFilter = document.getElementById('status-filter');
  statusFilter.addEventListener('change', loadRoomsData);
  floorFilter.addEventListener('change', loadRoomsData);

  // --- TAB THU TIỀN EVENTS ---
  document.getElementById('btn-load-payments').addEventListener('click', loadPaymentsData);

  // Tìm kiếm tức thì trong tab Thu tiền
  const paySearchInput = document.getElementById('pay-search-input');
  const paySearchClear = document.getElementById('pay-search-clear');
  if (paySearchInput) {
    paySearchInput.addEventListener('input', () => {
      if (paySearchClear) {
        paySearchClear.style.display = paySearchInput.value.trim() ? 'block' : 'none';
      }
      applyPaymentFilters();
    });
  }
  if (paySearchClear) {
    paySearchClear.addEventListener('click', () => {
      if (paySearchInput) {
        paySearchInput.value = '';
        paySearchClear.style.display = 'none';
        paySearchInput.focus();
      }
      applyPaymentFilters();
    });
  }

  // Filter Khu vực (Tất cả / Khu A / Khu B)
  document.querySelectorAll('.pay-zone-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pay-zone-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyPaymentFilters();
    });
  });

  // Filter buttons Trạng thái (Tất cả / Chưa thu / Đã thu)
  document.querySelectorAll('.pay-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pay-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyPaymentFilters();
    });
  });

  // Filter buttons đợt thu (Tất cả / Đợt 15 / Đợt 30)
  document.querySelectorAll('.pay-billing-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pay-billing-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyPaymentFilters();
    });
  });

  // Nút chuyển đổi chế độ xem Lưới 2 Cột / 3 Cột / 1 Cột
  const btnTogglePayView = document.getElementById('btn-toggle-pay-view');
  if (btnTogglePayView) {
    btnTogglePayView.addEventListener('click', () => {
      let currentMode = localStorage.getItem('pay_grid_mode') || 'cols-2';
      let nextMode = 'cols-2';
      if (currentMode === 'cols-2') nextMode = 'cols-3';
      else if (currentMode === 'cols-3') nextMode = 'cols-1';
      else nextMode = 'cols-2';

      setPaymentGridMode(nextMode);
    });
  }

  // --- MODAL AI OCR CAMERA EVENT LISTENERS ---
  const ocrZoomBtn = document.getElementById('ocr-btn-zoom');
  if (ocrZoomBtn) ocrZoomBtn.addEventListener('click', toggleOcrZoom);

  const ocrSwitchBtn = document.getElementById('ocr-btn-switch-cam');
  if (ocrSwitchBtn) ocrSwitchBtn.addEventListener('click', switchOcrCamera);

  const ocrTorchBtn = document.getElementById('ocr-btn-torch');
  if (ocrTorchBtn) ocrTorchBtn.addEventListener('click', toggleOcrTorch);

  const ocrFileInput = document.getElementById('ocr-file-fallback');
  if (ocrFileInput) ocrFileInput.addEventListener('change', handleOcrFileFallback);

  const ocrCaptureBtn = document.getElementById('ocr-btn-capture');
  if (ocrCaptureBtn) ocrCaptureBtn.addEventListener('click', captureOcrPhoto);

  const ocrRetakeBtn = document.getElementById('ocr-btn-retake');
  if (ocrRetakeBtn) ocrRetakeBtn.addEventListener('click', retakeOcrPhoto);

  const ocrApplyBtn = document.getElementById('ocr-btn-apply-only');
  if (ocrApplyBtn) ocrApplyBtn.addEventListener('click', handleOcrApplyOnly);

  const ocrSaveNextBtn = document.getElementById('ocr-btn-save-and-next');
  if (ocrSaveNextBtn) ocrSaveNextBtn.addEventListener('click', handleOcrSaveAndNext);
}

// ==========================================
// API HELPERS
// ==========================================
async function fetchAPI(endpoint, options = {}) {
  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      headers: {
        'Content-Type': 'application/json',
        ...options.headers
      },
      ...options
    });
    if (res.status === 401) showLogin();

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Lỗi hệ thống (${res.status})`);
    }
    return data;
  } catch (err) {
    showToast(escapeHtml(err.message), 'error');
    throw err;
  }
}

// ==========================================
// TOAST NOTIFICATIONS SYSTEM
// ==========================================
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  let icon = '<i class="bi bi-info-circle"></i>';
  if (type === 'success') icon = '<i class="bi bi-check-circle" style="color:#16a34a"></i>';
  if (type === 'error') icon = '<i class="bi bi-x-circle" style="color:#dc2626"></i>';

  toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
  container.appendChild(toast);

  // Tự hủy sau 3 giây
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3000);
}

// Custom Confirmation Modal sử dụng Promise
function showConfirm(message) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const msgEl = document.getElementById('confirm-modal-message');
    const btnYes = document.getElementById('btn-confirm-yes');
    const btnNo = document.getElementById('btn-confirm-no');

    msgEl.textContent = message;
    modal.classList.add('active');

    const cleanUp = (result) => {
      modal.classList.remove('active');
      // Clone để xóa bỏ event listeners cũ tránh lặp sự kiện
      btnYes.replaceWith(btnYes.cloneNode(true));
      btnNo.replaceWith(btnNo.cloneNode(true));
      resolve(result);
    };

    document.getElementById('btn-confirm-yes').addEventListener('click', () => cleanUp(true));
    document.getElementById('btn-confirm-no').addEventListener('click', () => cleanUp(false));
  });
}

// Định dạng tiền tệ VND
// Dữ liệu người dùng nhập phải qua hàm này trước khi ghép vào innerHTML, tránh bị chèn mã độc
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function formatVND(amount) {
  if (amount === undefined || amount === null) return '0đ';
  return amount.toLocaleString('vi-VN') + 'đ';
}

// ==========================================
// 1. DASHBOARD BINDING
// ==========================================
async function loadDashboardData() {
  try {
    const data = await fetchAPI('/api/dashboard');
    document.getElementById('stat-total-rooms').textContent = data.totalRooms;
    document.getElementById('stat-vacant-rooms').textContent = data.vacantRooms;
    document.getElementById('stat-occupied-rooms').textContent = data.occupiedRooms;
    document.getElementById('stat-maintenance-rooms').textContent = data.maintenanceRooms;

    document.getElementById('stat-total-rent').textContent = formatVND(data.totalRentCost);
    document.getElementById('stat-total-electric').textContent = formatVND(data.totalElectricityCost);

    if (data.electricityMonth) {
      document.getElementById('stat-electric-month-label').textContent = `Dữ liệu tháng ${data.electricityMonth}/${data.electricityYear}`;
    }

    // Hiển thị thống kê thu tiền
    if (data.paymentStats) {
      document.getElementById('stat-collected').textContent = formatVND(data.paymentStats.collected);
      document.getElementById('stat-paid-count').textContent = `${data.paymentStats.paidCount} phòng đã đóng`;
      document.getElementById('stat-pending').textContent = formatVND(data.paymentStats.pending);
      document.getElementById('stat-unpaid-count').textContent = `${data.paymentStats.unpaidCount} phòng chưa đóng`;
    }
  } catch (err) {
    console.error('Không thể load dashboard', err);
  }
}

// ==========================================
// 2. SETTINGS BINDING
// ==========================================
async function loadSettings() {
  try {
    const settings = await fetchAPI('/api/settings');
    if (settings.electricity_price) {
      currentState.electricityPrice = parseFloat(settings.electricity_price);
      const input = document.getElementById('setting-electric-price');
      if (input) input.value = currentState.electricityPrice;
    }
    // Tiền nước/rác/tạm trú
    currentState.waterPrice = parseFloat(settings.water_price) || 20000;
    currentState.trashPrice = parseFloat(settings.trash_price) || 10000;
    currentState.residencePrice = parseFloat(settings.residence_price) || 50000;
    currentState.paymentDueDay = parseInt(settings.payment_due_day) || 5;

    const waterInput = document.getElementById('setting-water-price');
    const trashInput = document.getElementById('setting-trash-price');
    const residenceInput = document.getElementById('setting-residence-price');
    const dueDayInput = document.getElementById('setting-due-day');
    if (waterInput) waterInput.value = currentState.waterPrice;
    if (trashInput) trashInput.value = currentState.trashPrice;
    if (residenceInput) residenceInput.value = currentState.residencePrice;
    if (dueDayInput) dueDayInput.value = currentState.paymentDueDay;

    // Load bank info into settings form
    const bankName = document.getElementById('setting-bank-name');
    const bankAccount = document.getElementById('setting-bank-account');
    const bankOwner = document.getElementById('setting-bank-owner');
    if (bankName && settings.bank_name) bankName.value = settings.bank_name;
    if (bankAccount && settings.bank_account) bankAccount.value = settings.bank_account;
    if (bankOwner && settings.bank_owner) bankOwner.value = settings.bank_owner;

    // Load deposit bank info
    const depBankName = document.getElementById('setting-deposit-bank-name');
    const depBankAccount = document.getElementById('setting-deposit-bank-account');
    const depBankOwner = document.getElementById('setting-deposit-bank-owner');
    const depNote = document.getElementById('setting-deposit-note-default');
    if (depBankName && settings.deposit_bank_name) depBankName.value = settings.deposit_bank_name;
    if (depBankAccount && settings.deposit_bank_account) depBankAccount.value = settings.deposit_bank_account;
    if (depBankOwner && settings.deposit_bank_owner) depBankOwner.value = settings.deposit_bank_owner;
    if (depNote && settings.deposit_default_note) depNote.value = settings.deposit_default_note;

    // Load email receiver info
    const emailReceiver = document.getElementById('setting-email-receiver');
    if (emailReceiver) emailReceiver.value = settings.email_receiver || '';

    // Update cron URL display
    const cronSpan = document.getElementById('cron-webhook-url');
    if (cronSpan) {
      const host = window.location.origin.includes('localhost') ? 'https://quanlynhatro-10ar.onrender.com' : window.location.origin;
      cronSpan.innerText = `${host}/api/cron/daily-report`;
    }

    // Store bank info in state for invoice use
    currentState.bankSettings = settings;
  } catch (err) {
    console.error('Không thể load settings', err);
  }
}


async function handleSettingsSubmit(e) {
  e.preventDefault();
  const price = document.getElementById('setting-electric-price')?.value || '';
  const waterPrice = document.getElementById('setting-water-price')?.value || '';
  const trashPrice = document.getElementById('setting-trash-price')?.value || '';
  const residencePrice = document.getElementById('setting-residence-price')?.value || '';
  const dueDay = document.getElementById('setting-due-day')?.value || '5';
  const bankName = document.getElementById('setting-bank-name')?.value || '';
  const bankAccount = document.getElementById('setting-bank-account')?.value || '';
  const bankOwner = document.getElementById('setting-bank-owner')?.value || '';

  const payload = {
    electricity_price: price,
    water_price: waterPrice,
    trash_price: trashPrice,
    residence_price: residencePrice,
    payment_due_day: dueDay,
    bank_name: bankName,
    bank_account: bankAccount,
    bank_owner: bankOwner,
    deposit_bank_name: document.getElementById('setting-deposit-bank-name')?.value || '',
    deposit_bank_account: document.getElementById('setting-deposit-bank-account')?.value || '',
    deposit_bank_owner: document.getElementById('setting-deposit-bank-owner')?.value || '',
    deposit_default_note: document.getElementById('setting-deposit-note-default')?.value || ''
  };

  const emailReceiverEl = document.getElementById('setting-email-receiver');
  if (emailReceiverEl) {
    const val = emailReceiverEl.value.trim();
    if (val) {
      payload.email_receiver = val;
    }
  }

  const emailSenderEl = document.getElementById('setting-email-sender');
  if (emailSenderEl) {
    payload.email_sender = emailSenderEl.value.trim();
    payload.email_pass = document.getElementById('setting-email-pass')?.value.trim() || '';
    payload.email_enabled = document.getElementById('setting-email-enabled')?.checked ? 'true' : 'false';
  }

  try {
    await fetchAPI('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    currentState.electricityPrice = parseFloat(price) || 0;
    currentState.waterPrice = parseFloat(waterPrice) || 20000;
    currentState.trashPrice = parseFloat(trashPrice) || 10000;
    currentState.residencePrice = parseFloat(residencePrice) || 50000;
    currentState.paymentDueDay = parseInt(dueDay) || 5;
    currentState.bankSettings = {
      ...(currentState.bankSettings || {}),
      ...payload
    };
    showToast('Đã lưu cài đặt thành công', 'success');
    // Cập nhật lại thông báo theo ngày thu mới
    loadNotifications();
  } catch (err) {
    showToast('Lỗi khi lưu cài đặt: ' + escapeHtml(err.message || err), 'error');
    console.error(err);
  }
}


// ==========================================
// 3. QUẢN LÝ PHÒNG (ROOMS TAB)
// ==========================================
async function loadRoomsData() {
  const activeZoneBtn = document.querySelector('.zone-tab-btn.active');
  const zone = activeZoneBtn.getAttribute('data-zone');
  const status = document.getElementById('status-filter').value;
  const floor = document.getElementById('floor-filter').value;

  let url = '/api/rooms';
  const params = [];
  if (zone !== 'ALL') params.push(`zone=${zone}`);
  if (status !== 'ALL') params.push(`status=${status}`);

  if (params.length > 0) {
    url += '?' + params.join('&');
  }

  try {
    let rooms = await fetchAPI(url);

    // Nếu chọn tầng cụ thể, lọc ở client
    if (floor !== 'ALL') {
      if (zone === 'A') {
        rooms = rooms.filter(room => room.room_code.startsWith(`A${floor}`));
      } else if (zone === 'B') {
        rooms = rooms.filter(room => room.room_code.startsWith(`B${floor}`));
      }
    }

    currentState.rooms = rooms;
    renderRoomsGrid(rooms);
  } catch (err) {
    console.error(err);
  }
}

function renderRoomsGrid(rooms) {
  const grid = document.getElementById('rooms-grid');
  grid.innerHTML = '';

  if (rooms.length === 0) {
    grid.innerHTML = '<div class="text-center text-muted" style="grid-column: 1/-1; padding: 40px;">Không tìm thấy phòng nào phù hợp</div>';
    return;
  }

  rooms.forEach(room => {
    const card = document.createElement('div');
    card.className = `room-card status-${room.status}`;

    let statusText = 'Trống';
    if (room.status === 'occupied') statusText = 'Đang thuê';
    if (room.status === 'maintenance') statusText = 'Sửa chữa';

    const priceLabel = room.rent_price > 0 ? formatVND(room.rent_price) : 'Chưa đặt giá';

    card.innerHTML = `
      <div class="room-code">${escapeHtml(room.room_code)}</div>
      <div class="room-status">${statusText}</div>
      <div class="room-price">${priceLabel}</div>
      <div class="room-members">${room.member_count > 0 ? `<i class="bi bi-people"></i> ${room.member_count} người` : 'Trống'}</div>
    `;

    card.addEventListener('click', () => openRoomDetailModal(room.id));
    grid.appendChild(card);
  });
}

// ==========================================
// 4. MODAL CHI TIẾT PHÒNG
// ==========================================
async function openRoomDetailModal(roomId) {
  currentState.selectedRoomId = roomId;

  // Reset form hiển thị
  document.getElementById('edit-room-form').style.display = 'none';
  document.getElementById('btn-edit-room-trigger').style.display = 'block';
  document.getElementById('tenant-form').style.display = 'none';

  await refreshRoomModalData();

  document.getElementById('room-detail-modal').classList.add('active');
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.remove('active');
  // Load lại dữ liệu bên ngoài khi đóng modal để cập nhật trạng thái lưới phòng
  if (currentState.currentTab === 'rooms') {
    loadRoomsData();
  } else if (currentState.currentTab === 'dashboard') {
    loadDashboardData();
  } else if (currentState.currentTab === 'search') {
    triggerGlobalSearch();
  }
}

async function refreshRoomModalData() {
  if (!currentState.selectedRoomId) return;

  try {
    const data = await fetchAPI(`/api/rooms/${currentState.selectedRoomId}`);
    currentState.selectedRoomData = data;

    const room = data.room;

    // Bind thông tin phòng
    document.getElementById('modal-room-title').textContent = `Phòng ${room.room_code}`;
    document.getElementById('modal-room-zone').textContent = `Khu ${room.zone}`;

    const statusBadge = document.getElementById('modal-room-status-badge');
    statusBadge.className = 'badge';
    if (room.status === 'vacant') {
      statusBadge.textContent = 'Trống';
      statusBadge.classList.add('badge-vacant');
    } else if (room.status === 'occupied') {
      statusBadge.textContent = 'Đang thuê';
      statusBadge.classList.add('badge-occupied');
    } else {
      statusBadge.textContent = 'Đang sửa chữa';
      statusBadge.classList.add('badge-maintenance');
    }

    document.getElementById('modal-room-price').textContent = formatVND(room.rent_price);
    document.getElementById('modal-room-deposit').textContent = formatVND(room.deposit);
    document.getElementById('modal-room-members').textContent = `${room.member_count} người`;
    const billingDayEl = document.getElementById('modal-room-billing-day');
    if (billingDayEl) billingDayEl.textContent = `Ngày ${room.billing_day || 30}`;

    // Render danh sách người thuê
    renderTenantsList(data.tenants);

    // Render lịch sử đóng tiền & điện nước
    renderRoomPaymentHistory(data.paymentHistory);

  } catch (err) {
    console.error(err);
  }
}

function renderRoomPaymentHistory(paymentHistory) {
  const container = document.getElementById('modal-payment-history-list');
  container.innerHTML = '';

  if (!paymentHistory || paymentHistory.length === 0) {
    container.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Chưa có lịch sử hóa đơn cho phòng này</td></tr>';
    return;
  }

  paymentHistory.forEach(p => {
    const tr = document.createElement('tr');
    const isPaid = p.is_paid === 1;
    const waterAmt = p.water_amount || 0;
    const trashAmt = p.trash_amount || 0;
    const residenceAmt = p.residence_amount || 0;
    tr.innerHTML = `
      <td><strong>Tháng ${p.month}/${p.year}</strong></td>
      <td>${escapeHtml(p.tenant_name) || '<span class="text-muted">Không rõ</span>'}</td>
      <td>${formatVND(p.rent_amount)}</td>
      <td>${formatVND(p.electricity_amount)}</td>
      <td>${waterAmt > 0 ? formatVND(waterAmt) : '<span class="text-muted">0đ</span>'}</td>
      <td>${trashAmt > 0 ? formatVND(trashAmt) : '<span class="text-muted">0đ</span>'}</td>
      <td>${residenceAmt > 0 ? formatVND(residenceAmt) : '<span class="text-muted">0đ</span>'}</td>
      <td><strong>${formatVND(p.total_amount)}</strong></td>
      <td>
        <span class="pay-status-badge ${isPaid ? 'paid' : 'unpaid'}">
          ${isPaid ? '<i class="bi bi-check-circle" style="color:#16a34a"></i> Đã đóng' : '<i class="bi bi-hourglass-split" style="color:#f59e0b"></i> Chưa đóng'}
        </span>
      </td>
    `;
    container.appendChild(tr);
  });
}

function renderTenantsList(tenants) {
  const container = document.getElementById('modal-tenants-list');
  container.innerHTML = '';

  if (tenants.length === 0) {
    container.innerHTML = '<p class="text-muted text-center" style="padding: 20px;">Không có ai đang thuê phòng này</p>';
    return;
  }

  tenants.forEach((tenant, index) => {
    const card = document.createElement('div');
    card.className = 'tenant-item';

    const startDateStr = tenant.start_date ? formatDate(tenant.start_date) : '--';
    const endDateStr = tenant.end_date ? formatDate(tenant.end_date) : 'Dài hạn';
    const isRepresentative = index === 0;
    const handoverElecStr = (tenant.handover_electricity !== null && tenant.handover_electricity !== undefined && tenant.handover_electricity > 0)
      ? `<span><i class="bi bi-plug"></i> Điện vào phòng: <strong>${tenant.handover_electricity} kWh</strong></span>`
      : '';

    card.innerHTML = `
      <div class="tenant-main-info">
        <h4 class="tenant-name-heading">
          <span class="tenant-name-text"></span>
          ${isRepresentative ? '<span class="badge" style="background:#e0f2fe; color:#0369a1; font-size:11px; margin-left:6px; font-weight:600;"><i class="bi bi-star-fill"></i> Đại diện phòng</span>' : ''}
        </h4>
        <div class="tenant-meta">
          <span><i class="bi bi-telephone"></i> SĐT: <strong class="tenant-phone-label"></strong></span>
          <span><i class="bi bi-person-vcard"></i> CCCD: <strong class="tenant-cccd-label"></strong></span>
          <span><i class="bi bi-calendar-event"></i> HĐ: ${startDateStr} ➔ ${endDateStr}</span>
          ${handoverElecStr}
        </div>
        <div class="tenant-notes-label" style="display: none; margin-top: 5px;"></div>
      </div>
      <div class="tenant-actions">
        <button class="btn btn-sm btn-outline-primary btn-deposit-inv" title="Xuất hóa đơn cọc"><i class="bi bi-receipt"></i> Cọc</button>
        <button class="btn btn-sm btn-outline-secondary btn-edit">Sửa</button>
        <button class="btn btn-sm btn-danger btn-delete">Xóa</button>
      </div>
    `;

    card.querySelector('.tenant-name-text').textContent = tenant.full_name;
    card.querySelector('.tenant-phone-label').textContent = tenant.phone || 'Chưa nhập';
    card.querySelector('.tenant-cccd-label').textContent = tenant.cccd || 'Chưa nhập';

    if (tenant.notes) {
      const notesEl = card.querySelector('.tenant-notes-label');
      notesEl.textContent = ``;
      notesEl.innerHTML = `<i class="bi bi-journal-text"></i> ${escapeHtml(tenant.notes)}`;
      notesEl.style.display = 'block';
    }

    const btnDep = card.querySelector('.btn-deposit-inv');
    if (btnDep) {
      btnDep.addEventListener('click', () => {
        closeModal('room-detail-modal');
        window.openDepositInvoiceForRoom(tenant.room_id, tenant.handover_electricity);
      });
    }

    card.querySelector('.btn-edit').addEventListener('click', () => {
      window.editTenant(tenant);
    });

    card.querySelector('.btn-delete').addEventListener('click', () => {
      window.deleteTenant(tenant.id);
    });

    container.appendChild(card);
  });
}

function formatDate(dateString) {
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return dateString;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

// --- CẬP NHẬT PHÒNG SUBMIT ---
async function handleRoomUpdateSubmit(e) {
  e.preventDefault();
  const price = document.getElementById('edit-rent-price').value;
  const deposit = document.getElementById('edit-deposit').value;
  const status = document.getElementById('edit-status').value;
  const memberCount = document.getElementById('edit-member-count').value;
  const billingDay = parseInt(document.getElementById('edit-billing-day')?.value) || 30;

  try {
    await fetchAPI(`/api/rooms/${currentState.selectedRoomId}`, {
      method: 'PUT',
      body: JSON.stringify({
        rent_price: parseFloat(price),
        deposit: parseFloat(deposit),
        status: status,
        member_count: parseInt(memberCount) || 0,
        billing_day: billingDay
      })
    });

    showToast('Cập nhật thông tin phòng thành công', 'success');
    document.getElementById('edit-room-form').style.display = 'none';
    document.getElementById('btn-edit-room-trigger').style.display = 'block';

    // Refresh dữ liệu
    refreshRoomModalData();
  } catch (err) {
    console.error(err);
  }
}

// --- NGƯỜI THUÊ SUBMIT ---
async function handleTenantSubmit(e) {
  e.preventDefault();

  const tenantId = document.getElementById('tenant-id').value;
  const memberCountInput = document.getElementById('tenant-member-count');
  const memberCount = memberCountInput ? parseInt(memberCountInput.value) : 1;
  const handoverElecInput = document.getElementById('tenant-handover-elec');
  const handoverElec = handoverElecInput && handoverElecInput.value !== '' ? parseFloat(handoverElecInput.value) : 0;

  const body = {
    room_id: currentState.selectedRoomId,
    full_name: document.getElementById('tenant-name').value,
    phone: document.getElementById('tenant-phone').value,
    cccd: document.getElementById('tenant-cccd').value,
    start_date: document.getElementById('tenant-start-date').value,
    end_date: document.getElementById('tenant-end-date').value || null,
    notes: document.getElementById('tenant-notes').value,
    member_count: !isNaN(memberCount) && memberCount > 0 ? memberCount : 1,
    handover_electricity: handoverElec
  };

  try {
    if (tenantId) {
      // Sửa
      await fetchAPI(`/api/tenants/${tenantId}`, {
        method: 'PUT',
        body: JSON.stringify(body)
      });
      showToast('Sửa thông tin người thuê thành công', 'success');
      document.getElementById('tenant-form').style.display = 'none';
      refreshRoomModalData();
    } else {
      // Thêm mới
      await fetchAPI('/api/tenants', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      showToast('Thêm người thuê thành công! Đang mở hóa đơn cọc...', 'success');
      document.getElementById('tenant-form').style.display = 'none';

      // Đóng modal phòng
      closeModal('room-detail-modal');

      // Tự động mở và xem trước Hóa đơn cọc cho phòng này
      const targetRoomId = currentState.selectedRoomId;
      await window.openDepositInvoiceForRoom(targetRoomId, handoverElec);

      // Refresh lại dữ liệu phòng ở nền
      loadRoomsData();
    }
  } catch (err) {
    console.error(err);
  }
}

// Gọi mở form sửa Tenant
window.editTenant = function (tenant) {
  document.getElementById('tenant-id').value = tenant.id;
  document.getElementById('tenant-name').value = tenant.full_name;
  document.getElementById('tenant-phone').value = tenant.phone || '';
  document.getElementById('tenant-cccd').value = tenant.cccd || '';

  // Format dates for input date tag (YYYY-MM-DD)
  if (tenant.start_date) {
    document.getElementById('tenant-start-date').value = tenant.start_date.split('T')[0];
  }
  if (tenant.end_date) {
    document.getElementById('tenant-end-date').value = tenant.end_date.split('T')[0];
  } else {
    document.getElementById('tenant-end-date').value = '';
  }

  const handoverElecInput = document.getElementById('tenant-handover-elec');
  if (handoverElecInput) {
    handoverElecInput.value = (tenant.handover_electricity !== null && tenant.handover_electricity !== undefined) ? tenant.handover_electricity : '';
  }

  document.getElementById('tenant-notes').value = tenant.notes || '';

  // Khi sửa thông tin đại diện, ẩn trường số người để tránh nhầm lẫn (số người chỉnh ở form sửa phòng)
  const memberGroup = document.getElementById('tenant-member-count-group');
  if (memberGroup) memberGroup.style.display = 'none';

  document.getElementById('tenant-form-title').textContent = 'Sửa thông tin người thuê';
  document.getElementById('tenant-form').style.display = 'block';
};

// Gọi xóa Tenant
window.deleteTenant = async function (tenantId) {
  const isConfirmed = await showConfirm('Bạn có chắc chắn muốn xóa người thuê này ra khỏi phòng?');
  if (!isConfirmed) return;

  try {
    await fetchAPI(`/api/tenants/${tenantId}`, { method: 'DELETE' });
    showToast('Đã xóa người thuê thành công', 'success');
    refreshRoomModalData();
  } catch (err) {
    console.error("deleteTenant error:", err);
  }
};

// ==========================================
// 5. QUẢN LÝ ĐIỆN NĂNG (ELECTRICITY)
// ==========================================
function initElectricDateDropdowns() {
  const mSelect = document.getElementById('elec-month');
  const ySelect = document.getElementById('elec-year');

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  // Tạo tháng 1-12
  mSelect.innerHTML = '';
  for (let i = 1; i <= 12; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `Tháng ${i}`;
    if (i === currentMonth) opt.selected = true;
    mSelect.appendChild(opt);
  }

  // Tạo năm từ năm nay lùi lại 2 năm và tiến lên 1 năm
  ySelect.innerHTML = '';
  for (let i = currentYear - 2; i <= currentYear + 1; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `Năm ${i}`;
    if (i === currentYear) opt.selected = true;
    ySelect.appendChild(opt);
  }
}

async function loadRoomsDropdown() {
  try {
    const rooms = await fetchAPI('/api/rooms');
    const select = document.getElementById('elec-room-select');

    // Giữ lại option đầu tiên
    select.innerHTML = '<option value="">-- Chọn phòng --</option>';

    rooms.forEach(room => {
      const opt = document.createElement('option');
      opt.value = room.id;
      opt.textContent = `Phòng ${room.room_code} (Khu ${room.zone})`;
      select.appendChild(opt);
    });
  } catch (err) {
    console.error(err);
  }
}

async function loadElectricityReadingForRoom(roomId) {
  try {
    // 1. Lấy chỉ số cũ của tháng đang chọn
    const month = document.getElementById('elec-month').value;
    const year = document.getElementById('elec-year').value;
    const readingData = await fetchAPI(`/api/electricity/last-reading/${roomId}?year=${year}&month=${month}`);
    // Đã chuyển sang phòng/tháng khác trong lúc chờ -> bỏ kết quả cũ
    if (document.getElementById('elec-room-select').value !== String(roomId)
      || document.getElementById('elec-month').value !== month
      || document.getElementById('elec-year').value !== year) return;
    document.getElementById('elec-old').value = readingData.lastReading;
    document.getElementById('elec-new').value = ''; // Reset chỉ số mới
    document.getElementById('elec-calc-summary').style.display = 'none';

    // 2. Lấy danh sách lịch sử của phòng
    const roomDetails = await fetchAPI(`/api/rooms/${roomId}`);
    renderElectricHistoryTable(roomDetails.electricityHistory);
  } catch (err) {
    console.error(err);
  }
}

function renderElectricHistoryTable(history) {
  const tbody = document.getElementById('electric-history-table-body');
  tbody.innerHTML = '';

  if (history.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Chưa có lịch sử nhập số điện cho phòng này</td></tr>';
    return;
  }

  history.forEach(h => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>Tháng ${h.month}/${h.year}</strong></td>
      <td>${h.old_reading}</td>
      <td>${h.new_reading}</td>
      <td><span class="text-primary">${h.consumption} kWh</span></td>
      <td>${formatVND(h.unit_price)}</td>
      <td><strong>${formatVND(h.total_cost)}</strong></td>
    `;
    tbody.appendChild(tr);
  });
}

function calculateLiveElectricity() {
  const oldVal = parseFloat(document.getElementById('elec-old').value) || 0;
  const newVal = parseFloat(document.getElementById('elec-new').value) || 0;

  if (newVal >= oldVal) {
    const consumption = newVal - oldVal;
    const price = currentState.electricityPrice;
    const total = consumption * price;

    document.getElementById('calc-consumption').textContent = consumption.toFixed(1);
    document.getElementById('calc-unit-price').textContent = price.toLocaleString('vi-VN');
    document.getElementById('calc-total-cost').textContent = formatVND(total);

    document.getElementById('elec-calc-summary').style.display = 'block';
  } else {
    document.getElementById('elec-calc-summary').style.display = 'none';
  }
}

async function handleElectricitySubmit(e) {
  e.preventDefault();

  const body = {
    room_id: document.getElementById('elec-room-select').value,
    year: document.getElementById('elec-year').value,
    month: document.getElementById('elec-month').value,
    old_reading: document.getElementById('elec-old').value,
    new_reading: document.getElementById('elec-new').value
  };

  try {
    const result = await fetchAPI('/api/electricity', {
      method: 'POST',
      body: JSON.stringify(body)
    });

    showToast(`Lưu số điện thành công! Tháng ${body.month}/${body.year} tính hết ${formatVND(result.totalCost)}`, 'success');

    // Load lại lịch sử số điện
    loadElectricityReadingForRoom(body.room_id);
  } catch (err) {
    console.error(err);
  }
}

// ==========================================
// 6. THU TIỀN THÁNG TIẾP THEO (SECTION 7 RENUMBERED)
// ==========================================
// (Search tab removed)

// ==========================================
// 7. THU TIỀN THÁNG (PAYMENTS TAB)
// ==========================================

let paymentsData = []; // Cache dữ liệu để filter local

// Khởi tạo tab thu tiền (dropdowns tháng/năm)
function initPaymentsTab() {
  const mSelect = document.getElementById('pay-month-select');
  const ySelect = document.getElementById('pay-year-select');

  if (mSelect.options.length === 0) {
    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    for (let i = 1; i <= 12; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `Tháng ${i}`;
      if (i === currentMonth) opt.selected = true;
      mSelect.appendChild(opt);
    }

    for (let i = currentYear - 1; i <= currentYear + 1; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `Năm ${i}`;
      if (i === currentYear) opt.selected = true;
      ySelect.appendChild(opt);
    }
  }

  // Tự động load tháng hiện tại khi vào tab lần đầu
  loadPaymentsData();
}

async function loadPaymentsData() {
  const month = document.getElementById('pay-month-select').value;
  const year = document.getElementById('pay-year-select').value;

  // Cập nhật tiêu đề
  document.getElementById('pay-month-display').textContent = `${month}/${year}`;

  try {
    const data = await fetchAPI(`/api/payments?year=${year}&month=${month}`);
    paymentsData = data;
    renderPaymentsTable(data);
    updatePaymentStats(data);

    // Áp dụng bộ lọc hiện tại & layout mode
    applyPaymentFilters();
    const savedGridMode = localStorage.getItem('pay_grid_mode') || 'cols-2';
    setPaymentGridMode(savedGridMode);
  } catch (err) {
    console.error(err);
  }
}

function updatePaymentStats(data) {
  const total = data.length;
  const paid = data.filter(r => r.is_paid === 1).length;
  const unpaid = data.filter(r => r.is_paid !== 1).length;

  const calcTotal = (r) => {
    const rent = r.rent_price || 0;
    const elec = r.electricity_amount || 0;
    const water = r.water_amount || 0;
    const trash = r.trash_amount || 0;
    const residence = r.residence_amount || 0;
    return rent + elec + water + trash + residence;
  };

  const collectedAmt = data
    .filter(r => r.is_paid === 1)
    .reduce((sum, r) => sum + (r.total_amount || calcTotal(r)), 0);

  const pendingAmt = data
    .filter(r => r.is_paid !== 1)
    .reduce((sum, r) => sum + calcTotal(r), 0);

  document.getElementById('pay-stat-total').textContent = `${total} phòng`;
  document.getElementById('pay-stat-paid').textContent = `${paid} phòng`;
  document.getElementById('pay-stat-collected-amount').textContent = formatVND(collectedAmt);
  document.getElementById('pay-stat-unpaid').textContent = `${unpaid} phòng`;
  document.getElementById('pay-stat-pending-amount').textContent = formatVND(pendingAmt);
}

function renderPaymentsTable(data) {
  const cardsBody = document.getElementById('payments-cards-body');
  if (cardsBody) cardsBody.innerHTML = '';

  if (data.length === 0) {
    const emptyMsg = `
      <div class="text-center text-muted" style="padding: 40px; grid-column: 1 / -1;">
        <i class="bi bi-check-circle" style="color:#16a34a"></i> Không có phòng nào đang thuê trong tháng này hoặc chưa có dữ liệu
      </div>
    `;
    if (cardsBody) cardsBody.innerHTML = emptyMsg;
    return;
  }

  const month = parseInt(document.getElementById('pay-month-select').value);
  const year = parseInt(document.getElementById('pay-year-select').value);

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // Tính toán hạn đóng và số ngày còn lại/quá hạn cho mỗi dòng
  const processedData = data.map(row => {
    // Ưu tiên dùng billing_day của phòng (15 hoặc 30), fallback về global setting
    const dueDay = row.billing_day || currentState.paymentDueDay || 30;
    const lastDay = new Date(year, month, 0).getDate();
    const finalDay = Math.min(dueDay, lastDay);
    const dueDate = new Date(year, month - 1, finalDay);
    const diffTime = dueDate - todayStart;
    const daysUntilDue = Math.round(diffTime / (1000 * 60 * 60 * 24));

    return {
      ...row,
      daysUntilDue,
      dueDateStr: `${String(finalDay).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
    };
  });

  // Sắp xếp:
  // 1. Chưa thu lên đầu, đã thu xuống dưới
  // 2. Trong mỗi nhóm: Sắp xếp theo số phòng (room_code)
  processedData.sort((a, b) => {
    const aPaid = a.is_paid === 1;
    const bPaid = b.is_paid === 1;
    if (aPaid !== bPaid) {
      return aPaid ? 1 : -1;
    }
    return a.room_code.localeCompare(b.room_code, undefined, { numeric: true, sensitivity: 'base' });
  });

  processedData.forEach(row => {
    const isPaid = row.is_paid === 1;
    const elecAmt = row.electricity_amount || 0;
    const rentAmt = row.rent_price || 0;
    const waterAmt = row.water_amount || 0;
    const trashAmt = row.trash_amount || 0;
    const residenceAmt = row.residence_amount || 0;
    const serviceAmt = waterAmt + trashAmt + residenceAmt;
    const totalAmt = isPaid
      ? (row.total_amount || (rentAmt + elecAmt + serviceAmt))
      : (rentAmt + elecAmt + serviceAmt);
    const tenantNames = row.tenant_names || 'Chưa có thông tin';
    const tenantPhones = row.tenant_phones || '';
    const memberCount = row.member_count || 0;

    let cardDueTagHtml = '';
    if (!isPaid) {
      if (row.daysUntilDue < 0) {
        cardDueTagHtml = `<span class="pay-card-due-tag overdue"><i class="bi bi-exclamation-triangle"></i> Trễ ${Math.abs(row.daysUntilDue)}N</span>`;
      } else if (row.daysUntilDue === 0) {
        cardDueTagHtml = `<span class="pay-card-due-tag due-today"><i class="bi bi-exclamation-octagon"></i> Hạn hôm nay!</span>`;
      } else if (row.daysUntilDue <= 3) {
        cardDueTagHtml = `<span class="pay-card-due-tag due-soon"><i class="bi bi-alarm"></i> Còn ${row.daysUntilDue}N</span>`;
      } else {
        cardDueTagHtml = `<span class="pay-card-due-tag normal">Hạn ${row.dueDateStr}</span>`;
      }
    } else {
      cardDueTagHtml = `<span class="pay-card-due-tag normal" style="color:#16a34a"><i class="bi bi-check2"></i> Đã xong</span>`;
    }

    if (cardsBody) {
      const card = document.createElement('div');
      card.className = `pay-room-card ${isPaid ? 'card-paid' : 'card-unpaid'}`;
      card.setAttribute('data-room-id', row.room_id);
      card.setAttribute('data-room-code', row.room_code);
      card.setAttribute('data-zone', row.zone);
      card.setAttribute('data-tenant', tenantNames.toLowerCase());
      card.setAttribute('data-phones', tenantPhones);
      card.setAttribute('data-paid', isPaid ? '1' : '0');
      card.setAttribute('data-billing-day', String(row.billing_day || 30));

      card.innerHTML = `
        <div class="pay-card-header">
          <div class="pay-card-code-wrap">
            <span class="pay-card-code">${escapeHtml(row.room_code)}</span>
            <span class="pay-card-zone-tag">Khu ${row.zone}</span>
          </div>
          <span class="pay-card-status-pill ${isPaid ? 'paid' : 'unpaid'}">
            ${isPaid ? '<i class="bi bi-check-circle"></i> Đã thu' : '<i class="bi bi-hourglass-split"></i> Chưa thu'}
          </span>
        </div>

        <div class="pay-card-tenant-row">
          <div class="pay-card-tenant-name" title="${escapeHtml(tenantNames)}">
            <i class="bi bi-person"></i> ${escapeHtml(tenantNames)}
          </div>
          <div class="pay-card-due-row">
            <span class="pay-card-cycle-tag"><i class="bi bi-calendar-check"></i> Đợt ${row.billing_day || 30}</span>
            ${cardDueTagHtml}
          </div>
        </div>

        <div class="pay-card-amount-box">
          <span class="pay-card-total-val">${formatVND(totalAmt)}</span>
          <div class="pay-card-amount-details">
            <span>Điện: ${elecAmt > 0 ? formatVND(elecAmt) : 'Chưa'}</span>
            <span>•</span>
            <span>DV: ${formatVND(serviceAmt)}</span>
          </div>
        </div>

        <div class="pay-card-actions">
          <button class="btn-pay-invoice-1tap" onclick="openInvoiceForRoom(${row.room_id}, ${year}, ${month})" title="Xuất hóa đơn & Thu tiền">
            <i class="bi bi-receipt"></i> <span>Thu tiền</span>
          </button>
          ${isPaid
          ? `<button class="btn btn-sm btn-outline-secondary btn-pay-quick-toggle" onclick="markPayment(${row.room_id}, ${year}, ${month}, false)" title="Hoàn trả"><i class="bi bi-arrow-counterclockwise"></i></button>`
          : `<button class="btn btn-sm btn-success btn-pay-quick-toggle" onclick="markPayment(${row.room_id}, ${year}, ${month}, true)" title="Đã nhận tiền"><i class="bi bi-check-lg"></i></button>`
        }
        </div>
      `;
      cardsBody.appendChild(card);
    }
  });
}

// Chuyển đổi chế độ lưới 2 Cột / 3 Cột / 1 Cột trên Mobile
function setPaymentGridMode(mode) {
  const cardsBody = document.getElementById('payments-cards-body');
  const btnToggle = document.getElementById('btn-toggle-pay-view');
  if (!cardsBody) return;

  cardsBody.classList.remove('cols-1', 'cols-2', 'cols-3');
  cardsBody.classList.add(mode);

  if (btnToggle) {
    const labelSpan = btnToggle.querySelector('.view-mode-label');
    const icon = btnToggle.querySelector('i');
    if (mode === 'cols-3') {
      if (labelSpan) labelSpan.textContent = '3 Cột';
      if (icon) icon.className = 'bi bi-grid-3x3-gap-fill';
    } else if (mode === 'cols-1') {
      if (labelSpan) labelSpan.textContent = '1 Cột';
      if (icon) icon.className = 'bi bi-view-stacked';
    } else {
      if (labelSpan) labelSpan.textContent = '2 Cột';
      if (icon) icon.className = 'bi bi-grid-fill';
    }
  }

  localStorage.setItem('pay_grid_mode', mode);
}

// Bộ lọc tổng hợp Real-time: Search + Zone (Khu) + Status (Trạng thái) + Billing (Đợt thu)
function applyPaymentFilters() {
  const searchInput = document.getElementById('pay-search-input');
  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

  const activeZonePill = document.querySelector('.pay-zone-pill.active');
  const activeZone = activeZonePill ? activeZonePill.getAttribute('data-zone') : 'all';

  const activeStatusBtn = document.querySelector('.pay-filter-btn.active');
  const activeStatus = activeStatusBtn ? activeStatusBtn.getAttribute('data-filter') : 'all';

  const activeBillingPill = document.querySelector('.pay-billing-pill.active');
  const activeBilling = activeBillingPill ? activeBillingPill.getAttribute('data-billing') : 'all';

  let visibleCount = 0;
  let cntAll = 0;
  let cntPaid = 0;
  let cntUnpaid = 0;

  const cards = document.querySelectorAll('#payments-cards-body .pay-room-card[data-room-id]');
  cards.forEach(card => {
    const isPaid = card.getAttribute('data-paid') === '1';
    const zone = card.getAttribute('data-zone');
    const billingDay = card.getAttribute('data-billing-day');
    const roomCode = (card.getAttribute('data-room-code') || '').toLowerCase();
    const tenant = (card.getAttribute('data-tenant') || '').toLowerCase();
    const phones = (card.getAttribute('data-phones') || '').toLowerCase();

    const matchZone = (activeZone === 'all' || zone === activeZone);
    const matchBilling = (activeBilling === 'all' || billingDay === activeBilling);
    const matchSearch = (!query || roomCode.includes(query) || tenant.includes(query) || phones.includes(query));

    if (matchZone && matchBilling && matchSearch) {
      cntAll++;
      if (isPaid) cntPaid++;
      else cntUnpaid++;
    }

    let matchStatus = true;
    if (activeStatus === 'paid') matchStatus = isPaid;
    else if (activeStatus === 'unpaid') matchStatus = !isPaid;

    const isVisible = matchZone && matchBilling && matchSearch && matchStatus;
    card.style.display = isVisible ? '' : 'none';
    if (isVisible) visibleCount++;
  });

  // Cập nhật số đếm trên badge trạng thái
  const elCntAll = document.getElementById('pay-cnt-all');
  const elCntUnpaid = document.getElementById('pay-cnt-unpaid');
  const elCntPaid = document.getElementById('pay-cnt-paid');
  if (elCntAll) elCntAll.textContent = cntAll;
  if (elCntUnpaid) elCntUnpaid.textContent = cntUnpaid;
  if (elCntPaid) elCntPaid.textContent = cntPaid;

  // Hiển thị thông báo khi không tìm thấy kết quả
  const noMatchNotice = document.getElementById('pay-no-match-notice');
  if (noMatchNotice) {
    if (cards.length > 0 && visibleCount === 0) {
      noMatchNotice.style.display = 'block';
    } else {
      noMatchNotice.style.display = 'none';
    }
  }
}

// Fallback compatibility functions
function filterPaymentRows(filter) {
  applyPaymentFilters();
}

function filterPaymentsByBilling(billing) {
  applyPaymentFilters();
}

// Đánh dấu đã thu / hoàn trả
window.markPayment = async function (roomId, year, month, isPaid) {
  if (!isPaid) {
    const isConfirmed = await showConfirm(`Bỏ đánh dấu đã thu tiền phòng này tháng ${month}/${year}?`);
    if (!isConfirmed) return;
  }

  try {
    const result = await fetchAPI('/api/payments/mark', {
      method: 'POST',
      body: JSON.stringify({ room_id: roomId, year, month, is_paid: isPaid })
    });

    showToast(
      isPaid
        ? `<i class="bi bi-check-circle" style="color:#16a34a"></i> Đã thu tiền! Tổng: ${formatVND(result.totalAmount)}`
        : '<i class="bi bi-arrow-counterclockwise"></i> Đã bỏ đánh dấu thu tiền',
      isPaid ? 'success' : 'info'
    );

    // Reload lại bảng và stats
    loadPaymentsData();
  } catch (err) {
    console.error(err);
  }
};

// Format datetime ngắn gọn
function formatDateTime(dtString) {
  if (!dtString) return '';
  const d = new Date(dtString);
  if (isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

// ==========================================
// 8. NHẬP ĐIỆN HÀNG LOẠT (BULK ELECTRICITY)
// ==========================================

let bulkRoomsData = []; // Cache data từ API
let bulkElecMode = 'bulk'; // Mặc định ưu tiên nhập hàng loạt ('bulk' | 'single')
let bulkInited = false;

function initElectricityModeTabs() {
  if (bulkInited) {
    if (bulkElecMode === 'bulk') {
      initBulkDropdowns();
    }
    return;
  }
  bulkInited = true;

  const modeBtns = document.querySelectorAll('.elec-mode-btn');
  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-mode');
      modeBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      document.getElementById('elec-mode-single').style.display = mode === 'single' ? '' : 'none';
      document.getElementById('elec-mode-bulk').style.display = mode === 'bulk' ? '' : 'none';
      bulkElecMode = mode;

      if (mode === 'bulk') {
        initBulkDropdowns();
      }
    });
  });

  // Tự động load dữ liệu nhập hàng loạt khi mở
  if (bulkElecMode === 'bulk') {
    initBulkDropdowns();
  }

  // Bulk load button (nếu có)
  const btnLoadBulk = document.getElementById('btn-load-bulk');
  if (btnLoadBulk) {
    btnLoadBulk.addEventListener('click', loadBulkData);
  }

  // Bulk save buttons
  document.getElementById('btn-bulk-save').addEventListener('click', saveBulkReadings);
  document.getElementById('btn-bulk-save-bottom').addEventListener('click', saveBulkReadings);

  // Filter pills (trạng thái nhập điện)
  document.querySelectorAll('.bulk-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.bulk-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      applyBulkFilter(pill.getAttribute('data-filter'));
    });
  });

  // Filter pills (đợt thu tiền)
  document.querySelectorAll('.bulk-billing-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.bulk-billing-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      applyBulkBillingFilter(pill.getAttribute('data-billing'));
    });
  });

  document.querySelectorAll('.bulk-zone-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.bulk-zone-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      applyBulkZoneFilter(pill.getAttribute('data-zone'));
    });
  });

  // AI OCR status check button
  const aiStatusBadge = document.getElementById('ai-ocr-status-badge');
  if (aiStatusBadge) {
    aiStatusBadge.addEventListener('click', () => checkAiOcrStatus(true));
  }
  checkAiOcrStatus();
}

function initBulkDropdowns() {
  const mSelect = document.getElementById('bulk-month');
  const ySelect = document.getElementById('bulk-year');
  if (mSelect.options.length > 0) {
    loadBulkData();
    return;
  }

  const now = new Date();
  const cm = now.getMonth() + 1;
  const cy = now.getFullYear();

  for (let i = 1; i <= 12; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `Tháng ${i}`;
    if (i === cm) opt.selected = true;
    mSelect.appendChild(opt);
  }
  for (let i = cy - 2; i <= cy + 1; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `Năm ${i}`;
    if (i === cy) opt.selected = true;
    ySelect.appendChild(opt);
  }

  // Tự động tải lại khi đổi tháng/năm
  mSelect.addEventListener('change', () => loadBulkData());
  ySelect.addEventListener('change', () => loadBulkData());

  // Tự động tải ngay lần đầu
  loadBulkData();
}

async function loadBulkData() {
  const month = document.getElementById('bulk-month').value;
  const year = document.getElementById('bulk-year').value;

  const btn = document.getElementById('btn-load-bulk');
  if (btn) {
    btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Đang tải...';
    btn.disabled = true;
  }

  try {
    const data = await fetchAPI(`/api/electricity/bulk-data?year=${year}&month=${month}`);
    // Đã chuyển sang tháng khác trong lúc chờ -> bỏ kết quả cũ
    if (document.getElementById('bulk-month').value !== month || document.getElementById('bulk-year').value !== year) return;
    bulkRoomsData = data;
    renderBulkTable(data, month, year);
    updateBulkSummary();

    document.getElementById('bulk-period-label').textContent = `${month}/${year}`;
    document.getElementById('bulk-summary-bar').style.display = 'grid';
    document.getElementById('bulk-table-container').style.display = 'block';
    document.getElementById('bulk-filter-bar').style.display = 'flex';

    // Reset filter về "Tất cả"
    document.querySelectorAll('.bulk-pill').forEach(p => p.classList.remove('active'));
    document.querySelector('.bulk-pill[data-filter="all"]')?.classList.add('active');
    document.querySelectorAll('.bulk-billing-pill').forEach(p => p.classList.remove('active'));
    document.querySelector('.bulk-billing-pill[data-billing="all"]')?.classList.add('active');
    document.querySelectorAll('.bulk-zone-pill').forEach(p => p.classList.remove('active'));
    document.querySelector('.bulk-zone-pill[data-zone="all"]')?.classList.add('active');

    updateBulkBillingCounts(data);
    updateBulkZoneCounts(data);
  } catch (err) {
    console.error(err);
  } finally {
    if (btn) {
      btn.innerHTML = '<i class="bi bi-clipboard-data"></i> Tải danh sách phòng';
      btn.disabled = false;
    }
  }
}

function renderBulkTable(data, month, year) {
  const tbody = document.getElementById('bulk-elec-tbody');
  tbody.innerHTML = '';

  data.forEach((room, idx) => {
    const hasCurrentData = !!room.current;
    const isVacant = room.status !== 'occupied';
    // Nếu tháng hiện tại đã có dữ liệu → dùng old_reading đã lưu
    // Nếu tháng mới → dùng new_reading của tháng trước làm số cũ (tự động)
    const oldReading = hasCurrentData ? room.current.old_reading : (room.last_reading || 0);
    const savedNewReading = hasCurrentData ? room.current.new_reading : '';
    // Label giải thích nguồn số cũ
    const oldReadingSource = hasCurrentData
      ? `Số cũ đã lưu tháng ${month}/${year}`
      : (room.is_handover ? `Số điện bàn giao lúc nhận phòng (${room.last_reading} kWh)` : (room.last_reading > 0 ? `Lấy từ số mới tháng trước` : 'Chưa có dữ liệu trước'));

    const tr = document.createElement('tr');
    tr.setAttribute('data-room-id', room.id);
    tr.setAttribute('data-room-code', room.room_code);
    tr.setAttribute('data-old-reading', oldReading);
    tr.setAttribute('data-status', room.status);
    tr.setAttribute('data-has-data', hasCurrentData ? '1' : '0');
    tr.setAttribute('data-billing-day', String(room.billing_day || 30));
    tr.setAttribute('data-zone', room.zone || '');

    // Row style
    if (isVacant) tr.className = 'bulk-row-vacant';
    else if (hasCurrentData) tr.className = 'bulk-row-done';
    else tr.className = 'bulk-row-missing';

    const statusBadge = isVacant
      ? `<span class="bulk-status-badge bulk-status-vacant"><i class="bi bi-square"></i> ${room.status === 'maintenance' ? 'Sửa chữa' : 'Trống'}</span>`
      : hasCurrentData
        ? `<span class="bulk-status-badge bulk-status-done"><i class="bi bi-check-circle" style="color:#16a34a"></i> Đã lưu</span>`
        : `<span class="bulk-status-badge bulk-status-missing"><i class="bi bi-exclamation-triangle" style="color:#f59e0b"></i> Chưa nhập</span>`;

    const billingBadge = room.billing_day == 15
      ? `<span class="bulk-badge-billing billing-15"><i class="bi bi-calendar-event"></i> Đợt 15</span>`
      : `<span class="bulk-badge-billing billing-30"><i class="bi bi-calendar-check"></i> Đợt 30</span>`;

    tr.innerHTML = `
      <td class="bulk-td-room">
        <div class="bulk-room-meta">
          <span class="bulk-room-code">${escapeHtml(room.room_code)}</span>
          <span class="bulk-badge-pill">Khu ${room.zone}</span>
          ${billingBadge}
          <span class="bulk-status-mobile-holder">${statusBadge}</span>
        </div>
      </td>
      <td class="bulk-td-old text-center">
        <div class="bulk-input-block">
          <label class="bulk-mobile-label">Số cũ:</label>
          <input
            type="number"
            class="bulk-old-reading"
            data-room-id="${room.id}"
            data-idx="${idx}"
            value="${oldReading}"
            step="1"
            inputmode="numeric"
            pattern="[0-9]*"
            title="${oldReadingSource}"
            ${isVacant ? 'disabled' : ''}
          >
          ${!hasCurrentData && room.is_handover ? `<div class="bulk-hint-old" style="color:var(--primary); font-weight:600;"><i class="bi bi-plug"></i> Bàn giao</div>` : (!hasCurrentData && room.last_reading > 0 ? `<div class="bulk-hint-old">↑ tháng trước</div>` : '')}
        </div>
      </td>
      <td class="bulk-td-new">
        <div class="bulk-input-block">
          <label class="bulk-mobile-label">Số mới *:</label>
          <div class="bulk-input-with-cam">
            <input
              type="number"
              class="bulk-new-reading ${hasCurrentData ? 'input-valid' : ''}"
              data-room-id="${room.id}"
              data-idx="${idx}"
              value="${savedNewReading}"
              step="1"
              inputmode="numeric"
              pattern="[0-9]*"
              placeholder="${isVacant ? 'Trống' : 'Nhập số mới'}"
              ${isVacant ? 'disabled style="opacity:0.4;"' : ''}
            >
            ${!isVacant ? `<button type="button" class="btn-bulk-cam" data-room-id="${room.id}" data-room-code="${escapeHtml(room.room_code)}" title="Chụp ảnh công tơ bằng AI"><i class="bi bi-camera"></i></button>` : ''}
          </div>
        </div>
      </td>
      <td class="bulk-td-kwh text-center" id="bulk-kwh-${room.id}">
        <span class="bulk-mobile-label">Dùng:</span>
        <span class="bulk-val-kwh ${hasCurrentData ? 'text-primary' : ''}">${hasCurrentData ? `${room.current.consumption} kWh` : '--'}</span>
      </td>
      <td class="bulk-td-cost bulk-cost-cell ${hasCurrentData ? '' : 'zero'}" id="bulk-cost-${room.id}">
        <span class="bulk-mobile-label">Tiền:</span>
        <span class="bulk-val-cost">${hasCurrentData ? formatVND(room.current.total_cost) : '--'}</span>
      </td>
      <td class="bulk-td-status desktop-only" id="bulk-status-${room.id}">${statusBadge}</td>
      <td class="bulk-td-action text-center">
        <button
          type="button"
          class="btn btn-sm btn-outline-primary btn-save-room-reading"
          data-room-id="${room.id}"
          title="Lưu chỉ số điện phòng ${room.room_code}"
          ${isVacant ? 'disabled' : ''}
        >
          <i class="bi bi-floppy"></i> <span class="btn-save-text">Lưu</span>
        </button>
      </td>
    `;

    tbody.appendChild(tr);

    // Real-time calculation on input
    const oldInput = tr.querySelector('.bulk-old-reading');
    const newInput = tr.querySelector('.bulk-new-reading');
    const saveBtn = tr.querySelector('.btn-save-room-reading');
    const camBtn = tr.querySelector('.btn-bulk-cam');

    if (!isVacant) {
      if (oldInput) oldInput.addEventListener('input', () => onBulkInputChange(newInput, room.id));
      if (camBtn) {
        camBtn.addEventListener('click', () => {
          const currentOld = parseFloat(oldInput?.value) || oldReading || 0;
          openOcrCameraModal(room.id, room.room_code, currentOld);
        });
      }
      if (newInput) {
        newInput.addEventListener('input', () => onBulkInputChange(newInput, room.id));

        // Tab/Enter key: jump to next input
        newInput.addEventListener('keydown', (e) => {
          if (e.key === 'Tab' || e.key === 'Enter') {
            e.preventDefault();
            const allInputs = Array.from(document.querySelectorAll('.bulk-new-reading:not([disabled])'))
              .filter(inp => inp.offsetParent !== null);
            const currentIdx = allInputs.indexOf(newInput);
            const nextInput = allInputs[currentIdx + 1];
            if (nextInput) {
              nextInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
              nextInput.focus();
              nextInput.select();
            }
          }
        });
      }
      if (saveBtn) {
        saveBtn.addEventListener('click', () => saveSingleRoomReading(room.id, room.room_code));
      }
    }
  });
}

function onBulkInputChange(input, roomId) {
  const tr = input.closest('tr');
  const oldInput = tr.querySelector('.bulk-old-reading');
  const newVal = parseFloat(input.value);
  const oldVal = parseFloat(oldInput?.value) || 0;
  const price = currentState.electricityPrice || 3500;

  const kwhCell = document.getElementById(`bulk-kwh-${roomId}`);
  const costCell = document.getElementById(`bulk-cost-${roomId}`);
  const statusCell = document.getElementById(`bulk-status-${roomId}`);
  const mobileStatusHolder = tr.querySelector('.bulk-status-mobile-holder');

  // Cập nhật thuộc tính để hàm thống kê dùng đúng số cũ mới sửa
  tr.setAttribute('data-old-reading', oldVal);

  const kwhVal = kwhCell?.querySelector('.bulk-val-kwh') || kwhCell;
  const costVal = costCell?.querySelector('.bulk-val-cost') || costCell;

  const setStatus = (html) => {
    if (statusCell) statusCell.innerHTML = html;
    if (mobileStatusHolder) mobileStatusHolder.innerHTML = html;
  };

  if (input.value === '' || isNaN(newVal)) {
    input.className = 'bulk-new-reading';
    if (kwhVal) kwhVal.innerHTML = '--';
    if (costVal) costVal.innerHTML = '--';
    if (costCell) costCell.className = 'bulk-td-cost bulk-cost-cell zero';
    setStatus(`<span class="bulk-status-badge bulk-status-missing"><i class="bi bi-exclamation-triangle" style="color:#f59e0b"></i> Chưa nhập</span>`);
    tr.className = 'bulk-row-missing';
    tr.setAttribute('data-has-data', '0');
  } else if (newVal < oldVal) {
    input.className = 'bulk-new-reading input-error';
    if (kwhVal) kwhVal.innerHTML = `<span style="color:var(--danger);font-size:12px;"><i class="bi bi-x-circle" style="color:#dc2626"></i> Sai</span>`;
    if (costVal) costVal.innerHTML = '--';
    if (costCell) costCell.className = 'bulk-td-cost bulk-cost-cell zero';
    setStatus(`<span class="bulk-status-badge" style="background:var(--danger-bg);color:var(--danger);"><i class="bi bi-x-circle" style="color:#dc2626"></i> Lỗi</span>`);
    tr.className = '';
  } else {
    const consumption = newVal - oldVal;
    const cost = consumption * price;
    input.className = 'bulk-new-reading input-valid';
    if (kwhVal) kwhVal.innerHTML = `<span class="text-primary font-weight-bold">${consumption.toFixed(1)} kWh</span>`;
    if (costVal) costVal.innerHTML = formatVND(cost);
    if (costCell) costCell.className = 'bulk-td-cost bulk-cost-cell';
    setStatus(`<span class="bulk-status-badge bulk-status-done"><i class="bi bi-check-circle" style="color:#16a34a"></i> Đã nhập</span>`);
    tr.className = 'bulk-row-done';
    tr.setAttribute('data-has-data', '1');
  }

  updateBulkSummary();
}

async function saveSingleRoomReading(roomId, roomCode) {
  const month = document.getElementById('bulk-month').value;
  const year = document.getElementById('bulk-year').value;
  const tr = document.querySelector(`#bulk-elec-tbody tr[data-room-id="${roomId}"]`);
  if (!tr) return;

  const oldInput = tr.querySelector('.bulk-old-reading');
  const newInput = tr.querySelector('.bulk-new-reading');
  const saveBtn = tr.querySelector('.btn-save-room-reading');

  const oldReading = parseFloat(oldInput?.value) || 0;
  const newVal = newInput?.value;

  if (newVal === '' || newVal === null || newVal === undefined || isNaN(parseFloat(newVal))) {
    showToast(`Vui lòng nhập chỉ số mới cho phòng ${roomCode}`, 'warning');
    if (newInput) { newInput.focus(); }
    return;
  }

  const newReading = parseFloat(newVal);
  if (newReading < oldReading) {
    showToast(`Phòng ${roomCode}: Chỉ số mới (${newReading}) không được nhỏ hơn chỉ số cũ (${oldReading})`, 'error');
    if (newInput) {
      newInput.classList.add('input-error');
      newInput.focus();
    }
    return;
  }

  const origBtnHtml = saveBtn ? saveBtn.innerHTML : '';
  if (saveBtn) {
    saveBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> <span class="btn-save-text">Đang lưu...</span>';
    saveBtn.disabled = true;
  }

  try {
    const result = await fetchAPI('/api/electricity', {
      method: 'POST',
      body: JSON.stringify({
        room_id: roomId,
        year: parseInt(year),
        month: parseInt(month),
        old_reading: oldReading,
        new_reading: newReading
      })
    });

    showToast(`Đã lưu số điện phòng ${roomCode} (${result.consumption} kWh = ${formatVND(result.totalCost)})`, 'success');

    // Cập nhật trạng thái của thẻ/hàng
    if (newInput) {
      newInput.classList.remove('input-error');
      newInput.classList.add('input-valid');
    }
    tr.className = 'bulk-row-done';
    tr.setAttribute('data-has-data', '1');

    const kwhCell = document.getElementById(`bulk-kwh-${roomId}`);
    if (kwhCell) {
      const valEl = kwhCell.querySelector('.bulk-val-kwh') || kwhCell;
      valEl.innerHTML = `<span class="text-primary font-weight-bold">${result.consumption.toFixed(1)} kWh</span>`;
    }

    const costCell = document.getElementById(`bulk-cost-${roomId}`);
    if (costCell) {
      const valEl = costCell.querySelector('.bulk-val-cost') || costCell;
      valEl.innerHTML = formatVND(result.totalCost);
      costCell.className = 'bulk-td-cost bulk-cost-cell';
    }

    const statusBadgeDone = `<span class="bulk-status-badge bulk-status-done"><i class="bi bi-check-circle" style="color:#16a34a"></i> Đã lưu</span>`;
    const deskStatus = document.getElementById(`bulk-status-${roomId}`);
    if (deskStatus) deskStatus.innerHTML = statusBadgeDone;
    const mobileStatus = tr.querySelector('.bulk-status-mobile-holder');
    if (mobileStatus) mobileStatus.innerHTML = statusBadgeDone;

    if (saveBtn) {
      saveBtn.innerHTML = '<i class="bi bi-check-lg" style="color:#16a34a"></i> <span class="btn-save-text" style="color:#16a34a">Đã lưu</span>';
      saveBtn.classList.remove('btn-outline-primary');
      saveBtn.classList.add('btn-outline-success');

      setTimeout(() => {
        saveBtn.innerHTML = '<i class="bi bi-floppy"></i> <span class="btn-save-text">Lưu</span>';
        saveBtn.classList.remove('btn-outline-success');
        saveBtn.classList.add('btn-outline-primary');
        saveBtn.disabled = false;
      }, 2000);
    }

    updateBulkSummary();
  } catch (err) {
    console.error(err);
    if (saveBtn) {
      saveBtn.innerHTML = origBtnHtml;
      saveBtn.disabled = false;
    }
  }
}

function updateBulkSummary() {
  const rows = document.querySelectorAll('#bulk-elec-tbody tr[data-room-id]');
  let total = 0, done = 0, missing = 0, totalKwh = 0, totalCost = 0;
  const price = currentState.electricityPrice || 3500;

  rows.forEach(tr => {
    const status = tr.getAttribute('data-status');
    if (status !== 'occupied') return;
    total++;

    const input = tr.querySelector('.bulk-new-reading');
    const oldInput = tr.querySelector('.bulk-old-reading');
    const oldReading = parseFloat(oldInput?.value) || 0;
    const newVal = parseFloat(input?.value);

    if (input && !isNaN(newVal) && newVal >= oldReading) {
      done++;
      const kwh = newVal - oldReading;
      totalKwh += kwh;
      totalCost += kwh * price;
    } else {
      missing++;
    }
  });

  document.getElementById('bulk-sum-total').textContent = total;
  document.getElementById('bulk-sum-done').textContent = done;
  document.getElementById('bulk-sum-missing').textContent = missing;
  document.getElementById('bulk-sum-kwh').textContent = `${totalKwh.toFixed(1)} kWh`;
  document.getElementById('bulk-sum-cost').textContent = formatVND(totalCost);
}

function applyBulkFilter(filter) {
  const rows = document.querySelectorAll('#bulk-elec-tbody tr[data-room-id]');
  const activeBillingPill = document.querySelector('.bulk-billing-pill.active');
  const activeBilling = activeBillingPill ? activeBillingPill.getAttribute('data-billing') : 'all';
  const activeZonePill = document.querySelector('.bulk-zone-pill.active');
  const activeZone = activeZonePill ? activeZonePill.getAttribute('data-zone') : 'all';

  rows.forEach(tr => {
    const status = tr.getAttribute('data-status');
    const hasDone = tr.getAttribute('data-has-data') === '1';
    const isOccupied = status === 'occupied';
    const billingDay = tr.getAttribute('data-billing-day');
    const zone = tr.getAttribute('data-zone');

    let showByStatus = true;
    if (filter === 'occupied') showByStatus = isOccupied;
    else if (filter === 'missing') showByStatus = isOccupied && !hasDone;
    else if (filter === 'done') showByStatus = hasDone;

    let showByBilling = true;
    if (activeBilling === '15') showByBilling = billingDay === '15';
    else if (activeBilling === '30') showByBilling = billingDay === '30';

    let showByZone = true;
    if (activeZone !== 'all') showByZone = zone === activeZone;

    tr.style.display = (showByStatus && showByBilling && showByZone) ? '' : 'none';
  });
}

function applyBulkBillingFilter(billing) {
  const rows = document.querySelectorAll('#bulk-elec-tbody tr[data-room-id]');
  const activePill = document.querySelector('.bulk-pill.active');
  const activeFilter = activePill ? activePill.getAttribute('data-filter') : 'all';
  const activeZonePill = document.querySelector('.bulk-zone-pill.active');
  const activeZone = activeZonePill ? activeZonePill.getAttribute('data-zone') : 'all';

  rows.forEach(tr => {
    const status = tr.getAttribute('data-status');
    const hasDone = tr.getAttribute('data-has-data') === '1';
    const isOccupied = status === 'occupied';
    const billingDay = tr.getAttribute('data-billing-day');
    const zone = tr.getAttribute('data-zone');

    let showByStatus = true;
    if (activeFilter === 'occupied') showByStatus = isOccupied;
    else if (activeFilter === 'missing') showByStatus = isOccupied && !hasDone;
    else if (activeFilter === 'done') showByStatus = hasDone;

    let showByBilling = true;
    if (billing === '15') showByBilling = billingDay === '15';
    else if (billing === '30') showByBilling = billingDay === '30';

    let showByZone = true;
    if (activeZone !== 'all') showByZone = zone === activeZone;

    tr.style.display = (showByStatus && showByBilling && showByZone) ? '' : 'none';
  });
}

function applyBulkZoneFilter(zone) {
  const rows = document.querySelectorAll('#bulk-elec-tbody tr[data-room-id]');
  const activePill = document.querySelector('.bulk-pill.active');
  const activeFilter = activePill ? activePill.getAttribute('data-filter') : 'all';
  const activeBillingPill = document.querySelector('.bulk-billing-pill.active');
  const activeBilling = activeBillingPill ? activeBillingPill.getAttribute('data-billing') : 'all';

  rows.forEach(tr => {
    const status = tr.getAttribute('data-status');
    const hasDone = tr.getAttribute('data-has-data') === '1';
    const isOccupied = status === 'occupied';
    const billingDay = tr.getAttribute('data-billing-day');
    const rowZone = tr.getAttribute('data-zone');

    let showByStatus = true;
    if (activeFilter === 'occupied') showByStatus = isOccupied;
    else if (activeFilter === 'missing') showByStatus = isOccupied && !hasDone;
    else if (activeFilter === 'done') showByStatus = hasDone;

    let showByBilling = true;
    if (activeBilling === '15') showByBilling = billingDay === '15';
    else if (activeBilling === '30') showByBilling = billingDay === '30';

    let showByZone = true;
    if (zone !== 'all') showByZone = rowZone === zone;

    tr.style.display = (showByStatus && showByBilling && showByZone) ? '' : 'none';
  });
}

function updateBulkBillingCounts(data) {
  let countAll = 0, count15 = 0, count30 = 0;
  data.forEach(room => {
    if (room.status === 'occupied') {
      countAll++;
      if (room.billing_day == 15) count15++;
      else count30++;
    }
  });

  const elAll = document.getElementById('bulk-count-billing-all');
  const el15 = document.getElementById('bulk-count-billing-15');
  const el30 = document.getElementById('bulk-count-billing-30');
  if (elAll) elAll.textContent = countAll > 0 ? `(${countAll})` : '';
  if (el15) el15.textContent = count15 > 0 ? `(${count15})` : '';
  if (el30) el30.textContent = count30 > 0 ? `(${count30})` : '';
}

function updateBulkZoneCounts(data) {
  let countAll = 0, countA = 0, countB = 0;
  data.forEach(room => {
    if (room.status === 'occupied') {
      countAll++;
      if (room.zone === 'A') countA++;
      else if (room.zone === 'B') countB++;
    }
  });

  const elAll = document.getElementById('bulk-count-zone-all');
  const elA = document.getElementById('bulk-count-zone-a');
  const elB = document.getElementById('bulk-count-zone-b');
  if (elAll) elAll.textContent = countAll > 0 ? `(${countAll})` : '';
  if (elA) elA.textContent = countA > 0 ? `(${countA})` : '';
  if (elB) elB.textContent = countB > 0 ? `(${countB})` : '';
}

async function saveBulkReadings() {
  const month = document.getElementById('bulk-month').value;
  const year = document.getElementById('bulk-year').value;

  const inputs = document.querySelectorAll('.bulk-new-reading:not([disabled])');
  const readings = [];
  let errorCount = 0;

  inputs.forEach(input => {
    const roomId = input.getAttribute('data-room-id');
    const tr = input.closest('tr');
    const oldInput = tr.querySelector('.bulk-old-reading');
    const oldReading = parseFloat(oldInput?.value) || 0;
    const newVal = input.value;

    if (newVal === '' || newVal === null) return; // Skip empty
    if (parseFloat(newVal) < oldReading) { errorCount++; return; }

    readings.push({
      room_id: roomId,
      old_reading: oldReading,
      new_reading: parseFloat(newVal)
    });
  });

  if (readings.length === 0) {
    showToast('Chưa có số điện nào được nhập', 'error');
    return;
  }

  if (errorCount > 0) {
    const ok = await showConfirm(`Có ${errorCount} phòng bị lỗi (số mới < số cũ) sẽ bị bỏ qua. Bạn vẫn muốn lưu ${readings.length} phòng còn lại?`);
    if (!ok) return;
  }

  const btn = document.getElementById('btn-bulk-save');
  const btnBottom = document.getElementById('btn-bulk-save-bottom');
  btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Đang lưu...';
  btn.disabled = true;
  btnBottom.disabled = true;

  try {
    const result = await fetchAPI('/api/electricity/bulk', {
      method: 'POST',
      body: JSON.stringify({ year, month, readings })
    });

    showToast(`<i class="bi bi-check-circle" style="color:#16a34a"></i> ${result.message}`, 'success');
    // Reload lại bảng để cập nhật trạng thái
    await loadBulkData();
  } catch (err) {
    console.error(err);
  } finally {
    btn.innerHTML = '<i class="bi bi-save"></i> Lưu tất cả';
    btn.disabled = false;
    btnBottom.disabled = false;
  }
}

// ==========================================
// 9. TẠO HÓA ĐƠN (INVOICE TAB)
// ==========================================

let invoiceTabInited = false;
let invInitRunning = null;

// switchTab và openInvoiceForRoom cùng gọi hàm này -> dùng chung một lần khởi tạo, tránh hai lần tải đè nhau
function initInvoiceTab() {
  if (!invInitRunning) {
    invInitRunning = setupInvoiceTab().finally(() => { invInitRunning = null; });
  }
  return invInitRunning;
}

async function setupInvoiceTab() {
  // Init date dropdowns once
  if (!invoiceTabInited) {
    const mSelect = document.getElementById('inv-month');
    const ySelect = document.getElementById('inv-year');
    const now = new Date();
    const cm = now.getMonth() + 1;
    const cy = now.getFullYear();

    for (let i = 1; i <= 12; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `Tháng ${i}`;
      if (i === cm) opt.selected = true;
      mSelect.appendChild(opt);
    }
    for (let i = cy - 2; i <= cy + 1; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `Năm ${i}`;
      if (i === cy) opt.selected = true;
      ySelect.appendChild(opt);
    }

    // Register preview button
    const btnPreview = document.getElementById('btn-preview-invoice');
    if (btnPreview) btnPreview.addEventListener('click', generateInvoicePreview);

    // Invoice type toggle
    const invTypeSelect = document.getElementById('inv-type-select');
    if (invTypeSelect) invTypeSelect.addEventListener('change', toggleInvoiceType);

    // Print button
    const btnPrint = document.getElementById('btn-print-invoice');
    if (btnPrint) btnPrint.addEventListener('click', () => window.print());

    // Copy text button
    const btnShareInv = document.getElementById('btn-share-invoice');
    if (btnShareInv) btnShareInv.addEventListener('click', copyInvoiceText);

    // Download image button
    const btnDownloadImg = document.getElementById('btn-download-invoice-img');
    if (btnDownloadImg) btnDownloadImg.addEventListener('click', downloadInvoiceAsImage);

    mSelect.addEventListener('change', () => {
      autoFillInvoiceDates(true);  // force cập nhật ngày khi đổi tháng
      // Reset chỉ số điện để tải lại cho tháng mới
      const oldInput = document.getElementById('inv-elec-old');
      const newInput = document.getElementById('inv-elec-new');
      const handoverInput = document.getElementById('inv-elec-handover');
      if (oldInput) oldInput.value = '';
      if (newInput) newInput.value = '';
      if (handoverInput) handoverInput.value = '';
      fetchInvoiceElectricityDefault();
    });
    ySelect.addEventListener('change', () => {
      autoFillInvoiceDates(true);  // force cập nhật ngày khi đổi năm
      // Reset chỉ số điện để tải lại cho năm mới
      const oldInput = document.getElementById('inv-elec-old');
      const newInput = document.getElementById('inv-elec-new');
      const handoverInput = document.getElementById('inv-elec-handover');
      if (oldInput) oldInput.value = '';
      if (newInput) newInput.value = '';
      if (handoverInput) handoverInput.value = '';
      fetchInvoiceElectricityDefault();
    });

    const depHandoverEl = document.getElementById('inv-deposit-handover-elec');
    if (depHandoverEl) {
      depHandoverEl.addEventListener('change', async () => {
        const roomId = document.getElementById('inv-room-select')?.value;
        const val = depHandoverEl.value;
        if (roomId && val !== '' && !isNaN(parseFloat(val))) {
          try {
            await fetchAPI(`/api/rooms/${roomId}/handover-electricity`, {
              method: 'PUT',
              body: JSON.stringify({ handover_electricity: parseFloat(val) })
            });
          } catch (err) {
            console.error('Lỗi khi lưu số điện bàn giao:', err);
          }
        }
      });
    }

    invoiceTabInited = true;
  }

  // Load rooms dropdown
  await loadInvoiceRoomsDropdown();

  // Đăng ký sự kiện khi đổi phòng để tải số điện mặc định & tự động điền ngày
  const roomSelect = document.getElementById('inv-room-select');
  if (roomSelect) {
    const onRoomSelectChange = () => {
      autoFillInvoiceDates(true);
      fetchInvoiceElectricityDefault();
    };
    roomSelect.onchange = onRoomSelectChange;
  }

  // Tự điền ngày và số điện mặc định lần đầu
  autoFillInvoiceDates(false);
  fetchInvoiceElectricityDefault(false);
}

// Tự động điền ngày theo kỳ thu tiền phòng (Đợt 15 hoặc Đợt 30)
function autoFillInvoiceDates(forceUpdate = false) {
  const m = parseInt(document.getElementById('inv-month')?.value);
  const y = parseInt(document.getElementById('inv-year')?.value);
  if (!m || !y) return;

  const roomSelect = document.getElementById('inv-room-select');
  const selectedOpt = roomSelect?.selectedOptions?.[0];
  const billingDay = selectedOpt?.getAttribute('data-billing-day')
    ? parseInt(selectedOpt.getAttribute('data-billing-day'))
    : 30;

  let firstDay, lastDay;
  if (billingDay === 15) {
    // Đợt 15: Từ ngày 16 tháng trước đến 15 tháng này
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    firstDay = `${prevY}-${String(prevM).padStart(2, '0')}-16`;
    lastDay = `${y}-${String(m).padStart(2, '0')}-15`;
  } else {
    // Đợt 30 / cuối tháng: Từ ngày 01 đến ngày cuối tháng
    firstDay = `${y}-${String(m).padStart(2, '0')}-01`;
    const lastDayDate = new Date(y, m, 0);
    lastDay = `${y}-${String(m).padStart(2, '0')}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
  }

  const rentFrom = document.getElementById('inv-rent-from');
  const rentTo = document.getElementById('inv-rent-to');

  if (rentFrom && rentTo) {
    if (forceUpdate || !rentFrom.value) rentFrom.value = firstDay;
    if (forceUpdate || !rentTo.value) rentTo.value = lastDay;
  }
}

// Lần tải số điện gần nhất: "Xem trước" phải chờ nó xong, kết quả của lần tải cũ hơn bị bỏ qua
let invElecLoad = Promise.resolve();
let invElecSeq = 0;

// detectType: tự chọn hóa đơn cọc / tiền trọ theo ngày khách vào (chỉ khi đổi phòng/tháng)
function fetchInvoiceElectricityDefault(detectType = true) {
  invElecLoad = loadInvoiceElectricityDefault(++invElecSeq, detectType);
  return invElecLoad;
}

async function loadInvoiceElectricityDefault(seq, detectType) {
  const roomId = document.getElementById('inv-room-select').value;
  const month = document.getElementById('inv-month').value;
  const year = document.getElementById('inv-year').value;

  const oldInput = document.getElementById('inv-elec-old');
  const newInput = document.getElementById('inv-elec-new');
  const depHandoverInput = document.getElementById('inv-deposit-handover-elec');

  if (!oldInput || !newInput) return;

  // Xóa ngay số của phòng/tháng trước để không bị dính sang phòng đang chọn
  oldInput.value = '';
  newInput.value = '';
  if (depHandoverInput) depHandoverInput.value = '';

  // Reset override fields khi đổi phòng/tháng
  const overrideFields = document.getElementById('inv-override-fields');
  if (overrideFields) overrideFields.style.display = 'none';
  ['inv-override-rent','inv-override-water','inv-override-trash','inv-override-residence'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.value = ''; el.disabled = true; }
  });

  if (!roomId || !month || !year) return;

  try {
    const data = await fetchAPI(`/api/invoice?room_id=${roomId}&year=${year}&month=${month}`);
    if (seq !== invElecSeq) return; // người dùng đã chọn phòng/tháng khác

    if (depHandoverInput) depHandoverInput.value = data.handoverElectricity || 0;

    // Tự động nhận diện nếu khách mới vào ở trong 15 ngày đầu -> Chọn Hóa đơn tiền cọc
    const typeSelect = document.getElementById('inv-type-select');
    if (detectType && typeSelect) {
      if (data.isWithin15Days || typeSelect.value === 'deposit') {
        typeSelect.value = data.isWithin15Days ? 'deposit' : 'rent';
        toggleInvoiceType();
      }
    }

    // Tiền cọc: lấy theo phòng vừa chọn; giữ nguyên số đang nhập nếu vẫn là phòng cũ
    const depAmtInput = document.getElementById('inv-deposit-amount');
    if (depAmtInput && (detectType || depAmtInput.value === '')) depAmtInput.value = data.room.deposit || 0;

    // Chỉ số cũ: server đã chọn đúng (số đã lưu của tháng này > số bàn giao kỳ đầu > số mới gần nhất trước đó)
    const oldVal = data.prevElecReading || 0;
    oldInput.value = oldVal;

    // Chỉ số mới: Lấy từ electricity.new_reading (nếu tháng này đã nhập điện), nếu chưa nhập thì bằng chỉ số cũ
    let newVal = oldVal;
    if (data.electricity && data.electricity.new_reading !== null && data.electricity.new_reading !== undefined) {
      newVal = data.electricity.new_reading;
    }
    newInput.value = newVal;
  } catch (err) {
    console.error('Lỗi khi tải số điện mặc định:', err);
  }
}

async function loadInvoiceRoomsDropdown() {
  try {
    const rooms = await fetchAPI('/api/rooms');
    const select = document.getElementById('inv-room-select');
    const currentVal = select.value;
    select.innerHTML = '<option value="">-- Chọn phòng --</option>';
    rooms.forEach(room => {
      const opt = document.createElement('option');
      opt.value = room.id;
      opt.textContent = `Phòng ${room.room_code} (Khu ${room.zone})`;
      opt.setAttribute('data-billing-day', room.billing_day || 30);
      select.appendChild(opt);
    });
    if (currentVal) select.value = currentVal;
  } catch (err) {
    console.error(err);
  }
}

// Helper: format ngày dạng dd/mm/yyyy từ input date (yyyy-mm-dd)
function formatInvoiceDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

async function generateInvoicePreview() {
  if (!document.getElementById('inv-room-select').value) {
    showToast('Vui lòng chọn phòng trước', 'error');
    return;
  }

  const btn = document.getElementById('btn-preview-invoice');
  btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Đang tải...';
  btn.disabled = true;

  try {
    // Chờ số điện của phòng/tháng đang chọn tải xong rồi mới đọc form
    await invElecLoad;
    const roomId = document.getElementById('inv-room-select').value;
    const invType = document.getElementById('inv-type-select')?.value || 'rent';

    if (invType === 'deposit') {
      const depositInput = parseFloat(document.getElementById('inv-deposit-amount')?.value);
      const depositNote = document.getElementById('inv-deposit-note')?.value?.trim() || '';
      const handoverInput = parseFloat(document.getElementById('inv-deposit-handover-elec')?.value);

      // Xem trước chỉ đọc dữ liệu. Số bàn giao được lưu khi người dùng sửa ô nhập (sự kiện change).
      const data = await fetchAPI(`/api/invoice?room_id=${roomId}&year=${new Date().getFullYear()}&month=${new Date().getMonth() + 1}`);
      const depositAmount = depositInput || data.room.deposit || 0;
      const handoverElec = isNaN(handoverInput) ? (data.handoverElectricity || 0) : handoverInput;

      const titleEl = document.querySelector('.inv-title-box h1');
      if (titleEl) titleEl.textContent = 'HÓA ĐƠN TIỀN CỌC';

      renderDepositInvoice(data.room, data.tenants, data.settings, depositAmount, depositNote, handoverElec);

      document.getElementById('invoice-empty-state').style.display = 'none';
      document.getElementById('invoice-preview-container').style.display = 'block';
      document.getElementById('invoice-preview-container').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const month = document.getElementById('inv-month').value;
    const year = document.getElementById('inv-year').value;
    const note = document.getElementById('inv-note').value.trim();
    const residenceOption = 'auto';

    const rentFrom = document.getElementById('inv-rent-from')?.value || '';
    const rentTo = document.getElementById('inv-rent-to')?.value || '';

    const elecOldInput = document.getElementById('inv-elec-old');
    const elecNewInput = document.getElementById('inv-elec-new');
    const elecOld = elecOldInput && elecOldInput.value !== '' ? parseFloat(elecOldInput.value) : null;
    const elecNew = elecNewInput && elecNewInput.value !== '' ? parseFloat(elecNewInput.value) : null;

    const overrideRentInput = document.getElementById('inv-override-rent');
    const overrideWaterInput = document.getElementById('inv-override-water');
    const overrideTrashInput = document.getElementById('inv-override-trash');
    const overrideResidenceInput = document.getElementById('inv-override-residence');
    const overrideRent = overrideRentInput && overrideRentInput.value !== '' && !overrideRentInput.disabled ? parseFloat(overrideRentInput.value) : null;
    const overrideWater = overrideWaterInput && overrideWaterInput.value !== '' && !overrideWaterInput.disabled ? parseFloat(overrideWaterInput.value) : null;
    const overrideTrash = overrideTrashInput && overrideTrashInput.value !== '' && !overrideTrashInput.disabled ? parseFloat(overrideTrashInput.value) : null;
    const overrideResidence = overrideResidenceInput && overrideResidenceInput.value !== '' && !overrideResidenceInput.disabled ? parseFloat(overrideResidenceInput.value) : null;

    const titleEl = document.querySelector('.inv-title-box h1');
    if (titleEl) titleEl.textContent = 'HÓA ĐƠN TIỀN TRỌ';

    const data = await fetchAPI(`/api/invoice?room_id=${roomId}&year=${year}&month=${month}&include_residence=${residenceOption}`);
    renderInvoiceDocument(data, note, { rentFrom, rentTo, elecOld, elecNew, overrideRent, overrideWater, overrideTrash, overrideResidence });

    const s = data.summary;
    const overrideFields = document.getElementById('inv-override-fields');
    if (overrideFields) {
      overrideFields.style.display = '';
      const fields = [
        { el: overrideRentInput, val: overrideRent !== null ? overrideRent : s.rentAmount },
        { el: overrideWaterInput, val: overrideWater !== null ? overrideWater : s.waterAmount },
        { el: overrideTrashInput, val: overrideTrash !== null ? overrideTrash : s.trashAmount },
        { el: overrideResidenceInput, val: overrideResidence !== null ? overrideResidence : s.residenceAmount },
      ];
      fields.forEach(({ el, val }) => {
        if (el) { el.value = val || 0; el.disabled = false; }
      });
    }

    const btnTogglePaid = document.getElementById('btn-invoice-toggle-paid');
    if (btnTogglePaid) btnTogglePaid.style.display = '';

    document.getElementById('invoice-empty-state').style.display = 'none';
    document.getElementById('invoice-preview-container').style.display = 'block';
    document.getElementById('invoice-preview-container').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    console.error(err);
  } finally {
    btn.innerHTML = '<i class="bi bi-eye"></i> Xem trước hóa đơn';
    btn.disabled = false;
  }
}

function renderInvoiceDocument(data, note, options = {}) {
  const { room, tenants, electricity, payment, settings, summary } = data;
  const { rentFrom, rentTo, elecOld, elecNew, overrideRent, overrideWater, overrideTrash, overrideResidence } = options;

  // Period label
  document.getElementById('inv-period-label').textContent = `Tháng ${summary.month}/${summary.year}`;

  // Hiển thị kỳ thu tiền phòng dưới tiêu đề hóa đơn (nếu có)
  const rentPeriodDisplay = document.getElementById('inv-rent-period-display');
  if (rentFrom || rentTo) {
    const fromStr = rentFrom ? formatInvoiceDate(rentFrom) : '...';
    const toStr = rentTo ? formatInvoiceDate(rentTo) : '...';
    rentPeriodDisplay.innerHTML = `<i class="bi bi-calendar-event"></i> Kỳ thu: ${fromStr} – ${toStr}`;
    rentPeriodDisplay.style.display = 'block';
  } else {
    rentPeriodDisplay.style.display = 'none';
  }

  // Room info
  document.getElementById('inv-room-code').textContent = `Phòng ${room.room_code}`;
  document.getElementById('inv-room-zone').textContent = `Khu ${room.zone}`;
  const statusMap = { vacant: 'Trống', occupied: 'Đang thuê', maintenance: 'Sửa chữa' };
  const statusColorMap = { vacant: '#16a34a', occupied: '#f97316', maintenance: '#dc2626' };
  const statusEl = document.getElementById('inv-room-status');
  statusEl.innerHTML = `<i class="bi bi-circle-fill" style="color:${statusColorMap[room.status] || '#6b7280'}"></i> ${statusMap[room.status] || room.status}`;

  // Tenants
  const tenantsList = document.getElementById('inv-tenants-list');
  tenantsList.innerHTML = '';
  if (tenants.length === 0) {
    tenantsList.innerHTML = '<span style="color:var(--neutral-gray);font-size:13px">Chưa có người thuê</span>';
  } else {
    tenants.forEach(t => {
      const div = document.createElement('div');
      div.className = 'inv-tenant-row';
      div.innerHTML = `
        <span class="inv-tenant-name">${escapeHtml(t.full_name)}</span>
        ${t.phone ? `<span class="inv-tenant-phone"><i class="bi bi-telephone"></i> ${escapeHtml(t.phone)}</span>` : ''}
      `;
      tenantsList.appendChild(div);
    });
  }

  // Charges table
  const tbody = document.getElementById('inv-charges-tbody');
  tbody.innerHTML = '';

  // Row: Tiền thuê phòng (chỉ hiện khi có phát sinh)
  const actualRent = overrideRent !== null && overrideRent !== undefined ? overrideRent : summary.rentAmount;
  if (actualRent > 0) {
    // Tạo label kỳ thu: ưu tiên ngày người dùng nhập, fallback về Tháng mm/yyyy
    const rentPeriodLabel = (rentFrom || rentTo)
      ? `${rentFrom ? formatInvoiceDate(rentFrom) : '...'} – ${rentTo ? formatInvoiceDate(rentTo) : '...'}`
      : `Tháng ${summary.month}/${summary.year}`;
    tbody.innerHTML += `
      <tr>
        <td><i class="bi bi-house"></i> Tiền thuê phòng</td>
        <td><small>${rentPeriodLabel}</small></td>
        <td class="text-right">${formatVND(actualRent)}</td>
      </tr>
    `;
  }

  // Xử lý tính toán tiền điện dựa trên các trị số nhập vào (hoặc mặc định từ DB)
  let calculatedElecAmount = 0;
  let hasElecInfo = false;
  let oldReading = 0;
  let newReading = 0;
  let elecUnitPrice = parseFloat(settings['electricity_price']) || 3500;

  if (electricity) {
    oldReading = electricity.old_reading;
    newReading = electricity.new_reading;
    elecUnitPrice = electricity.unit_price || elecUnitPrice;
    hasElecInfo = true;
  } else if (summary.currentElecIndex !== null && summary.currentElecIndex !== undefined) {
    oldReading = summary.currentElecIndex;
    newReading = summary.currentElecIndex;
    hasElecInfo = true;
  }

  // Ghi đè nếu có số chỉnh sửa trực tiếp từ form
  if (elecOld !== null) {
    oldReading = elecOld;
    hasElecInfo = true;
  }
  if (elecNew !== null) {
    newReading = elecNew;
    hasElecInfo = true;
  }

  const consumption = Math.round(Math.max(0, newReading - oldReading) * 100) / 100;
  calculatedElecAmount = consumption * elecUnitPrice;

  // Row: Tiền điện
  if (hasElecInfo) {
    tbody.innerHTML += `
      <tr>
        <td><i class="bi bi-lightning"></i> Tiền điện</td>
        <td>
          ${oldReading} → ${newReading} kWh
          <small>${consumption} kWh × ${formatVND(elecUnitPrice)}/kWh</small>
        </td>
        <td class="text-right">${formatVND(calculatedElecAmount)}</td>
      </tr>
    `;
  } else {
    tbody.innerHTML += `
      <tr>
        <td><i class="bi bi-lightning"></i> Tiền điện</td>
        <td><small style="color:var(--warning)"><i class="bi bi-exclamation-triangle" style="color:#f59e0b"></i> Chưa nhập chỉ số điện tháng này</small></td>
        <td class="text-right">--</td>
      </tr>
    `;
  }

  // Tính toán override values
  const actualWater = overrideWater !== null && overrideWater !== undefined ? overrideWater : summary.waterAmount;
  const actualTrash = overrideTrash !== null && overrideTrash !== undefined ? overrideTrash : summary.trashAmount;
  const actualResidence = overrideResidence !== null && overrideResidence !== undefined ? overrideResidence : summary.residenceAmount;

  // Hóa đơn tiền trọ: Tổng cộng KHÔNG bao gồm tiền đặt cọc
  const grandTotal = actualRent + calculatedElecAmount + actualWater + actualTrash + actualResidence;

  // Row: Tiền nước (chỉ hiện khi có phát sinh)
  if (actualWater > 0) {
    tbody.innerHTML += `
      <tr>
        <td><i class="bi bi-droplet"></i> Tiền nước</td>
        <td><small>${summary.memberCount || 0} người × ${formatVND(summary.waterPrice || 20000)}/người/tháng</small></td>
        <td class="text-right">${formatVND(actualWater)}</td>
      </tr>
    `;
  }

  // Row: Tiền rác (chỉ hiện khi có phát sinh)
  if (actualTrash > 0) {
    tbody.innerHTML += `
      <tr>
        <td><i class="bi bi-trash"></i> Tiền dịch vụ</td>
        <td><small>${summary.memberCount || 0} người × ${formatVND(summary.trashPrice || 10000)}/người/tháng</small></td>
        <td class="text-right">${formatVND(actualTrash)}</td>
      </tr>
    `;
  }

  // Row: Phí tạm trú (chỉ hiện khi có phát sinh)
  if (actualResidence > 0) {
    tbody.innerHTML += `
      <tr>
        <td><i class="bi bi-person-badge"></i> Phí tạm trú tạm vắng</td>
        <td><small>${summary.memberCount || 0} người × ${formatVND(summary.residencePrice || 50000)} (tháng đầu tiên)</small></td>
        <td class="text-right">${formatVND(actualResidence)}</td>
      </tr>
    `;
  }

  // Reset và hiển thị Grand total
  const tfoot = document.querySelector('.inv-charges-table tfoot');
  tfoot.innerHTML = `
    <tr class="inv-total-row">
      <td colspan="2"><strong><i class="bi bi-cash-stack"></i> TỔNG CỘNG</strong></td>
      <td class="text-right"><strong id="inv-grand-total">${formatVND(grandTotal)}</strong></td>
    </tr>
  `;

  // Nếu phòng có tiền cọc, hiển thị thông tin cọc đang giữ dưới dòng Tổng cộng (chỉ để khách biết đang cọc bao nhiêu, không tính vào hóa đơn)
  if (room && room.deposit > 0) {
    tfoot.innerHTML += `
      <tr class="inv-deposit-ref-row" style="font-size: 13px; color: var(--neutral-gray); border-top: 1px dashed var(--border-color);">
        <td colspan="2"><i class="bi bi-handshake"></i> Tiền cọc đang giữ:</td>
        <td class="text-right"><strong>${formatVND(room.deposit)}</strong></td>
      </tr>
    `;
  }

  // Payment status (Hidden as requested)
  const statusBox = document.getElementById('inv-payment-status-box');
  if (statusBox) {
    statusBox.style.display = 'none';
  }

  // Bank info
  renderInvoiceBankBox(
    { name: settings.bank_name, account: settings.bank_account, owner: settings.bank_owner },
    // Đã thu tiền thì không hiện QR nữa để khách khỏi chuyển hai lần
    payment && payment.is_paid ? null : { amount: grandTotal, info: `${room.room_code} tien tro T${summary.month} ${summary.year}` }
  );

  // Note
  const noteDisplay = document.getElementById('inv-note-display');
  if (note) {
    document.getElementById('inv-note-text').textContent = note;
    noteDisplay.style.display = 'block';
  } else {
    noteDisplay.style.display = 'none';
  }

  // Generated timestamp
  const now = new Date();
  document.getElementById('inv-gen-time').textContent = now.toLocaleString('vi-VN');

  // Lưu context hóa đơn hiện tại để toggle thu tiền
  window._currentInvoiceContext = {
    roomId: room.id,
    year: summary.year,
    month: summary.month,
    isPaid: payment ? !!payment.is_paid : false
  };

  // Cập nhật nút xác nhận / hủy thu tiền trên thanh công cụ hóa đơn
  const btnTogglePaid = document.getElementById('btn-invoice-toggle-paid');
  if (btnTogglePaid) {
    const isPaid = payment && payment.is_paid;
    if (isPaid) {
      btnTogglePaid.className = 'btn btn-outline-warning';
      btnTogglePaid.innerHTML = '<i class="bi bi-arrow-counterclockwise"></i> <span id="btn-invoice-toggle-paid-text">Hủy xác nhận thu tiền</span>';
    } else {
      btnTogglePaid.className = 'btn btn-primary';
      btnTogglePaid.innerHTML = '<i class="bi bi-check-circle"></i> <span id="btn-invoice-toggle-paid-text">Xác nhận đã nhận tiền</span>';
    }
  }
}

// Khung "Thông tin chuyển khoản" + mã VietQR có sẵn số tiền. transfer = null thì không hiện QR
function renderInvoiceBankBox(bank, transfer) {
  const box = document.getElementById('inv-bank-info-box');
  const qrBox = document.getElementById('inv-bank-qr');
  qrBox.innerHTML = '';

  if (!bank.name && !bank.account && !bank.owner) {
    box.style.display = 'none';
    return;
  }

  document.getElementById('inv-bank-details').innerHTML = `
    ${bank.name ? `<div class="inv-bank-row"><span>Ngân hàng</span><strong>${escapeHtml(bank.name)}</strong></div>` : ''}
    ${bank.owner ? `<div class="inv-bank-row"><span>Chủ TK</span><strong>${escapeHtml(bank.owner)}</strong></div>` : ''}
    ${bank.account ? `<div class="inv-bank-account-highlight">${escapeHtml(bank.account)}</div>` : ''}
  `;
  box.style.display = 'block';

  if (!transfer || !(transfer.amount > 0) || !bank.account) return;

  const qr = buildVietQR({ bankName: bank.name, account: bank.account, amount: transfer.amount, info: transfer.info });
  if (qr.error || typeof qrcode === 'undefined') {
    showToast(`Chưa tạo được mã QR: ${escapeHtml(qr.error) || 'không tải được thư viện QR'}. Kiểm tra lại thông tin ngân hàng trong Cài đặt.`, 'error');
    return;
  }

  const code = qrcode(0, 'M');
  code.addData(qr.payload);
  code.make();
  qrBox.innerHTML = `
    <img src="${code.createDataURL(6, 24)}" alt="Mã QR chuyển khoản">
    <div>Quét mã để chuyển <strong>${formatVND(qr.amount)}</strong></div>
    <div>Nội dung: <strong>${qr.info}</strong></div>
  `;
}

function toggleInvoiceType() {
  const type = document.getElementById('inv-type-select').value;
  const isDeposit = type === 'deposit';

  document.querySelectorAll('.inv-rent-only').forEach(el => {
    el.style.display = isDeposit ? 'none' : '';
  });
  document.querySelectorAll('.inv-deposit-only').forEach(el => {
    el.style.display = isDeposit ? '' : 'none';
  });

  if (isDeposit) {
    const roomId = document.getElementById('inv-room-select').value;
    if (roomId && currentState.rooms) {
      const room = currentState.rooms.find(r => String(r.id) === String(roomId));
      if (room) {
        document.getElementById('inv-deposit-amount').value = room.deposit || 0;
      }
    }
    const defaultNote = currentState.bankSettings?.deposit_default_note || '';
    const noteEl = document.getElementById('inv-deposit-note');
    if (noteEl && !noteEl.value) noteEl.value = defaultNote;
  }
}

function renderDepositInvoice(room, tenants, settings, depositAmount, depositNote, handoverElec) {
  const titleEl = document.querySelector('.inv-title-box h1');
  titleEl.textContent = 'HÓA ĐƠN TIỀN CỌC';

  document.getElementById('inv-period-label').textContent = new Date().toLocaleDateString('vi-VN');
  const rentPeriodDisplay = document.getElementById('inv-rent-period-display');
  rentPeriodDisplay.style.display = 'none';

  document.getElementById('inv-room-code').textContent = `Phòng ${room.room_code}`;
  document.getElementById('inv-room-zone').textContent = `Khu ${room.zone}`;
  const statusMap = { vacant: 'Trống', occupied: 'Đang thuê', maintenance: 'Sửa chữa' };
  const statusColorMap = { vacant: '#16a34a', occupied: '#f97316', maintenance: '#dc2626' };
  const statusEl = document.getElementById('inv-room-status');
  statusEl.innerHTML = `<i class="bi bi-circle-fill" style="color:${statusColorMap[room.status] || '#6b7280'}"></i> ${statusMap[room.status] || room.status}`;

  const tenantsList = document.getElementById('inv-tenants-list');
  tenantsList.innerHTML = '';
  if (tenants.length === 0) {
    tenantsList.innerHTML = '<span style="color:var(--neutral-gray);font-size:13px">Chưa có người thuê</span>';
  } else {
    tenants.forEach(t => {
      const div = document.createElement('div');
      div.className = 'inv-tenant-row';
      div.innerHTML = `
        <span class="inv-tenant-name">${escapeHtml(t.full_name)}</span>
        ${t.phone ? `<span class="inv-tenant-phone"><i class="bi bi-telephone"></i> ${escapeHtml(t.phone)}</span>` : ''}
      `;
      tenantsList.appendChild(div);
    });
  }

  let handoverRow = '';
  if (handoverElec !== undefined && handoverElec !== null && handoverElec !== '') {
    handoverRow = `
      <tr>
        <td><i class="bi bi-plug"></i> Số điện khi vào phòng</td>
        <td><small>Chỉ số công tơ điện ghi nhận lúc nhận phòng</small></td>
        <td class="text-right" style="font-weight:600; color:var(--primary);">${handoverElec} kWh</td>
      </tr>
    `;
  }

  const tbody = document.getElementById('inv-charges-tbody');
  tbody.innerHTML = `
    <tr>
      <td><i class="bi bi-wallet2"></i> Tiền đặt cọc</td>
      <td><small>Đặt cọc giữ phòng</small></td>
      <td class="text-right">${formatVND(depositAmount)}</td>
    </tr>
    ${handoverRow}
  `;

  const tfoot = document.querySelector('.inv-charges-table tfoot');
  tfoot.innerHTML = `
    <tr class="inv-total-row">
      <td colspan="2"><strong><i class="bi bi-cash-stack"></i> TỔNG CỘNG</strong></td>
      <td class="text-right"><strong id="inv-grand-total">${formatVND(depositAmount)}</strong></td>
    </tr>
  `;

  const statusBox = document.getElementById('inv-payment-status-box');
  if (statusBox) statusBox.style.display = 'none';

  // Lấy trọn bộ tài khoản cọc hoặc trọn bộ tài khoản chính, không ghép tên ngân hàng này với số tài khoản kia
  renderInvoiceBankBox(
    settings.deposit_bank_account
      ? { name: settings.deposit_bank_name, account: settings.deposit_bank_account, owner: settings.deposit_bank_owner }
      : { name: settings.bank_name, account: settings.bank_account, owner: settings.bank_owner },
    { amount: depositAmount, info: `${room.room_code} tien coc` }
  );

  const noteDisplay = document.getElementById('inv-note-display');
  if (depositNote) {
    document.getElementById('inv-note-text').textContent = depositNote;
    noteDisplay.style.display = 'block';
  } else {
    noteDisplay.style.display = 'none';
  }

  const now = new Date();
  document.getElementById('inv-gen-time').textContent = now.toLocaleString('vi-VN');

  window._currentInvoiceContext = null;
  const btnTogglePaid = document.getElementById('btn-invoice-toggle-paid');
  if (btnTogglePaid) btnTogglePaid.style.display = 'none';
}

function copyInvoiceText() {
  const titleEl = document.querySelector('.inv-title-box h1');
  const title = titleEl ? titleEl.textContent : 'HÓA ĐƠN TIỀN TRỌ';
  const room = document.getElementById('inv-room-code').textContent;
  const period = document.getElementById('inv-period-label').textContent;
  const total = document.getElementById('inv-grand-total').textContent;
  const bankDetails = document.getElementById('inv-bank-details').innerText.trim();

  let text = `=== ${title} ===\n`;
  text += `${room} — ${period}\n`;
  text += `Tổng cộng: ${total}\n`;

  const invType = document.getElementById('inv-type-select')?.value || 'rent';
  if (invType === 'deposit') {
    const handoverVal = document.getElementById('inv-deposit-handover-elec')?.value;
    if (handoverVal !== undefined && handoverVal !== null && handoverVal !== '') {
      text += `Số điện khi vào phòng: ${handoverVal} kWh\n`;
    }
  } else {
    const depositRefRow = document.querySelector('.inv-deposit-ref-row td.text-right strong');
    if (depositRefRow) {
      text += `(Tiền cọc đang giữ: ${depositRefRow.textContent})\n`;
    }
  }

  if (bankDetails) {
    text += `\nThông tin chuyển khoản:\n${bankDetails}\n`;
  }

  const noteText = document.getElementById('inv-note-text')?.textContent?.trim();
  if (invType === 'deposit' && noteText) {
    text += `\nĐiều khoản cọc:\n${noteText}\n`;
  }

  text += `\n— Nhà Trọ LISO • Không gian sống tiện nghi & văn minh —`;

  navigator.clipboard.writeText(text).then(() => {
    showToast('Đã sao chép nội dung hóa đơn!', 'success');
  }).catch(() => {
    showToast('Không thể sao chép. Vui lòng chọn và copy thủ công.', 'error');
  });
}

async function downloadInvoiceAsImage() {
  const element = document.getElementById('invoice-document');
  if (!element) return;

  showToast('Đang tạo ảnh hóa đơn, vui lòng đợi...', 'info');

  // Nhân bản hóa đơn để xử lý độc lập
  const clone = element.cloneNode(true);

  // Định hình kiểu dáng cho bản sao ẩn ngoài màn hình để có kích thước chuẩn desktop
  clone.style.position = 'fixed';
  clone.style.top = '-9999px';
  clone.style.left = '-9999px';
  clone.style.width = '750px';
  clone.style.maxWidth = '750px';
  clone.style.minWidth = '750px';
  clone.style.boxSizing = 'border-box';
  clone.style.display = 'block';
  clone.style.margin = '0';
  clone.style.transform = 'none';

  // Đưa bản sao vào body để trình duyệt biên dịch CSS
  document.body.appendChild(clone);

  try {
    // Chờ 150ms cho trình duyệt vẽ xong layout bản sao ẩn
    await new Promise(resolve => setTimeout(resolve, 150));

    const canvas = await html2canvas(clone, {
      scale: 2, // Tăng chất lượng ảnh lên 2 lần
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: 750 // Giả lập cửa sổ rộng 750px để lấy CSS chuẩn
    });

    // Xóa bản sao ẩn sau khi đã chụp xong
    document.body.removeChild(clone);

    const image = canvas.toDataURL('image/png');
    const link = document.createElement('a');

    const roomCode = document.getElementById('inv-room-code')?.textContent || 'phong';
    const period = document.getElementById('inv-period-label')?.textContent || 'thang';
    const cleanPeriod = period.replace(/Tháng\s*/gi, '').trim().replace('/', '_');
    const cleanRoom = roomCode.replace(/Phòng\s*/gi, '').trim();
    const invType = document.getElementById('inv-type-select')?.value || 'rent';
    const prefix = invType === 'deposit' ? 'HoaDonCoc' : 'HoaDon';
    const filename = `${prefix}_Phong_${cleanRoom}_${cleanPeriod}.png`;

    link.download = filename;
    link.href = image;
    link.click();
    showToast('Tải ảnh hóa đơn thành công!', 'success');
  } catch (err) {
    // Xóa bản sao ẩn nếu xảy ra lỗi
    if (clone.parentNode) {
      document.body.removeChild(clone);
    }
    console.error('Lỗi khi tải ảnh hóa đơn:', err);
    showToast('Có lỗi xảy ra khi tạo ảnh hóa đơn', 'error');
  }
}

// Chia sẻ hóa đơn qua Zalo (dùng Web Share API trên mobile)
async function shareInvoiceViaZalo() {
  const element = document.getElementById('invoice-document');
  if (!element) return;

  showToast('Đang chuẩn bị hóa đơn để chia sẻ...', 'info');

  // Nhân bản hóa đơn ra ngoài màn hình để render đúng kích thước
  const clone = element.cloneNode(true);
  clone.style.position = 'fixed';
  clone.style.top = '-9999px';
  clone.style.left = '-9999px';
  clone.style.width = '750px';
  clone.style.maxWidth = '750px';
  clone.style.minWidth = '750px';
  clone.style.boxSizing = 'border-box';
  clone.style.display = 'block';
  clone.style.margin = '0';
  clone.style.transform = 'none';
  document.body.appendChild(clone);

  try {
    await new Promise(resolve => setTimeout(resolve, 150));

    const canvas = await html2canvas(clone, {
      scale: 2,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: 750
    });
    document.body.removeChild(clone);

    const roomCode = document.getElementById('inv-room-code')?.textContent || 'phong';
    const period = document.getElementById('inv-period-label')?.textContent || 'thang';
    const cleanPeriod = period.replace(/Tháng\s*/gi, '').trim().replace('/', '_');
    const cleanRoom = roomCode.replace(/Phòng\s*/gi, '').trim();
    const invType = document.getElementById('inv-type-select')?.value || 'rent';
    const prefix = invType === 'deposit' ? 'HoaDonCoc' : 'HoaDon';
    const filename = `${prefix}_Phong_${cleanRoom}_${cleanPeriod}.png`;

    // Chuyển canvas thành Blob (file ảnh)
    canvas.toBlob(async (blob) => {
      const file = new File([blob], filename, { type: 'image/png' });

      // Kiểm tra thiết bị có hỗ trợ Web Share API với file không
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        // Mobile: hiện menu chia sẻ hệ thống (Zalo, Messenger, v.v.)
        try {
          await navigator.share({
            files: [file],
            title: `Hóa đơn ${roomCode}`,
            text: `Hóa đơn tiền thuê ${roomCode} — ${period} • Nhà Trọ LISO (Không gian sống tiện nghi & văn minh)`
          });
          showToast('Chia sẻ hóa đơn thành công!', 'success');
        } catch (shareErr) {
          if (shareErr.name !== 'AbortError') {
            // Người dùng không hủy → lỗi thật → fallback tải về
            _downloadBlobAsFile(blob, filename);
            showToast('Đã tải ảnh — hãy gửi qua Zalo thủ công nhé!', 'info');
          }
        }
      } else {
        // Desktop hoặc trình duyệt không hỗ trợ → tải ảnh về
        _downloadBlobAsFile(blob, filename);
        showToast('Đã tải ảnh hóa đơn — hãy gửi file này qua Zalo cho khách!', 'info');
      }
    }, 'image/png');

  } catch (err) {
    if (clone.parentNode) document.body.removeChild(clone);
    console.error('Lỗi khi tạo ảnh chia sẻ:', err);
    showToast('Có lỗi xảy ra khi chuẩn bị hóa đơn', 'error');
  }
}

// Helper: tải Blob thành file
function _downloadBlobAsFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Mở hóa đơn từ bảng thu tiền / thẻ phòng
window.openInvoiceForRoom = async function (roomId, year, month) {
  // 1. Chuyển sang tab Xuất hóa đơn
  switchTab('invoice');

  // 2. Khởi tạo tab hóa đơn nếu chưa
  await initInvoiceTab();

  const roomSelect = document.getElementById('inv-room-select');
  const monthSelect = document.getElementById('inv-month');
  const yearSelect = document.getElementById('inv-year');

  if (monthSelect && month) monthSelect.value = month;
  if (yearSelect && year) yearSelect.value = year;

  if (roomSelect && roomId) {
    roomSelect.value = roomId;
  }

  // Cập nhật kỳ thu tiền phòng theo chu kỳ thu của phòng
  autoFillInvoiceDates(true);

  // 3. Tải số điện mặc định & tự động nhận diện hóa đơn cọc nếu khách mới vào trong 15 ngày
  await fetchInvoiceElectricityDefault();

  // 4. Tự động xuất xem trước hóa đơn
  await generateInvoicePreview();
};

// Mở hóa đơn tiền cọc cho phòng
window.openDepositInvoiceForRoom = async function (roomId, handoverElec) {
  // 1. Chuyển sang tab Xuất hóa đơn
  switchTab('invoice');

  // 2. Khởi tạo tab hóa đơn nếu chưa
  await initInvoiceTab();

  // Chọn phòng TRƯỚC rồi mới tải số liệu, để không dính số của phòng đang chọn trước đó
  const roomSelect = document.getElementById('inv-room-select');
  if (roomSelect && roomId) {
    roomSelect.value = roomId;
  }
  const depAmtInput = document.getElementById('inv-deposit-amount');
  if (depAmtInput) depAmtInput.value = '';

  const typeSelect = document.getElementById('inv-type-select');
  if (typeSelect) {
    typeSelect.value = 'deposit';
    toggleInvoiceType();
  }
  await fetchInvoiceElectricityDefault(false);

  if (handoverElec !== undefined && handoverElec !== null && handoverElec !== '') {
    const handoverInput = document.getElementById('inv-deposit-handover-elec');
    if (handoverInput) handoverInput.value = handoverElec;
  }

  // 3. Tự động xuất xem trước hóa đơn cọc
  await generateInvoicePreview();
};

// Xác nhận / Hủy thu tiền trực tiếp trên hóa đơn
window.toggleInvoicePayment = async function () {
  const ctx = window._currentInvoiceContext;
  const roomId = ctx ? ctx.roomId : document.getElementById('inv-room-select')?.value;
  const year = ctx ? ctx.year : parseInt(document.getElementById('inv-year')?.value);
  const month = ctx ? ctx.month : parseInt(document.getElementById('inv-month')?.value);
  const isPaid = ctx ? ctx.isPaid : false;

  if (!roomId || !year || !month) {
    showToast('Chưa có thông tin hóa đơn để xác nhận', 'error');
    return;
  }

  const newPaidStatus = !isPaid;

  if (!newPaidStatus) {
    const isConfirmed = await showConfirm(`Bỏ đánh dấu đã thu tiền phòng này tháng ${month}/${year}?`);
    if (!isConfirmed) return;
  }

  try {
    const result = await fetchAPI('/api/payments/mark', {
      method: 'POST',
      body: JSON.stringify({ room_id: roomId, year: parseInt(year), month: parseInt(month), is_paid: newPaidStatus })
    });

    showToast(
      newPaidStatus
        ? `<i class="bi bi-check-circle" style="color:#16a34a"></i> Đã xác nhận nhận tiền phòng thành công!`
        : '<i class="bi bi-arrow-counterclockwise"></i> Đã hủy xác nhận thu tiền',
      newPaidStatus ? 'success' : 'info'
    );

    // Tạo lại preview hóa đơn để cập nhật trạng thái
    await generateInvoicePreview();

    // Đồng bộ lại bảng thu tiền và thông báo
    if (typeof loadPaymentsData === 'function') loadPaymentsData();
    if (typeof loadNotifications === 'function') loadNotifications();
  } catch (err) {
    console.error(err);
    showToast('Lỗi khi cập nhật trạng thái thanh toán', 'error');
  }
};

// ==========================================
// NOTIFICATION BELL — PHÒNG ĐẾN HẠN ĐÓNG TIỀN
// ==========================================

let _notifData = [];

async function loadNotifications() {
  try {
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    // Ngày bắt đầu hôm nay (0h00) để tính khoảng cách ngày chính xác
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const res = await fetch(`${API_BASE}/api/payments?month=${month}&year=${year}`);
    if (!res.ok) return;
    const payments = await res.json();

    // Lọc phòng chưa đóng tiền và thực sự đang hoạt động
    const unpaid = payments.filter(p => !p.is_paid && p.room_status === 'occupied');

    // Ánh xạ tính toán ngày hạn thanh toán riêng cho mỗi phòng
    const unpaidWithDue = [];
    unpaid.forEach(p => {
      let dueDay = parseInt(p.billing_day) || 30; // Hạn đóng tiền theo ngày đợt thu (15 hoặc 30)
      let isDepositMonth = false;
      if (p.lease_start_date) {
        const d = new Date(p.lease_start_date);
        if (!isNaN(d.getTime())) {
          const diffMonths = (year - d.getFullYear()) * 12 + (month - (d.getMonth() + 1));
          if (diffMonths === 0) {
            isDepositMonth = true;
          }
        }
      }

      // Bỏ qua không thông báo đóng tiền phòng ở tháng cọc đầu tiên
      if (isDepositMonth) return;

      // Giới hạn ngày trong tháng hiện tại
      const lastDay = new Date(year, month, 0).getDate();
      const finalDay = Math.min(dueDay, lastDay);

      const dueDate = new Date(year, month - 1, finalDay);
      const diffTime = dueDate - todayStart;
      const daysUntilDue = Math.round(diffTime / (1000 * 60 * 60 * 24));

      unpaidWithDue.push({
        ...p,
        dueDate,
        daysUntilDue
      });
    });

    // Chỉ thông báo các phòng còn ≤ 15 ngày đến hạn hoặc đã quá hạn
    const filtered = unpaidWithDue.filter(p => p.daysUntilDue <= 15);

    // Sắp xếp: Quá hạn nhiều nhất (ngày âm nhiều nhất) lên đầu, dần dần đến chưa quá hạn
    filtered.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

    _notifData = filtered;

    const badge = document.getElementById('notif-badge');
    const bellBtn = document.getElementById('notif-bell-btn');

    if (_notifData.length > 0) {
      badge.textContent = _notifData.length > 99 ? '99+' : _notifData.length;
      badge.style.display = 'flex';
      bellBtn.classList.add('has-notif');

      // Gửi thông báo đẩy về điện thoại (mỗi ngày 1 lần)
      const nearCount = _notifData.filter(p => p.daysUntilDue >= 0).length;
      const overdueCount = _notifData.filter(p => p.daysUntilDue < 0).length;

      let pushTitle = `Cần thu tiền ${_notifData.length} phòng`;
      let pushBody = `Có ${nearCount} phòng sắp đến hạn và ${overdueCount} phòng đã quá hạn đóng tiền.`;
      if (overdueCount > 0 && nearCount === 0) {
        pushTitle = `Đã quá hạn ${_notifData.length} phòng!`;
        pushBody = `Có ${_notifData.length} phòng đã quá hạn đóng tiền trọ tháng này.`;
      } else if (nearCount > 0 && overdueCount === 0) {
        pushTitle = `Sắp đến hạn ${nearCount} phòng`;
        pushBody = `Có ${nearCount} phòng sắp đến hạn đóng tiền trọ trong 3 ngày tới.`;
      }
      showBrowserNotification(pushTitle, pushBody);
    } else {
      badge.style.display = 'none';
      bellBtn.classList.remove('has-notif');
    }

    // Cập nhật nội dung panel nếu đang mở
    const panel = document.getElementById('notif-panel');
    if (panel && panel.style.display !== 'none') {
      renderNotifications();
    }
  } catch (e) {
    console.warn('Không thể tải thông báo:', e);
  }
}

function renderNotifications() {
  const list = document.getElementById('notif-list');
  if (!list) return;

  if (_notifData.length === 0) {
    list.innerHTML = '<div class="notif-all-paid"><i class="bi bi-check-circle" style="color:#16a34a"></i> Không có phòng nào đến hạn/quá hạn chưa đóng tiền!</div>';
    return;
  }

  const formatDateVN = (dateStr) => {
    if (!dateStr) return 'Chưa rõ';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const day = String(d.getDate()).padStart(2, '0');
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const y = d.getFullYear();
      return `${day}/${m}/${y}`;
    } catch (e) {
      return dateStr;
    }
  };

  list.innerHTML = `
    <div style="padding:10px 14px;font-size:12px;font-weight:600;background:var(--neutral-light);color:var(--neutral-dark);border-bottom:1px solid var(--border-color);">
      <i class="bi bi-clock-history"></i> Danh sách phòng đến hạn & quá hạn
    </div>
    ${_notifData.map(p => {
    const tenantName = p.tenant_names || 'Chưa có người thuê';
    const total = formatVND(p.total_amount || p.rent_price || 0);
    const roomCode = p.room_code || p.room_id || '--';
    const leaseStart = formatDateVN(p.lease_start_date);

    const due = p.dueDate;
    const dueDateStr = `${String(due.getDate()).padStart(2, '0')}/${String(due.getMonth() + 1).padStart(2, '0')}/${due.getFullYear()}`;

    let statusText = '';
    let statusColor = 'var(--neutral-gray)';
    if (p.daysUntilDue > 0) {
      statusText = `<i class="bi bi-clock-history" style="color:#b45309"></i> Còn ${p.daysUntilDue} ngày`;
      statusColor = '#b45309';
    } else if (p.daysUntilDue === 0) {
      statusText = `<i class="bi bi-exclamation-circle" style="color:#dc2626"></i> Đến hạn hôm nay!`;
      statusColor = '#dc2626';
    } else {
      statusText = `<i class="bi bi-exclamation-triangle" style="color:#dc2626"></i> Quá hạn ${Math.abs(p.daysUntilDue)} ngày!`;
      statusColor = '#dc2626';
    }

    return `
        <div class="notif-item" onclick="goToPaymentRoom('${p.room_id}')" style="display: flex; flex-direction: column; gap: 6px; padding: 12px 16px; border-bottom: 1px solid var(--border-color); cursor: pointer; transition: background 0.2s;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-weight: 700; color: var(--neutral-dark); font-size: 14px;"><i class="bi bi-door-open"></i> Phòng ${escapeHtml(roomCode)}</span>
            <span style="font-size: 11px; font-weight: 600; color: ${statusColor};">${statusText}</span>
          </div>
          <div style="font-size: 13px; color: var(--neutral-dark); display: flex; align-items: center; gap: 6px;">
            <span style="color: var(--neutral-gray); font-size: 12px;"><i class="bi bi-person"></i></span>
            <strong>${escapeHtml(tenantName)}</strong>
          </div>
          <div style="font-size: 13px; color: var(--danger); font-weight: 700; display: flex; align-items: center; gap: 6px; background: #fff5f5; padding: 4px 8px; border-radius: 6px; border: 1px solid #fed7d7; width: fit-content;">
            <span><i class="bi bi-cash-stack"></i> Số tiền:</span>
            <span>${total}</span>
          </div>
          <div style="font-size: 11px; color: var(--neutral-gray); display: flex; flex-direction: column; gap: 2px; border-top: 1px dashed #e2e8f0; padding-top: 4px; margin-top: 2px;">
            <div><i class="bi bi-calendar-event"></i> Thuê từ: <span style="color: var(--neutral-dark); font-weight: 500;">${leaseStart}</span></div>
            <div><i class="bi bi-clock-history"></i> Hạn đóng: <span style="color: var(--danger); font-weight: 600;">${dueDateStr}</span></div>
          </div>
        </div>
      `;
  }).join('')}
  `;
}


function toggleNotifPanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;

  const isOpen = panel.style.display !== 'none';
  if (isOpen) {
    panel.style.display = 'none';
  } else {
    panel.style.display = 'block';
    renderNotifications();
  }
}

function goToPaymentRoom(roomId) {
  // Đóng panel
  const panel = document.getElementById('notif-panel');
  if (panel) panel.style.display = 'none';
  // Chuyển sang tab Thu Tiền
  switchTab('payments');
}

// Đóng panel khi click ra ngoài
document.addEventListener('click', (e) => {
  const wrapper = document.getElementById('notif-bell-wrapper');
  if (wrapper && !wrapper.contains(e.target)) {
    const panel = document.getElementById('notif-panel');
    if (panel) panel.style.display = 'none';
  }
});

// ==========================================
// PUSH NOTIFICATION (THÔNG BÁO ĐẨY)
// ==========================================

// Cập nhật hiển thị trạng thái quyền thông báo
function updateNotifPermissionUI() {
  const icon = document.getElementById('notif-perm-icon');
  const text = document.getElementById('notif-perm-text');
  const btn = document.getElementById('btn-request-notif');
  const box = document.getElementById('notif-permission-status');
  if (!icon || !text) return;

  if (!('Notification' in window)) {
    icon.innerHTML = '<i class="bi bi-x-circle" style="color:#dc2626"></i>';
    text.textContent = 'Trình duyệt không hỗ trợ thông báo';
    if (box) { box.style.background = 'var(--danger-bg)'; box.style.borderColor = 'var(--danger-border)'; }
    return;
  }

  const perm = Notification.permission;
  if (perm === 'granted') {
    icon.innerHTML = '<i class="bi bi-check-circle" style="color:#16a34a"></i>';
    text.textContent = 'Thông báo đã được bật';
    if (box) { box.style.background = 'var(--success-bg)'; box.style.borderColor = 'var(--success-border)'; }
    if (btn) btn.style.display = 'none';
  } else if (perm === 'denied') {
    icon.innerHTML = '<i class="bi bi-slash-circle" style="color:#dc2626"></i>';
    text.textContent = 'Thông báo bị chặn — vào cài đặt trình duyệt để bật lại';
    if (box) { box.style.background = 'var(--danger-bg)'; box.style.borderColor = 'var(--danger-border)'; }
    if (btn) btn.style.display = 'none';
  } else {
    icon.innerHTML = '<i class="bi bi-bell-slash"></i>';
    text.textContent = 'Chưa bật thông báo';
    if (box) { box.style.background = 'var(--warning-bg)'; box.style.borderColor = 'var(--warning-border)'; }
    if (btn) btn.style.display = 'inline-flex';
  }
}

// Xin quyền thông báo
async function requestPushPermission() {
  if (!('Notification' in window)) {
    showToast('Trình duyệt không hỗ trợ thông báo đẩy', 'error');
    return;
  }
  const result = await Notification.requestPermission();
  updateNotifPermissionUI();
  if (result === 'granted') {
    showToast('<i class="bi bi-check-circle" style="color:#16a34a"></i> Đã bật thông báo thành công!', 'success');
    // Gửi ngay thông báo chào mừng
    new Notification('Nhà Trọ LISO', {
      body: 'Thông báo đã được bật! Bạn sẽ nhận nhắc nhở khi phòng sắp đến hạn thu tiền.',
      icon: '/logo.png',
      badge: '/logo.png'
    });
  } else if (result === 'denied') {
    showToast('Bạn đã chặn thông báo. Vui lòng bật lại trong cài đặt trình duyệt.', 'error');
  }
}

// Gửi thông báo hệ thống (chống spam: mỗi ngày chỉ gửi 1 lần)
function showBrowserNotification(title, body, tag = 'rent-reminder') {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  // Kiểm tra đã gửi hôm nay chưa
  const today = new Date().toDateString();
  const lastSentKey = `notif_sent_${tag}`;
  const lastSent = localStorage.getItem(lastSentKey);
  if (lastSent === today) return; // Đã gửi hôm nay rồi, bỏ qua

  // Lưu ngày gửi
  localStorage.setItem(lastSentKey, today);

  try {
    const n = new Notification(title, {
      body,
      icon: '/logo.png',
      badge: '/logo.png',
      tag, // Cùng tag sẽ thay thế nhau thay vì stack
      requireInteraction: true // Giữ thông báo cho đến khi người dùng bấm
    });
    n.onclick = () => {
      window.focus();
      switchTab('payments');
      n.close();
    };
  } catch (e) {
    console.warn('Không thể gửi thông báo:', e);
  }
}

// Nút Test thông báo trong Cài đặt
function testPushNotification() {
  if (!('Notification' in window)) {
    showToast('Trình duyệt không hỗ trợ thông báo đẩy', 'error');
    return;
  }
  if (Notification.permission !== 'granted') {
    showToast('Vui lòng bật thông báo trước!', 'error');
    // Tự động xin quyền
    requestPushPermission();
    return;
  }

  // Xóa cache chống spam để test được ngay
  localStorage.removeItem('notif_sent_rent-reminder');
  localStorage.removeItem('notif_sent_rent-test');

  const dueDay = currentState.paymentDueDay || 5;
  try {
    const n = new Notification('Nhà Trọ LISO — Test thông báo', {
      body: `Đây là thông báo thử nghiệm.\nNgày thu tiền được đặt là ngày ${dueDay} hàng tháng.\nHệ thống sẽ nhắc bạn trước 3 ngày.`,
      icon: '/logo.png',
      badge: '/logo.png',
      tag: 'rent-test',
      requireInteraction: false
    });
    n.onclick = () => { window.focus(); n.close(); };
    showToast('<i class="bi bi-check-circle" style="color:#16a34a"></i> Đã gửi thông báo test!', 'success');
  } catch (e) {
    showToast('Có lỗi khi gửi thông báo: ' + e.message, 'error');
  }
}

// Hàm gửi email thử nghiệm kết nối Gmail SMTP
async function testEmailNotification() {
  const btn = document.getElementById('btn-test-email');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Đang kết nối & gửi...';
  }

  const receiverVal = document.getElementById('setting-email-receiver')?.value.trim();

  try {
    const res = await fetch('/api/settings/test-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email_receiver: receiverVal })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Lỗi khi gửi email test');
    }
    showToast(data.message, 'success');
  } catch (err) {
    showToast(escapeHtml(err.message) || 'Lỗi khi gửi email test', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-envelope-check"></i> Gửi thử Email test';
    }
  }
}

// Hàm gửi báo cáo thu tiền và nhắc nợ ngay lập tức
async function sendReportNow() {
  const btn = document.getElementById('btn-send-report-now');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="bi bi-hourglass-split"></i> Đang tổng hợp & gửi...';
  }

  const receiverVal = document.getElementById('setting-email-receiver')?.value.trim();

  try {
    const res = await fetch('/api/settings/send-report-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email_receiver: receiverVal })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Lỗi khi gửi báo cáo');
    }
    showToast(data.message, 'success');
  } catch (err) {
    showToast(escapeHtml(err.message) || 'Lỗi khi gửi báo cáo', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="bi bi-send-fill"></i> Gửi báo cáo thu tiền ngay';
    }
  }
}

// Hàm copy URL webhook Cron
function copyCronUrl() {
  const span = document.getElementById('cron-webhook-url');
  if (!span) return;
  const url = span.innerText.trim();
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => {
      showToast('Đã sao chép link Cron webhook!', 'success');
    }).catch(() => {
      showToast('Không thể tự động sao chép', 'warning');
    });
  } else {
    // Fallback
    const input = document.createElement('input');
    input.value = url;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    document.body.removeChild(input);
    showToast('Đã sao chép link Cron webhook!', 'success');
  }
}

// Khởi tạo quyền thông báo khi load app
function initPushNotifications() {
  updateNotifPermissionUI();
  // Nếu chưa xin quyền và đang ở settings tab thì cũng cập nhật UI
  // Tự động xin quyền khi lần đầu mở app (nếu chưa có quyết định)
  if ('Notification' in window && Notification.permission === 'default') {
    // Không xin ngay, để người dùng chủ động bấm nút
  }
}

// ==========================================
// 10. WIDGET TRỢ LÝ LISO INTERACTIVITY
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('btn-assistant-toggle');
  const closeBtn = document.getElementById('btn-assistant-close');
  const chatBox = document.getElementById('assistant-chat-box');
  const chatForm = document.getElementById('assistant-chat-form');
  const chatInput = document.getElementById('assistant-chat-input');
  const messagesContainer = document.getElementById('assistant-chat-messages');

  if (!toggleBtn || !chatBox) return;

  // Toggle chat box visibility
  toggleBtn.addEventListener('click', () => {
    const isHidden = chatBox.style.display === 'none';
    chatBox.style.display = isHidden ? 'flex' : 'none';
    if (isHidden) {
      chatInput.focus();
      scrollToBottom();
    }
  });

  // Close chat box
  closeBtn?.addEventListener('click', () => {
    chatBox.style.display = 'none';
  });

  // Handle Quick Chips click
  const quickChips = document.querySelectorAll('.chip-btn');
  quickChips.forEach(chip => {
    chip.addEventListener('click', () => {
      const cmd = chip.getAttribute('data-cmd');
      if (cmd) {
        sendAssistantMessage(cmd);
      }
    });
  });

  // Form submit (User message)
  chatForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const message = chatInput.value.trim();
    if (!message) return;

    chatInput.value = '';
    sendAssistantMessage(message);
  });

  async function sendAssistantMessage(text) {
    // Append user message to UI
    appendMessage(text, 'user');

    // Add thinking placeholder
    const typingId = 'typing-' + Date.now();
    appendMessage('<i class="bi bi-hourglass-split"></i> Đang xử lý...', 'bot', typingId);
    scrollToBottom();

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text })
      });

      const typingEl = document.getElementById(typingId);
      if (typingEl) typingEl.remove();

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Lỗi xử lý tin nhắn');
      }

      const data = await res.json();
      const reply = formatBotMessage(data.replyText);
      appendMessage(reply, 'bot', null, true);
    } catch (err) {
      const typingEl = document.getElementById(typingId);
      if (typingEl) typingEl.remove();
      appendMessage('<i class="bi bi-x-circle" style="color:#dc2626"></i> Lỗi: ' + err.message, 'bot');
    }
    scrollToBottom();
  }

  function appendMessage(text, sender, id = null, isHTML = false) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `chat-message ${sender}`;
    if (id) msgDiv.id = id;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    if (isHTML) {
      bubble.innerHTML = text;
    } else {
      bubble.textContent = text;
    }

    msgDiv.appendChild(bubble);
    messagesContainer.appendChild(msgDiv);
  }

  function formatBotMessage(text) {
    if (!text) return 'Trợ lý không có phản hồi.';
    
    // Convert MarkdownV2 escapes: e.g. \- \. \! to normal
    let formatted = escapeHtml(text.replace(/\\([_\*\[\]\(\)~`>#\+\-=\|{}\.!\\])/g, '$1'));

    // Convert *bold* to <strong>
    formatted = formatted.replace(/\*([^*]+)\*/g, '<strong>$1</strong>');

    // Convert _italic_ to <em>
    formatted = formatted.replace(/_([^_]+)_/g, '<em>$1</em>');

    // Convert \n to <br>
    formatted = formatted.replace(/\n/g, '<br>');

    // Convert simple inline code `code` to <code>
    formatted = formatted.replace(/`([^`]+)`/g, '<code>$1</code>');

    return formatted;
  }

  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }
});

// ==========================================
// 11. AI OCR CÔNG TƠ ĐIỆN (OMNIROUTE & TERMUX)
// ==========================================

const ocrState = {
  stream: null,
  currentRoomId: null,
  currentRoomCode: '',
  currentOldReading: 0,
  facingMode: 'environment', // 'environment' (camera sau) hoặc 'user' (camera trước)
  torchOn: false,
  zoom: 1.3,
  zoomLevels: [1.3, 1.8, 2.5, 1.0],
  hasHardwareZoom: false,
  capturedImageBase64: null,
  currentOcrResult: null,
  isAnalyzing: false,
  activeModel: '',
  modelShortName: ''
};

// Mở modal Camera AI OCR cho 1 phòng
async function openOcrCameraModal(roomId, roomCode, oldReading) {
  ocrState.currentRoomId = roomId;
  ocrState.currentRoomCode = roomCode || `P${roomId}`;
  ocrState.currentOldReading = typeof oldReading === 'number' ? oldReading : parseFloat(oldReading) || 0;
  ocrState.capturedImageBase64 = null;
  ocrState.currentOcrResult = null;
  ocrState.isAnalyzing = false;

  // Cập nhật thông tin giao diện modal
  const roomCodeEl = document.getElementById('ocr-cam-room-code');
  if (roomCodeEl) roomCodeEl.textContent = `Phòng ${ocrState.currentRoomCode}`;

  const oldReadingLabel = document.getElementById('ocr-label-old-reading');
  if (oldReadingLabel) oldReadingLabel.textContent = `${ocrState.currentOldReading} kWh`;

  // Reset các ô hiển thị số
  for (let i = 0; i <= 5; i++) {
    const digitEl = document.getElementById(`ocr-digit-${i}`);
    if (digitEl) digitEl.textContent = '-';
  }

  const inputFinal = document.getElementById('ocr-input-final-reading');
  if (inputFinal) inputFinal.value = '';

  const confEl = document.getElementById('ocr-result-confidence');
  if (confEl) confEl.textContent = 'Độ tin cậy: --%';

  const rolloverBox = document.getElementById('ocr-rollover-box');
  if (rolloverBox) rolloverBox.style.display = 'none';

  const warningBox = document.getElementById('ocr-warning-box');
  if (warningBox) warningBox.style.display = 'none';

  // Hiển thị khung camera và nút chụp, ẩn kết quả & preview
  const viewport = document.getElementById('ocr-camera-viewport');
  if (viewport) viewport.style.display = 'flex';

  const previewWrap = document.getElementById('ocr-preview-container');
  if (previewWrap) previewWrap.style.display = 'none';

  const loadingState = document.getElementById('ocr-loading-state');
  if (loadingState) loadingState.style.display = 'none';

  const resultCard = document.getElementById('ocr-result-card');
  if (resultCard) resultCard.style.display = 'none';

  const actionsCapture = document.getElementById('ocr-actions-capture');
  if (actionsCapture) actionsCapture.style.display = 'flex';

  const actionsConfirm = document.getElementById('ocr-actions-confirm');
  if (actionsConfirm) actionsConfirm.style.display = 'none';

  const modal = document.getElementById('modal-ocr-camera');
  if (modal) {
    modal.classList.add('active');
    modal.style.display = 'flex';
  }

  // Khởi động Camera stream
  await startOcrCamera();
}

// Khởi chạy luồng Camera từ thiết bị
async function startOcrCamera() {
  stopOcrCamera();

  const videoEl = document.getElementById('ocr-cam-video');
  if (!videoEl) return;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Trình duyệt không hỗ trợ trực tiếp Camera, vui lòng chọn tải ảnh lên', 'warning');
    return;
  }

  try {
    const constraints = {
      video: {
        facingMode: { ideal: ocrState.facingMode },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    ocrState.stream = stream;
    videoEl.srcObject = stream;
    await videoEl.play().catch(() => {});

    // Áp dụng mức Zoom mặc định (1.3x)
    await applyOcrZoom(ocrState.zoom || 1.3);

    // Kiểm tra tính năng đèn Flash / Torch nếu có
    const track = stream.getVideoTracks()[0];
    const capabilities = track && track.getCapabilities ? track.getCapabilities() : {};
    const torchBtn = document.getElementById('ocr-btn-torch');
    if (torchBtn) {
      if (capabilities.torch) {
        torchBtn.style.display = 'inline-flex';
        torchBtn.style.color = '';
        ocrState.torchOn = false;
      } else {
        torchBtn.style.display = 'none';
      }
    }
  } catch (err) {
    console.warn('Không thể mở camera:', err);
    showToast('Không thể mở camera: ' + (err.message || 'Vui lòng cấp quyền'), 'warning');
  }
}

// Áp dụng mức Zoom (Hỗ trợ cả phần cứng Camera và Digital CSS Fallback)
async function applyOcrZoom(zoomLevel) {
  ocrState.zoom = zoomLevel;
  const zoomText = document.getElementById('ocr-zoom-text');
  if (zoomText) {
    zoomText.textContent = `${zoomLevel}x`;
  }

  const videoEl = document.getElementById('ocr-cam-video');
  let hardwareApplied = false;

  if (ocrState.stream) {
    const track = ocrState.stream.getVideoTracks()[0];
    const capabilities = (track && track.getCapabilities) ? track.getCapabilities() : {};
    if (capabilities.zoom && track.applyConstraints) {
      try {
        const minZ = capabilities.zoom.min || 1;
        const maxZ = capabilities.zoom.max || 5;
        const clampedZoom = Math.min(maxZ, Math.max(minZ, zoomLevel));
        await track.applyConstraints({
          advanced: [{ zoom: clampedZoom }]
        });
        hardwareApplied = true;
      } catch (e) {
        console.warn('Hardware zoom not supported or failed, fallback to digital zoom:', e);
      }
    }
  }

  ocrState.hasHardwareZoom = hardwareApplied;

  // Nếu phần cứng camera không hỗ trợ zoom API -> dùng CSS zoom trên video element
  if (videoEl) {
    if (!hardwareApplied && zoomLevel > 1.0) {
      videoEl.style.transform = `scale(${zoomLevel})`;
      videoEl.style.transformOrigin = 'center center';
    } else {
      videoEl.style.transform = 'none';
    }
  }
}

// Chuyển đổi qua lại các mức Zoom
async function toggleOcrZoom() {
  const currentIndex = ocrState.zoomLevels.indexOf(ocrState.zoom);
  const nextIndex = (currentIndex + 1) % ocrState.zoomLevels.length;
  const nextZoom = ocrState.zoomLevels[nextIndex];
  await applyOcrZoom(nextZoom);
}

// Tắt Camera giải phóng tài nguyên
function stopOcrCamera() {
  if (ocrState.stream) {
    ocrState.stream.getTracks().forEach(t => t.stop());
    ocrState.stream = null;
  }
  const videoEl = document.getElementById('ocr-cam-video');
  if (videoEl) {
    videoEl.srcObject = null;
    videoEl.style.transform = 'none';
  }
  ocrState.torchOn = false;
  const torchBtn = document.getElementById('ocr-btn-torch');
  if (torchBtn) {
    torchBtn.style.color = '';
  }
}

// Chuyển đổi camera trước/sau
async function switchOcrCamera() {
  ocrState.facingMode = (ocrState.facingMode === 'environment') ? 'user' : 'environment';
  await startOcrCamera();
}

// Bật/tắt đèn Flash
async function toggleOcrTorch() {
  if (!ocrState.stream) return;
  const track = ocrState.stream.getVideoTracks()[0];
  if (track && track.applyConstraints) {
    try {
      ocrState.torchOn = !ocrState.torchOn;
      await track.applyConstraints({
        advanced: [{ torch: ocrState.torchOn }]
      });
      const torchBtn = document.getElementById('ocr-btn-torch');
      if (torchBtn) {
        torchBtn.style.color = ocrState.torchOn ? '#f59e0b' : '';
      }
    } catch (e) {
      console.warn('Torch toggle error:', e);
      ocrState.torchOn = false;
    }
  }
}

// Tải ảnh từ thư viện thiết bị (Fallback)
function handleOcrFileFallback(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    const dataUrl = event.target.result;
    ocrState.capturedImageBase64 = dataUrl;

    // Tắt camera stream và hiển thị preview
    stopOcrCamera();

    const viewport = document.getElementById('ocr-camera-viewport');
    if (viewport) viewport.style.display = 'none';

    const previewWrap = document.getElementById('ocr-preview-container');
    const previewImg = document.getElementById('ocr-preview-img');
    if (previewImg) previewImg.src = dataUrl;
    if (previewWrap) previewWrap.style.display = 'flex';

    // Gửi ảnh sang AI OCR
    sendOcrRequest(dataUrl);
  };
  reader.readAsDataURL(file);

  // Reset input để có thể chọn lại ảnh cùng tên
  e.target.value = '';
}

// Chụp ảnh từ khung video camera với nguyên tắc WYSIWYG và tối ưu độ phân giải 800px
function captureOcrPhoto() {
  const videoEl = document.getElementById('ocr-cam-video');
  const canvasEl = document.getElementById('ocr-cam-canvas');
  if (!videoEl || !canvasEl) return;

  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 480;

  // Lấy tỷ lệ hiển thị thực tế của khung ngắm camera (đang áp dụng object-fit: cover)
  const rect = videoEl.getBoundingClientRect();
  const displayRatio = (rect.width && rect.height) ? (rect.width / rect.height) : (4 / 3);
  const videoRatio = vw / vh;

  let sx = 0, sy = 0, sWidth = vw, sHeight = vh;

  // 1. Cắt chính xác vùng video tương ứng với khung ngắm 4:3
  if (videoRatio > displayRatio) {
    sWidth = vh * displayRatio;
    sx = (vw - sWidth) / 2;
  } else {
    sHeight = vw / displayRatio;
    sy = (vh - sHeight) / 2;
  }

  // 2. Nếu đang dùng Digital Zoom, tính toán thu hẹp vùng lấy mẫu tương ứng
  const digitalZoom = (!ocrState.hasHardwareZoom && ocrState.zoom > 1.0) ? ocrState.zoom : 1.0;
  const finalCropW = sWidth / digitalZoom;
  const finalCropH = sHeight / digitalZoom;
  const finalSx = sx + (sWidth - finalCropW) / 2;
  const finalSy = sy + (sHeight - finalCropH) / 2;

  // 3. Tối ưu độ phân giải xuất ra ở mức 800px (tiêu tốn đúng 1 vision tile ~258 tokens)
  const targetWidth = Math.min(800, Math.round(finalCropW));
  const targetHeight = Math.round(targetWidth / displayRatio);

  canvasEl.width = targetWidth;
  canvasEl.height = targetHeight;

  const ctx = canvasEl.getContext('2d');
  ctx.drawImage(videoEl, finalSx, finalSy, finalCropW, finalCropH, 0, 0, targetWidth, targetHeight);

  const dataUrl = canvasEl.toDataURL('image/jpeg', 0.85);
  ocrState.capturedImageBase64 = dataUrl;

  // Dừng camera
  stopOcrCamera();

  // Hiển thị ảnh chụp tĩnh trong preview
  const viewport = document.getElementById('ocr-camera-viewport');
  if (viewport) viewport.style.display = 'none';

  const previewWrap = document.getElementById('ocr-preview-container');
  const previewImg = document.getElementById('ocr-preview-img');
  if (previewImg) previewImg.src = dataUrl;
  if (previewWrap) previewWrap.style.display = 'flex';

  // Gửi ảnh sang AI OCR
  sendOcrRequest(dataUrl);
}

// Chụp lại
async function retakeOcrPhoto() {
  ocrState.capturedImageBase64 = null;
  ocrState.currentOcrResult = null;
  ocrState.isAnalyzing = false;

  const previewWrap = document.getElementById('ocr-preview-container');
  if (previewWrap) previewWrap.style.display = 'none';

  const loadingState = document.getElementById('ocr-loading-state');
  if (loadingState) loadingState.style.display = 'none';

  const resultCard = document.getElementById('ocr-result-card');
  if (resultCard) resultCard.style.display = 'none';

  const actionsCapture = document.getElementById('ocr-actions-capture');
  if (actionsCapture) actionsCapture.style.display = 'flex';

  const actionsConfirm = document.getElementById('ocr-actions-confirm');
  if (actionsConfirm) actionsConfirm.style.display = 'none';

  const viewport = document.getElementById('ocr-camera-viewport');
  if (viewport) viewport.style.display = 'flex';

  await startOcrCamera();
}

// Gửi ảnh đến API AI OCR Backend
async function sendOcrRequest(base64Image) {
  if (ocrState.isAnalyzing) return;
  ocrState.isAnalyzing = true;

  const loadingState = document.getElementById('ocr-loading-state');
  if (loadingState) loadingState.style.display = 'flex';

  const loadingModelText = document.getElementById('ocr-loading-model-text');
  if (loadingModelText) {
    const name = ocrState.modelShortName || (ocrState.activeModel ? ocrState.activeModel.split('/').pop() : 'Gemini / Claude');
    loadingModelText.textContent = `Model ${name} qua OmniRoute...`;
  }

  const resultCard = document.getElementById('ocr-result-card');
  if (resultCard) resultCard.style.display = 'none';

  const actionsCapture = document.getElementById('ocr-actions-capture');
  if (actionsCapture) actionsCapture.style.display = 'none';

  const actionsConfirm = document.getElementById('ocr-actions-confirm');
  if (actionsConfirm) actionsConfirm.style.display = 'none';

  try {
    const res = await fetch('/api/ocr-meter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: base64Image,
        room_id: ocrState.currentRoomId,
        old_reading: ocrState.currentOldReading,
        room_code: ocrState.currentRoomCode
      })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Lỗi khi gọi AI nhận diện công tơ');
    }

    renderOcrResult(data);
  } catch (err) {
    console.error('OCR Error:', err);
    showToast(escapeHtml(err.message) || 'Không thể nhận diện ảnh', 'error');

    // Mở lại các nút điều khiển để chụp lại
    if (actionsConfirm) actionsConfirm.style.display = 'flex';
  } finally {
    ocrState.isAnalyzing = false;
    if (loadingState) loadingState.style.display = 'none';
  }
}

// Hiển thị kết quả AI OCR lên giao diện
function renderOcrResult(data) {
  ocrState.currentOcrResult = data;

  const resultCard = document.getElementById('ocr-result-card');
  if (resultCard) resultCard.style.display = 'block';

  const actionsConfirm = document.getElementById('ocr-actions-confirm');
  if (actionsConfirm) actionsConfirm.style.display = 'flex';

  // Hiển thị độ tin cậy và model đã xử lý
  const confEl = document.getElementById('ocr-result-confidence');
  if (confEl) {
    const confVal = (data.confidence !== undefined) ? Math.round(data.confidence * 100) : 95;
    confEl.textContent = `Độ tin cậy: ${confVal}%`;
  }

  const modelUsed = data.details?.model_used || ocrState.activeModel || '';
  const resultModelBadge = document.getElementById('ocr-result-model-badge');
  if (resultModelBadge) {
    if (modelUsed) {
      let shortName = modelUsed.split('/').pop();
      if (modelUsed.includes('gemini')) shortName = 'Gemini 3.7';
      else if (modelUsed.includes('claude') || modelUsed.includes('sonnet')) shortName = 'Claude Sonnet 4.6';
      resultModelBadge.textContent = `⚡ ${shortName}`;
      resultModelBadge.title = `Model thực thi: ${modelUsed}`;
      resultModelBadge.style.display = 'inline-block';
    } else {
      resultModelBadge.style.display = 'none';
    }
  }

  // Tách và hiển thị 6 ô số (5 đen + 1 đỏ)
  let raw = data.raw_digits || '';
  if (!raw || raw.length < 6) {
    const rdStr = String(data.reading || 0).padStart(5, '0');
    const decStr = (data.decimal_reading !== undefined) ? String(data.decimal_reading) : '';
    const lastDec = decStr.includes('.') ? decStr.split('.')[1][0] || '0' : '0';
    raw = rdStr + lastDec;
  }

  for (let i = 0; i <= 5; i++) {
    const digitEl = document.getElementById(`ocr-digit-${i}`);
    if (digitEl) {
      digitEl.textContent = raw[i] || '-';
    }
  }

  // Điền vào ô input xác nhận
  const inputFinal = document.getElementById('ocr-input-final-reading');
  if (inputFinal) {
    inputFinal.value = data.reading;
  }

  // Hiển thị thông báo Odometer Rollover nếu có
  const rolloverBox = document.getElementById('ocr-rollover-box');
  const rolloverText = document.getElementById('ocr-rollover-text');
  if (rolloverBox && rolloverText) {
    if (data.rollover_detected || (data.details && data.details.rollover_explanation)) {
      rolloverText.textContent = (data.details && data.details.rollover_explanation)
        ? data.details.rollover_explanation
        : 'Phát hiện bánh xe số đang quay lơ lửng — AI đã đối chiếu số đỏ để chọn số chính xác!';
      rolloverBox.style.display = 'flex';
    } else {
      rolloverBox.style.display = 'none';
    }
  }

  // Cảnh báo nếu số mới < số cũ
  const warningBox = document.getElementById('ocr-warning-box');
  const warningText = document.getElementById('ocr-warning-text');
  if (warningBox && warningText) {
    if (data.warning || (parseFloat(data.reading) < ocrState.currentOldReading)) {
      warningText.textContent = data.warning || `Chỉ số mới (${data.reading}) nhỏ hơn chỉ số cũ (${ocrState.currentOldReading}). Vui lòng kiểm tra lại!`;
      warningBox.style.display = 'flex';
    } else {
      warningBox.style.display = 'none';
    }
  }
}

// Áp dụng số điện vào bảng nhưng không lưu ngay (chỉ điền)
function handleOcrApplyOnly() {
  const inputFinal = document.getElementById('ocr-input-final-reading');
  const finalVal = inputFinal ? parseFloat(inputFinal.value) : NaN;

  if (isNaN(finalVal) || finalVal < 0) {
    showToast('Vui lòng kiểm tra lại chỉ số điện hợp lệ', 'warning');
    return;
  }

  const tr = document.querySelector(`#bulk-elec-tbody tr[data-room-id="${ocrState.currentRoomId}"]`);
  if (tr) {
    const newInput = tr.querySelector('.bulk-new-reading');
    if (newInput) {
      newInput.value = finalVal;
      onBulkInputChange(newInput, ocrState.currentRoomId);
      newInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  showToast(`Đã điền chỉ số ${finalVal} kWh cho phòng ${ocrState.currentRoomCode}`, 'success');
  closeOcrCameraModal();
}

// Lưu số điện của phòng hiện tại và tự động chuyển sang phòng tiếp theo
async function handleOcrSaveAndNext() {
  const inputFinal = document.getElementById('ocr-input-final-reading');
  const finalVal = inputFinal ? parseFloat(inputFinal.value) : NaN;

  if (isNaN(finalVal) || finalVal < 0) {
    showToast('Vui lòng kiểm tra lại chỉ số điện hợp lệ', 'warning');
    return;
  }

  if (finalVal < ocrState.currentOldReading) {
    const confirmProceed = confirm(`Chỉ số mới (${finalVal}) nhỏ hơn chỉ số cũ (${ocrState.currentOldReading}). Bạn có chắc chắn muốn lưu?`);
    if (!confirmProceed) return;
  }

  const tr = document.querySelector(`#bulk-elec-tbody tr[data-room-id="${ocrState.currentRoomId}"]`);
  if (tr) {
    const newInput = tr.querySelector('.bulk-new-reading');
    if (newInput) {
      newInput.value = finalVal;
      onBulkInputChange(newInput, ocrState.currentRoomId);
    }
  }

  // Lưu vào database
  await saveSingleRoomReading(ocrState.currentRoomId, ocrState.currentRoomCode);

  // Tự động tìm phòng kế tiếp
  moveToNextOcrRoom();
}

// Tự động chuyển sang phòng tiếp theo trong bảng nhập hàng loạt
function moveToNextOcrRoom() {
  const allRows = Array.from(document.querySelectorAll('#bulk-elec-tbody tr[data-room-id]'));
  if (!allRows || allRows.length === 0) {
    closeOcrCameraModal();
    return;
  }

  const currentIdx = allRows.findIndex(r => r.getAttribute('data-room-id') === String(ocrState.currentRoomId));

  // Tìm phòng kế tiếp chưa nhập hoặc phòng tiếp theo trong danh sách (không phải phòng trống)
  let nextRow = null;
  for (let i = currentIdx + 1; i < allRows.length; i++) {
    const r = allRows[i];
    const isVacant = r.querySelector('.bulk-new-reading')?.disabled;
    if (!isVacant) {
      nextRow = r;
      break;
    }
  }

  // Nếu không tìm thấy ở phía sau, tìm từ đầu danh sách các phòng chưa lưu
  if (!nextRow) {
    for (let i = 0; i < currentIdx; i++) {
      const r = allRows[i];
      const isVacant = r.querySelector('.bulk-new-reading')?.disabled;
      const isDone = r.classList.contains('bulk-row-done');
      if (!isVacant && !isDone) {
        nextRow = r;
        break;
      }
    }
  }

  if (nextRow) {
    const nextRoomId = parseInt(nextRow.getAttribute('data-room-id'));
    const roomCodeBadge = nextRow.querySelector('.bulk-room-badge');
    const nextRoomCode = roomCodeBadge ? roomCodeBadge.textContent.trim() : `P${nextRoomId}`;
    const oldInput = nextRow.querySelector('.bulk-old-reading');
    const nextOldReading = parseFloat(oldInput?.value) || 0;

    showToast(`📸 Tiếp tục chụp công tơ: Phòng ${nextRoomCode}`, 'info');

    // Mở tiếp phòng mới trên modal hiện tại
    openOcrCameraModal(nextRoomId, nextRoomCode, nextOldReading);
  } else {
    showToast('🎉 Đã hoàn thành ghi số điện cho tất cả các phòng!', 'success');
    closeOcrCameraModal();
  }
}

// Đóng modal Camera AI OCR
function closeOcrCameraModal() {
  stopOcrCamera();
  const modal = document.getElementById('modal-ocr-camera');
  if (modal) {
    modal.classList.remove('active');
    modal.style.display = 'none';
  }
}

// Kiểm tra trạng thái máy chủ AI OCR trên điện thoại Samsung (có hỗ trợ probe token chủ động)
async function checkAiOcrStatus(showToastOnManual = false, probe = true) {
  if (document.body.classList.contains('ai-off')) return; // AI đang tạm tắt (xem <body> trong index.html)
  const badge = document.getElementById('ai-ocr-status-badge');
  const textEl = document.getElementById('ai-ocr-status-text');
  if (!badge) return;

  badge.className = 'ai-status-badge checking';
  if (textEl) textEl.textContent = 'AI: Đang kiểm tra...';

  try {
    const probeParam = probe ? '?probe=true' : '';
    const res = await fetch(`/api/ocr-meter/status${probeParam}`);
    const data = await res.json();

    if (data.connected) {
      badge.className = 'ai-status-badge online';
      const activeModel = data.info?.active_model || '';
      let modelShortName = '';
      if (activeModel.includes('gemini')) {
        modelShortName = 'Gemini Flash';
      } else if (activeModel.includes('claude') || activeModel.includes('sonnet')) {
        modelShortName = 'Claude Sonnet 4.6';
      }

      ocrState.activeModel = activeModel;
      ocrState.modelShortName = modelShortName;

      const label = modelShortName ? `AI OCR: 🟢 ${modelShortName}` : 'AI OCR: Online 🟢';
      if (textEl) textEl.textContent = label;
      badge.title = `Máy chủ AI trên điện thoại đã kết nối [Model: ${activeModel || 'Sẵn sàng'}] - Bấm để kiểm tra lại`;
      if (showToastOnManual) {
        showToast(`🟢 AI OCR đang sẵn sàng! Model: ${modelShortName || activeModel}`, 'success');
      }
    } else {
      badge.className = 'ai-status-badge offline';
      if (textEl) textEl.textContent = 'AI OCR: Offline 🔴';
      badge.title = `${data.message || 'Chưa kết nối máy chủ AI trên điện thoại'} - Bấm để kiểm tra lại`;
      if (showToastOnManual) {
        showToast(data.message || 'Chưa thể kết nối tới máy chủ AI trên điện thoại', 'warning');
      }
    }
  } catch (err) {
    badge.className = 'ai-status-badge offline';
    if (textEl) textEl.textContent = 'AI OCR: Offline 🔴';
    badge.title = 'Lỗi kết nối tới máy chủ (Bấm để kiểm tra lại)';
    if (showToastOnManual) {
      showToast('Lỗi kiểm tra kết nối AI', 'error');
    }
  }
}

// Expose toàn bộ các hàm ra window scope
window.checkAiOcrStatus = checkAiOcrStatus;
window.openOcrCameraModal = openOcrCameraModal;
window.closeOcrCameraModal = closeOcrCameraModal;
window.startOcrCamera = startOcrCamera;
window.stopOcrCamera = stopOcrCamera;
window.switchOcrCamera = switchOcrCamera;
window.toggleOcrTorch = toggleOcrTorch;
window.toggleOcrZoom = toggleOcrZoom;
window.applyOcrZoom = applyOcrZoom;
window.handleOcrFileFallback = handleOcrFileFallback;
window.captureOcrPhoto = captureOcrPhoto;
window.retakeOcrPhoto = retakeOcrPhoto;
window.sendOcrRequest = sendOcrRequest;
window.renderOcrResult = renderOcrResult;
window.handleOcrApplyOnly = handleOcrApplyOnly;
window.handleOcrSaveAndNext = handleOcrSaveAndNext;
window.moveToNextOcrRoom = moveToNextOcrRoom;

