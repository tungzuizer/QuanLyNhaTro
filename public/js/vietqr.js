// Tạo nội dung mã VietQR (chuẩn EMVCo / NAPAS 247) ngay trên máy, không gửi số tài khoản hay số tiền ra ngoài.

// Mã BIN lấy từ https://api.vietqr.io/v2/banks. Tên viết liền, không dấu, không có chữ "ngân hàng" / "TMCP".
const VIETQR_BANKS = {
  '970436': ['vietcombank', 'vcb', 'ngoaithuong', 'ngoaithuongvietnam'],
  '970415': ['vietinbank', 'icb', 'ctg', 'congthuong', 'congthuongvietnam'],
  '970418': ['bidv', 'dautuvaphattrien', 'dautuvaphattrienvietnam'],
  '970405': ['agribank', 'vba', 'nongnghiep', 'nongnghiepvaphattriennongthon', 'nongnghiepvaphattriennongthonvietnam'],
  '970407': ['techcombank', 'tcb', 'kythuong', 'kythuongvietnam'],
  '970422': ['mbbank', 'mb', 'quandoi'],
  '970416': ['acb', 'acbbank', 'achau'],
  '970432': ['vpbank', 'vpb', 'vietnamthinhvuong'],
  '970423': ['tpbank', 'tpb', 'tienphong'],
  '970403': ['sacombank', 'stb', 'saigonthuongtin'],
  '970437': ['hdbank', 'hdb', 'phattrienthanhphohochiminh'],
  '970441': ['vib', 'vibbank', 'quocte', 'quoctevietnam'],
  '970443': ['shb', 'shbbank', 'saigonhanoi'],
  '970431': ['eximbank', 'eib', 'xuatnhapkhau', 'xuatnhapkhauvietnam'],
  '970426': ['msb', 'msbbank', 'maritimebank', 'hanghai', 'hanghaivietnam'],
  '970448': ['ocb', 'ocbbank', 'phuongdong'],
  '970440': ['seabank', 'seab', 'dongnama'],
  '970449': ['lpbank', 'lpb', 'lienvietpostbank', 'locphat', 'locphatvietnam', 'buudienlienviet'],
  '970428': ['namabank', 'nab', 'nama'],
  '970409': ['bacabank', 'bab', 'baca'],
  '970425': ['abbank', 'abb', 'anbinh'],
  '970427': ['vietabank', 'vab', 'vieta'],
  '970433': ['vietbank', 'vietnamthuongtin'],
  '970452': ['kienlongbank', 'klb', 'kienlong'],
  '970412': ['pvcombank', 'pvcb', 'daichung', 'daichungvietnam'],
  '971133': ['pvcombankpay'],
  '970419': ['ncb', 'ncbbank', 'quocdan'],
  '970429': ['scb', 'scbbank', 'saigon'],
  '970454': ['bvbank', 'vietcapitalbank', 'vccb', 'banviet'],
  '970400': ['saigonbank', 'sgicb', 'saigoncongthuong'],
  '970438': ['baovietbank', 'baoviet'],
  '970430': ['pgbank', 'pgb', 'thinhvuongvaphattrien'],
  '970414': ['mbv', 'oceanbank'],
  '970444': ['vcbneo', 'vietcombankneo', 'cbbank'],
  '970424': ['shinhanbank', 'shinhan', 'shbvn'],
  '970457': ['woori', 'wooribank'],
  '970434': ['indovinabank', 'indovina', 'ivb'],
  '970446': ['coopbank', 'hoptacxa', 'hoptacxavietnam'],
  '422589': ['cimb', 'cimbbank'],
  '546034': ['cake', 'cakebyvpbank'],
  '546035': ['ubank', 'ubankbyvpbank'],
  '963388': ['timo', 'timobybanviet', 'timobybanvietbank']
};

const removeAccents = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

// Chỉ nhận khi khớp đúng tên. Không đoán gần đúng: đoán sai ngân hàng là tiền có thể đi nhầm nơi.
function findBankBin(bankName) {
  const name = removeAccents(bankName).toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^nganhang/, '').replace(/^(thuongmaicophan|tmcp)/, '');
  return Object.keys(VIETQR_BANKS).find(bin => VIETQR_BANKS[bin].includes(name)) || null;
}

function crc16(text) {
  let crc = 0xffff;
  for (const ch of text) {
    crc ^= ch.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const tlv = (id, value) => id + String(value.length).padStart(2, '0') + value;

// Trả về { payload, amount, info } hoặc { error } nếu thiếu / sai thông tin
function buildVietQR({ bankName, account, amount, info }) {
  const bin = findBankBin(bankName);
  if (!bin) return { error: `Chưa nhận ra ngân hàng "${bankName || ''}"` };

  const acc = String(account || '').replace(/[\s.-]/g, '');
  if (!/^[A-Za-z0-9]{4,19}$/.test(acc)) return { error: 'Số tài khoản không hợp lệ' };

  const vnd = Math.round(amount);
  if (!(vnd > 0)) return { error: 'Số tiền phải lớn hơn 0' };

  // Nội dung chuyển khoản: không dấu, không ký tự đặc biệt, tối đa 25 ký tự để ngân hàng nào cũng nhận
  const content = removeAccents(info).replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 25);

  const receiver = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', acc)) + tlv('02', 'QRIBFTTA');
  const body = tlv('00', '01') + tlv('01', '12') + tlv('38', receiver) + tlv('53', '704') + tlv('54', String(vnd))
    + tlv('58', 'VN') + (content ? tlv('62', tlv('08', content)) : '') + '6304';
  return { payload: body + crc16(body), amount: vnd, info: content };
}

if (typeof module !== 'undefined') module.exports = { findBankBin, buildVietQR, crc16 };
