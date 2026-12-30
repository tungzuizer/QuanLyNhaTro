// Xác thực phía server: mật khẩu lấy từ biến môi trường, phiên đăng nhập là cookie httpOnly có chữ ký HMAC.
const crypto = require('crypto');

const { APP_PASSWORD, SESSION_SECRET, AI_TUNNEL_SECRET } = process.env;
if (!APP_PASSWORD || !SESSION_SECRET) {
  throw new Error('Thiếu biến môi trường APP_PASSWORD hoặc SESSION_SECRET (xem file .env.example).');
}

const COOKIE_NAME = 'liso_session';
const COOKIE_PATTERN = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=(\\d+)\\.([\\w-]+)`);
const SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 ngày
const MAX_FAILS = 10; // số lần nhập sai tối đa mỗi IP trong FAIL_WINDOW_MS
const FAIL_WINDOW_MS = 15 * 60 * 1000;

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

// Khóa ký có cả mật khẩu: đổi APP_PASSWORD là mọi phiên đăng nhập cũ hết hiệu lực
const sign = (expires) =>
  crypto.createHmac('sha256', `${SESSION_SECRET}\n${APP_PASSWORD}`).update(expires).digest('base64url');

function hasValidSession(req) {
  const match = (req.headers.cookie || '').match(COOKIE_PATTERN);
  if (!match) return false;
  const [, expires, signature] = match;
  return safeEqual(signature, sign(expires)) && Number(expires) > Date.now();
}

const failedLogins = new Map(); // ip -> { count, resetAt }

function login(req, res) {
  const now = Date.now();
  for (const [ip, entry] of failedLogins) {
    if (entry.resetAt <= now) failedLogins.delete(ip);
  }

  const entry = failedLogins.get(req.ip) || { count: 0, resetAt: now + FAIL_WINDOW_MS };
  if (entry.count >= MAX_FAILS) {
    return res.status(429).json({ error: 'Nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút!' });
  }

  if (!safeEqual(req.body?.password ?? '', APP_PASSWORD)) {
    entry.count++;
    failedLogins.set(req.ip, entry);
    return res.status(401).json({ error: 'Mật khẩu không chính xác!' });
  }

  failedLogins.delete(req.ip);
  const expires = String(now + SESSION_MS);
  res.cookie(COOKIE_NAME, `${expires}.${sign(expires)}`, {
    httpOnly: true,
    secure: req.secure, // HTTPS trên Render; http://localhost vẫn đăng nhập được
    sameSite: 'strict',
    maxAge: SESSION_MS
  });
  res.json({ success: true });
}

// Gắn vào '/api': chặn mọi route khai báo sau nó khi chưa đăng nhập
function requireAuth(req, res, next) {
  // Script Termux không có phiên đăng nhập, dùng secret riêng. Chưa đặt AI_TUNNEL_SECRET thì route này luôn bị chặn.
  if (req.method === 'POST' && req.path === '/settings/ai-tunnel-url') {
    if (AI_TUNNEL_SECRET && safeEqual(req.get('X-Tunnel-Secret') || '', AI_TUNNEL_SECRET)) return next();
    return res.status(401).json({ error: 'Thiếu hoặc sai X-Tunnel-Secret' });
  }

  if (hasValidSession(req)) return next();
  res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn. Vui lòng tải lại trang để đăng nhập!' });
}

module.exports = { login, requireAuth };
