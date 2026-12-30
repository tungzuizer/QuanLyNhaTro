// Xác thực phía server: mật khẩu (biến môi trường) + mã 6 số gửi qua email khi đăng nhập trên thiết bị mới.
// Mỗi thiết bị được cho phép là một dòng trong bảng login_devices, thu hồi được trong Cài đặt.
const crypto = require('crypto');

const COOKIE_NAME = 'liso_session';
const COOKIE_PATTERN = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([\\w-]{43})(?:;|$)`);
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const SESSION_MS = 30 * DAY; // không dùng quá 30 ngày thì phải xác nhận lại
const CACHE_MS = MINUTE; // đỡ phải hỏi database ở mỗi request
const WINDOW_MS = 15 * MINUTE;
const MAX_FAILS = 10; // số lần nhập sai mật khẩu mỗi IP trong 15 phút
const MAX_CODES = 10; // tổng số email mã xác nhận trong 15 phút, tránh bị làm ngập hộp thư
const CODE_MS = 10 * MINUTE;
const MAX_CODE_TRIES = 5;

function describeDevice(userAgent = '') {
  const pick = pairs => (pairs.find(([pattern]) => pattern.test(userAgent)) || [])[1];
  const os = pick([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X/, 'Mac'], [/Linux/, 'Linux']]);
  const browser = pick([[/Zalo/i, 'Zalo'], [/Edg/, 'Edge'], [/OPR/, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  return [browser, os].filter(Boolean).join(' trên ') || 'Thiết bị không rõ';
}

// sendCode({ code, device, ip }) gửi mã tới các email nhận thông báo, trả về danh sách email đã gửi
module.exports = function createAuth({ db, sendCode }) {
  const { APP_PASSWORD, SESSION_SECRET, AI_TUNNEL_SECRET } = process.env;
  // Lối thoát khi hỏng email: đặt LOGIN_EMAIL_CODE=off trên Render để tạm đăng nhập chỉ bằng mật khẩu
  const emailCodeEnabled = process.env.LOGIN_EMAIL_CODE !== 'off';

  // Có cả mật khẩu trong khóa: đổi APP_PASSWORD hoặc SESSION_SECRET là mọi thiết bị phải xác nhận lại
  const hmac = value => crypto.createHmac('sha256', `${SESSION_SECRET}\n${APP_PASSWORD}`).update(String(value)).digest('hex');
  const safeEqual = (a, b) => crypto.timingSafeEqual(Buffer.from(hmac(a)), Buffer.from(hmac(b)));

  const failedLogins = new Map(); // ip -> { count, resetAt }
  const challenges = new Map(); // id -> { codeHash, tries, expires }
  const cache = new Map(); // token_hash -> { device, checkedAt }
  let sentCodes = [];

  const setCookie = (req, res, token) => res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: req.secure, // HTTPS trên Render; http://localhost vẫn đăng nhập được
    sameSite: 'strict',
    maxAge: SESSION_MS
  });

  async function trustDevice(req, res) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    await db.prepare('DELETE FROM login_devices WHERE last_seen < ?').run(now - SESSION_MS);
    await db.prepare('INSERT INTO login_devices (token_hash, name, ip, created_at, last_seen) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .run(hmac(token), describeDevice(req.get('User-Agent')), req.ip, now, now);
    setCookie(req, res, token);
    res.json({ success: true });
  }

  async function login(req, res) {
    const now = Date.now();
    for (const [ip, entry] of failedLogins) if (entry.resetAt <= now) failedLogins.delete(ip);
    for (const [id, entry] of challenges) if (entry.expires <= now) challenges.delete(id);

    const entry = failedLogins.get(req.ip) || { count: 0, resetAt: now + WINDOW_MS };
    if (entry.count >= MAX_FAILS) {
      return res.status(429).json({ error: 'Nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút!' });
    }
    if (!safeEqual(req.body?.password ?? '', APP_PASSWORD)) {
      entry.count++;
      failedLogins.set(req.ip, entry);
      return res.status(401).json({ error: 'Mật khẩu không chính xác!' });
    }

    try {
      if (!emailCodeEnabled) return await trustDevice(req, res);

      sentCodes = sentCodes.filter(time => time > now - WINDOW_MS);
      if (sentCodes.length >= MAX_CODES) {
        return res.status(429).json({ error: 'Đã gửi quá nhiều mã. Vui lòng thử lại sau 15 phút!' });
      }
      sentCodes.push(now);

      const code = String(crypto.randomInt(1000000)).padStart(6, '0');
      const emails = await sendCode({ code, device: describeDevice(req.get('User-Agent')), ip: req.ip });
      const challenge = crypto.randomBytes(16).toString('hex');
      challenges.set(challenge, { codeHash: hmac(code), tries: 0, expires: Date.now() + CODE_MS });
      res.json({
        needCode: true,
        challenge,
        sentTo: emails.map(email => email.replace(/^(.{2})[^@]*/, '$1***')).join(', ')
      });
    } catch (err) {
      console.error('❌ Lỗi đăng nhập thiết bị mới:', err.message);
      res.status(500).json({ error: 'Không gửi được mã xác nhận qua email. Kiểm tra EMAIL_WEBHOOK_URL trên Render.' });
    }
  }

  async function verify(req, res) {
    const id = String(req.body?.challenge ?? '');
    const entry = challenges.get(id);
    if (!entry || entry.expires <= Date.now()) {
      challenges.delete(id);
      return res.status(410).json({ error: 'Mã đã hết hạn. Vui lòng nhập lại mật khẩu để nhận mã mới!' });
    }
    if (!safeEqual(hmac(String(req.body?.code ?? '').trim()), entry.codeHash)) {
      if (++entry.tries >= MAX_CODE_TRIES) {
        challenges.delete(id);
        return res.status(410).json({ error: 'Nhập sai mã quá nhiều lần. Vui lòng nhập lại mật khẩu để nhận mã mới!' });
      }
      return res.status(401).json({ error: 'Mã xác nhận không đúng!' });
    }
    challenges.delete(id); // mã chỉ dùng được một lần
    try {
      await trustDevice(req, res);
    } catch (err) {
      console.error('❌ Lỗi lưu thiết bị:', err.message);
      res.status(500).json({ error: 'Lỗi hệ thống khi lưu thiết bị. Vui lòng thử lại!' });
    }
  }

  async function findDevice(req, res) {
    const token = ((req.headers.cookie || '').match(COOKIE_PATTERN) || [])[1];
    if (!token) return null;
    const tokenHash = hmac(token);
    const now = Date.now();

    const cached = cache.get(tokenHash);
    if (cached && now - cached.checkedAt < CACHE_MS) return cached.device;
    cache.delete(tokenHash);

    const device = await db.prepare('SELECT id, last_seen FROM login_devices WHERE token_hash = ?').get(tokenHash);
    if (!device || Number(device.last_seen) < now - SESSION_MS) return null;
    if (now - Number(device.last_seen) > DAY) {
      await db.prepare('UPDATE login_devices SET last_seen = ?, ip = ? WHERE id = ?').run(now, req.ip, device.id);
      setCookie(req, res, token); // còn dùng thì gia hạn thêm
    }
    cache.set(tokenHash, { device, checkedAt: now });
    return device;
  }

  // Gắn vào '/api': chặn mọi route khai báo sau nó khi chưa đăng nhập
  async function requireAuth(req, res, next) {
    // Script Termux không có phiên đăng nhập, dùng secret riêng. Chưa đặt AI_TUNNEL_SECRET thì route này luôn bị chặn.
    if (req.method === 'POST' && req.path === '/settings/ai-tunnel-url') {
      if (AI_TUNNEL_SECRET && safeEqual(req.get('X-Tunnel-Secret') || '', AI_TUNNEL_SECRET)) return next();
      return res.status(401).json({ error: 'Thiếu hoặc sai X-Tunnel-Secret' });
    }

    try {
      req.device = await findDevice(req, res);
    } catch (err) {
      console.error('❌ Lỗi kiểm tra phiên:', err.message);
      return res.status(500).json({ error: 'Lỗi hệ thống khi kiểm tra đăng nhập' });
    }
    if (req.device) return next();
    res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn. Vui lòng tải lại trang để đăng nhập!' });
  }

  async function listDevices(req, res) {
    try {
      const rows = await db.prepare('SELECT id, name, ip, created_at, last_seen FROM login_devices WHERE last_seen >= ? ORDER BY last_seen DESC')
        .all(Date.now() - SESSION_MS);
      res.json(rows.map(row => ({ ...row, current: row.id === req.device.id })));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }

  async function removeDevice(req, res) {
    try {
      await db.prepare('DELETE FROM login_devices WHERE id = ?').run(parseInt(req.params.id, 10) || 0);
      cache.clear(); // có hiệu lực ngay, không đợi cache hết hạn
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }

  return { login, verify, requireAuth, listDevices, removeDevice };
};
