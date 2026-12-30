# Phương Án Hệ Thống Chat AI Thuần Túy Dùng OmniRoute API Trên Điện Thoại

Tài liệu này mô tả thiết kế hoàn chỉnh để chuyển đổi / tái sử dụng kiến trúc **OmniRoute trên điện thoại (Termux) + Cloudflare Quick Tunnel** từ luồng xử lý ảnh OCR hiện tại sang **hệ thống chỉ có Chat với AI** (không còn camera, cắt ảnh WYSIWYG hay Pillow).

---

## 1. Mục Tiêu & Những Gì Thay Đổi So Với Bản OCR Ảnh

| Nhóm thành phần | Bản OCR Ảnh hiện tại | Bản Chỉ Chat AI (Phương án mới) |
| :--- | :--- | :--- |
| **Frontend (`public/`)** | Modal camera WebRTC, zoom lai, flash, `<canvas>` crop 800px, bảng điện | Giao diện Chat (khung hội thoại, Markdown, lịch sử chat, chọn/hiển thị model, Streaming chữ chạy từng từ) |
| **Tiền xử lý dữ liệu** | Crop ảnh + Pillow (`exif_transpose`, `RGB`, `Lanczos 800px`, nén JPEG) | Quản lý mảng `messages[]` hội thoại, `system_prompt`, cắt trượt ngữ cảnh (**Sliding Window**) |
| **Backend trên ĐT (`Termux`)** | `omniroute` (20128) + `uvicorn main:app` (8000) + `cloudflared` | **Phương án A**: giữ FastAPI (bỏ Pillow) / **Phương án B**: bỏ luôn Python, chạy thẳng `omniroute` + `cloudflared` |
| **Proxy trung gian (`server.js`)** | `/api/ocr-meter`, `/api/ocr-meter/status`, `/api/settings/ai-tunnel-url` | `/api/chat` (hỗ trợ SSE stream), `/api/chat/status`, `/api/settings/ai-tunnel-url` (có secret) |
| **Cơ chế lõi giữ nguyên** | **Proactive Health Probe (cache 90s)**, **Auto-Fallback** (`Gemini` → `Claude`), **Watchdog 60s**, đồng bộ Quick Tunnel URL | **Giữ nguyên 100% logic này** và tối ưu thêm cho Streaming & bảo mật |

---

## 2. So Sánh 2 Mô Hình Kiến Trúc Kết Nối

### 2.1. Phương án A — Giữ FastAPI Chat Bridge trên điện thoại
```text
[Web Chat UI] ──► [Node.js Proxy (server.js)] ──► [Cloudflare Tunnel] ──► [FastAPI (ĐT:8000)] ──► [OmniRoute (ĐT:20128)]
```
- **Cách hoạt động**: FastAPI trên Termux bỏ toàn bộ `Pillow`, `python-multipart` và `/ocr-meter`; thay bằng endpoint `/chat` làm cầu nối tới OmniRoute cục bộ.
- **Ưu điểm**:
  - Giữ nguyên cấu trúc Python (`probe_model_health`, `MODEL_HEALTH`, `CURRENT_ACTIVE_MODEL`) đã quen thuộc.
  - FastAPI đóng vai trò lớp chắn trước OmniRoute (dễ kiểm soát CORS, giới hạn token, log lỗi).
- **Nhược điểm**: Điện thoại vẫn phải chạy 3 tiến trình (`omniroute` + `uvicorn` + `cloudflared`).

### 2.2. Phương án B — Tối giản điện thoại tối đa (Bỏ hoàn toàn Python/FastAPI)
```text
[Web Chat UI] ──► [Node.js Proxy + Probe/Fallback (server.js)] ──► [Cloudflare Tunnel] ──► [OmniRoute (ĐT:20128)]
```
- **Cách hoạt động**:
  - Điện thoại Samsung **chỉ chạy 2 tiến trình nền**: `omniroute` (cổng `20128`) và `cloudflared tunnel --url http://127.0.0.1:20128` + script đồng bộ URL.
  - Toàn bộ logic **Proactive Probe (cache 90s)**, **Auto-Fallback model**, **gắn `OMNIROUTE_API_KEY`**, và **stream SSE** chuyển lên `server.js` (Node.js trên Render).
- **Ưu điểm**:
  - Điện thoại nhẹ hơn hẳn (không cần cài Python, `pip`, không tốn RAM chạy `uvicorn`).
  - Ít điểm hỏng hóc giữa các tiến trình trên Termux.
- **Lưu ý bảo mật bắt buộc**: Vì `cloudflared` trỏ thẳng vào cổng `20128`, phải đảm bảo OmniRoute có bật kiểm tra `Authorization: Bearer <OMNIROUTE_API_KEY>` (nếu OmniRoute để mở không cần key thì nên chọn **Phương án A** hoặc đặt proxy nhỏ xác thực key).

### 2.3. Sơ đồ tuần tự hoạt động (Pha Probe + Pha Chat Streaming)

```mermaid
sequenceDiagram
    autonumber
    participant UI as "Web Chat UI"
    participant Proxy as "Node.js Server (server.js)"
    participant Tunnel as "Cloudflare Quick Tunnel"
    participant Gateway as "FastAPI (A) / Node Logic (B)"
    participant Omni as "OmniRoute (ĐT:20128)"

    Note over Tunnel,Proxy: "Khởi động trên Termux (start_termux.sh)"
    Tunnel->>Proxy: "POST /api/settings/ai-tunnel-url (+ X-Tunnel-Secret)"

    Note over UI,Omni: "Pha 1: Kiểm tra sẵn sàng khi mở giao diện Chat"
    UI->>Proxy: "GET /api/chat/status?probe=true"
    Proxy->>Omni: "GET /v1/models + ping max_tokens=1 (cache 90s)"
    Omni-->>Proxy: "Model sẵn sàng (Gemini 3.7 hoặc Claude Sonnet 4.6)"
    Proxy-->>UI: "{ connected: true, active_model }"

    Note over UI,Omni: "Pha 2: Gửi tin nhắn & Stream phản hồi"
    UI->>Proxy: "POST /api/chat { messages[], stream: true }"
    Proxy->>Gateway: "Sliding Window (N tin gần nhất) + System Prompt"
    Gateway->>Omni: "POST /v1/chat/completions (stream: true, model: active)"
    alt "Primary lỗi / hết quota trước chunk đầu"
        Omni-->>Gateway: "HTTP 4xx/5xx"
        Gateway->>Omni: "Auto-Fallback sang FALLBACK_MODEL"
    end
    loop "Streaming từng token (SSE)"
        Omni-->>Gateway: "data: delta.content"
        Gateway-->>UI: "SSE chunk -> hiển thị mượt trên khung chat"
    end
```

---

## 3. Hai Hình Thức Sản Phẩm Chat Có Thể Chọn

### Hướng 1 — App Chat AI Độc Lập ("Mini ChatGPT Cá Nhân")
Phù hợp nếu bạn muốn tách riêng thành một công cụ chat AI miễn phí dùng OmniRoute trên điện thoại:
- **Giao diện tối giản 1 màn hình**:
  - Thanh trạng thái kết nối ĐT (`🟢 Gemini 3.7` / `🟢 Claude Sonnet 4.6` / `🔴 Offline`) ở header.
  - Danh sách hội thoại (lưu ở `localStorage` phía trình duyệt để không phụ thuộc schema DB, hoặc lưu PostgreSQL nếu muốn đồng bộ nhiều máy).
  - Khung chat hỗ trợ render Markdown, code block có nút Copy, nút `Dừng sinh câu trả lời` (`AbortController`) và nút `Tạo cuộc trò chuyện mới`.
  - Ô chọn nhanh System Prompt / Chế độ (Ví dụ: *Trợ lý tổng hợp*, *Lập trình viên*, *Dịch thuật*).

### Hướng 2 — Tích Hợp Nâng Cấp "Trợ Lý LISO" Hiện Tại (`assistant.js`)
Phù hợp nếu bạn muốn giữ nguyên web Quản Lý Nhà Trọ và nâng cấp khung chat nổi `#liso-assistant-widget` (`public/index.html`, `public/js/app.js`):
- **Bộ định tuyến Hybrid (2 tầng)**:
  1. **Tầng lệnh nhanh (0ms, 0 token)**: Tin nhắn khớp `/help`, `/phong`, `/dien`, `/dien15`, `/dien30`, `/sodien`, `/chuathu`, `/baocao`, `/tienphong` hoặc cú pháp nhập điện `A101: 2500` → chạy thẳng hàm SQL trong `assistant.js` như hiện tại.
  2. **Tầng AI Chat (OmniRoute)**: Mọi câu hỏi tự nhiên không khớp các lệnh trên → chuyển qua OmniRoute trên điện thoại (có thể đính kèm một bản tóm tắt số liệu phòng/điện hiện tại vào `system_prompt` nếu muốn AI trả lời được câu hỏi về nhà trọ).

---

## 4. Đặc Tả 5 Thuật Toán Cốt Lõi Cho Bản Chat AI

### 4.1. Thuật toán 1: Proactive Health Probe & Cache 90 giây
Kế thừa trực tiếp từ `probe_model_health()` và `health_check()` trong `ocr-backend/main.py`:

```text
BIẾN TOÀN CỤC:
  PRIMARY_MODEL = "antigravity/gemini-3.7-flash-high"
  FALLBACK_MODEL = "antigravity/claude-sonnet-4-6"
  CURRENT_ACTIVE_MODEL = PRIMARY_MODEL
  PROBE_CACHE_TTL = 90  // giây
  MODEL_HEALTH = { model -> { available, last_tested, status, error } }

HÀM probeModelHealth(modelName, forceCheck = false):
  info = MODEL_HEALTH[modelName]
  NẾU KHÔNG forceCheck VÀ (now - info.last_tested < PROBE_CACHE_TTL):
    TRẢ VỀ info.available

  GỬI POST tới OmniRoute /v1/chat/completions (timeout = 4s):
    { model: modelName, max_tokens: 1, messages: [{ role: "user", content: "1" }] }

  info.last_tested = now
  NẾU HTTP == 200:
    info.available = true; info.status = "ready"; info.error = null
    TRẢ VỀ true
  NGƯỢC LẠI:
    info.available = false; info.status = "http_" + status; info.error = body[:200]
    TRẢ VỀ false

HÀM getStatus(probe = false):
  ping GET /v1/models (timeout = 3s) -> omniroute_status
  NẾU probe == true:
    NẾU probeModelHealth(PRIMARY_MODEL) == true:
      CURRENT_ACTIVE_MODEL = PRIMARY_MODEL
    NGƯỢC LẠI NẾU probeModelHealth(FALLBACK_MODEL) == true:
      CURRENT_ACTIVE_MODEL = FALLBACK_MODEL
  TRẢ VỀ { connected, active_model: CURRENT_ACTIVE_MODEL, model_health, omniroute_status }
```

### 4.2. Thuật toán 2: Quản lý Ngữ cảnh Hội thoại (Sliding Window)
Để tránh payload quá nặng khi truyền qua mạng điện thoại + Quick Tunnel và giữ tốc độ phản hồi nhanh:

```text
HÀM buildChatMessages(rawHistory, systemPrompt, maxTurns = 12, maxChars = 16000):
  1. Lọc các tin nhắn hợp lệ có role thuộc {"user", "assistant"} và content không rỗng.
  2. Lấy tối đa maxTurns tin nhắn cuối cùng: sliced = validMessages.slice(-maxTurns)
  3. Cắt bớt từ đầu nếu tổng ký tự vượt ngưỡng maxChars (luôn giữ ít nhất tin nhắn user mới nhất).
  4. Nếu có systemPrompt:
       Đặt { role: "system", content: systemPrompt } vào đầu mảng.
  5. Trả về mảng messages chuẩn OpenAI format.
```

### 4.3. Thuật toán 3: Streaming SSE & Auto-Fallback trước First-Token
Điểm khác biệt kỹ thuật quan trọng nhất giữa **OCR (trả JSON 1 lần)** và **Chat (Streaming SSE)** là xử lý lỗi giữa chừng:

```text
HÀM streamChatWithFallback(messages, preferredModel, temperature = 0.7):
  candidateModels = unique([preferredModel || CURRENT_ACTIVE_MODEL, PRIMARY_MODEL, FALLBACK_MODEL])

  FOR idx, model IN candidateModels:
    firstTokenSent = false
    GỬI POST tới OmniRoute /v1/chat/completions (timeout mở kết nối / đợi header = 18s):
      { model, temperature, stream: true, messages }

    NẾU lỗi kết nối HOẶC HTTP != 200 (trước khi có token đầu tiên):
      Đánh dấu MODEL_HEALTH[model].available = false
      NẾU idx + 1 < candidateModels.length:
        CURRENT_ACTIVE_MODEL = candidateModels[idx + 1]
        CONTINUE (thử ngay model dự phòng)
      NGƯỢC LẠI:
        Gửi sự kiện SSE lỗi & đóng stream.

    ĐỌC luồng SSE từng dòng từ OmniRoute:
      MỖI chunk hợp lệ có delta.content:
        firstTokenSent = true
        Ghi nhận CURRENT_ACTIVE_MODEL = model, MODEL_HEALTH[model].available = true
        Đẩy thẳng chunk SSE về trình duyệt

    NẾU đứt kết nối GIỮA CHỪNG sau khi firstTokenSent == true:
      KHÔNG fallback (tránh nối ghép 2 câu trả lời từ 2 model khác nhau)
      Gửi sự kiện SSE cảnh báo ngắt kết nối và kết thúc stream.
    NẾU stream kết thúc bình thường [DONE]:
      Đóng stream và thoát vòng lặp.
```

> **Phân bổ Timeout Budget chuẩn**:
> - Thời gian chờ phản hồi đầu tiên (TTFB / header) mỗi model: **`18s`**.
> - Timeout tổng ở Node.js proxy cho chế độ **non-stream (`stream: false`)**: **`50s`** (đủ cho cả Primary + Fallback).
> - Chế độ **stream (`stream: true`)**: chỉ đặt timeout ở giai đoạn chờ chunk đầu (`18s`) và idle timeout giữa các chunk (`30s`), tránh bị cắt ngang khi AI đang viết câu trả lời dài.

### 4.4. Thuật toán 4: Định tuyến Hybrid (Dành riêng cho Hướng 2 — Trợ lý LISO)
```text
HÀM handleUserMessage(text):
  1. Kiểm tra các lệnh bắt đầu bằng "/" (/help, /phong, /dien, /chuathu, /baocao, ...)
     -> NẾU khớp: chạy hàm SQL trong assistant.js -> trả kết quả ngay.
  2. Kiểm tra regex nhập số điện (VD: "A101: 2500", "phòng B201 số 1200")
     -> NẾU khớp: ghi DB và trả kết quả ngay.
  3. Không khớp lệnh cứng:
     -> Gọi AI Chat qua OmniRoute trên điện thoại (kèm system_prompt vai trò Trợ lý LISO).
```

### 4.5. Thuật toán 5: Watchdog & Bảo mật Tunnel trên Điện thoại (Termux)
Cải tiến từ `ocr-backend/start_termux.sh` hiện tại:
1. **Giám sát đầy đủ tiến trình** trong vòng lặp `60s`:
   - Kiểm tra `pgrep -f "omniroute"` (nếu chết → chạy lại `nohup omniroute`).
   - *(Nếu dùng Phương án A)* kiểm tra `pgrep -f "uvicorn main:app"`.
   - Kiểm tra `pgrep -f "cloudflared tunnel"`.
2. **Poll URL thông minh khi reconnect**:
   - Khi khởi động lại `cloudflared`, lặp kiểm tra tối đa `15 lần × 2s` (thay vì `sleep 5` đúng 1 lần) để chắc chắn lấy được URL `https://...trycloudflare.com` mới trước khi `POST` đồng bộ lên Render.
3. **Bảo mật kênh đồng bộ & API Key**:
   - Endpoint `POST /api/settings/ai-tunnel-url` kiểm tra header `X-Tunnel-Secret` khớp với biến môi trường `AI_TUNNEL_SECRET` trên Render.
   - Không hardcode `OMNIROUTE_API_KEY` trong code; nạp từ biến môi trường trên Render (Phương án B) hoặc file `.env` cục bộ trên Termux (Phương án A).

---

## 5. Đặc Tả API Contract

### 5.1. Đồng bộ Cloudflare Tunnel URL (Termux → Server)
- **Endpoint**: `POST /api/settings/ai-tunnel-url`
- **Headers**: `Content-Type: application/json`, `X-Tunnel-Secret: <secret>`
- **Body**: `{ "url": "https://example-name.trycloudflare.com" }`
- **Response `200`**: `{ "success": true, "url": "https://example-name.trycloudflare.com" }`

### 5.2. Kiểm tra trạng thái AI (Client → Server)
- **Endpoint**: `GET /api/chat/status?probe=true`
- **Response `200`**:
```json
{
  "connected": true,
  "tunnelUrl": "https://example-name.trycloudflare.com",
  "info": {
    "status": "ok",
    "service": "omniroute-phone-chat",
    "active_model": "antigravity/gemini-3.7-flash-high",
    "primary_model": "antigravity/gemini-3.7-flash-high",
    "fallback_model": "antigravity/claude-sonnet-4-6",
    "omniroute_gateway": "connected"
  }
}
```

### 5.3. Gửi tin nhắn Chat AI (Client → Server)
- **Endpoint**: `POST /api/chat`
- **Body**:
```json
{
  "messages": [
    { "role": "user", "content": "Giải thích ngắn gọn cơ chế fallback model" }
  ],
  "system_prompt": "Bạn là trợ lý AI trả lời ngắn gọn, chính xác bằng tiếng Việt.",
  "model": null,
  "temperature": 0.7,
  "stream": true
}
```
- **Response khi `stream: false` (`200`)**:
```json
{
  "success": true,
  "reply": "...",
  "model_used": "antigravity/gemini-3.7-flash-high",
  "usage": { "prompt_tokens": 42, "completion_tokens": 120 }
}
```
- **Response khi `stream: true` (`Content-Type: text/event-stream`)**:
  - Chuỗi event chuẩn SSE:
    - `event: meta` → `data: {"model_used":"antigravity/gemini-3.7-flash-high"}`
    - `data: {"delta":"Nội dung "}`
    - `data: {"delta":"từng phần..."}`
    - `data: [DONE]`

---

## 6. Khung Mã Mẫu Tham Khảo (Theo Phương Án B — Tối Giản Trên Điện Thoại)

### 6.1. Script Termux tối giản (`start_termux_chat.sh`)
```bash
#!/data/data/com.termux/files/usr/bin/bash

SYNC_URL="https://<your-render-domain>/api/settings/ai-tunnel-url"
TUNNEL_SECRET="${AI_TUNNEL_SECRET:-change-me}"
LOG_DIR="$HOME/logs"
CLOUDFLARE_LOG="$LOG_DIR/cloudflared.log"
mkdir -p "$LOG_DIR"

start_omniroute() {
    if ! pgrep -f "omniroute" > /dev/null; then
        nohup omniroute > "$LOG_DIR/omniroute.log" 2>&1 &
    fi
}

start_and_sync_tunnel() {
    pkill -f "cloudflared tunnel" 2>/dev/null
    sleep 1
    rm -f "$CLOUDFLARE_LOG"
    nohup cloudflared tunnel --url http://127.0.0.1:20128 > "$CLOUDFLARE_LOG" 2>&1 &

    local new_url=""
    for i in {1..15}; do
        sleep 2
        if [ -f "$CLOUDFLARE_LOG" ]; then
            new_url=$(grep -oE "https://[a-zA-Z0-9-]+\.trycloudflare\.com" "$CLOUDFLARE_LOG" | head -n 1)
            if [ -n "$new_url" ]; then
                break
            fi
        fi
    done

    if [ -n "$new_url" ]; then
        TUNNEL_URL="$new_url"
        curl -s -X POST "$SYNC_URL" \
            -H "Content-Type: application/json" \
            -H "X-Tunnel-Secret: $TUNNEL_SECRET" \
            -d "{\"url\": \"$TUNNEL_URL\"}" > /dev/null
    fi
}

start_omniroute
start_and_sync_tunnel

while true; do
    sleep 60
    start_omniroute
    if ! pgrep -f "cloudflared tunnel" > /dev/null; then
        start_and_sync_tunnel
    fi
done
```

### 6.2. Khung logic Proxy + Probe + Fallback trên Node.js (`server.js`)
```javascript
const PRIMARY_MODEL = process.env.OMNIROUTE_MODEL || 'antigravity/gemini-3.7-flash-high';
const FALLBACK_MODEL = process.env.OMNIROUTE_FALLBACK_MODEL || 'antigravity/claude-sonnet-4-6';
const OMNIROUTE_API_KEY = process.env.OMNIROUTE_API_KEY || '';
const PROBE_CACHE_TTL_MS = 90 * 1000;

let currentActiveModel = PRIMARY_MODEL;
const modelHealth = {
  [PRIMARY_MODEL]: { available: true, lastTested: 0, status: 'untested' },
  [FALLBACK_MODEL]: { available: true, lastTested: 0, status: 'untested' }
};

function getOmniHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (OMNIROUTE_API_KEY) headers['Authorization'] = `Bearer ${OMNIROUTE_API_KEY}`;
  return headers;
}

async function probeModelHealth(tunnelUrl, modelName, forceCheck = false) {
  const info = modelHealth[modelName] || { available: true, lastTested: 0, status: 'untested' };
  modelHealth[modelName] = info;

  const now = Date.now();
  if (!forceCheck && now - info.lastTested < PROBE_CACHE_TTL_MS) {
    return info.available;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${tunnelUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: getOmniHeaders(),
      body: JSON.stringify({
        model: modelName,
        max_tokens: 1,
        messages: [{ role: 'user', content: '1' }]
      }),
      signal: controller.signal
    });
    info.lastTested = now;
    info.available = res.ok;
    info.status = res.ok ? 'ready' : `http_${res.status}`;
    return res.ok;
  } catch (err) {
    info.lastTested = now;
    info.available = false;
    info.status = 'error';
    return false;
  } finally {
    clearTimeout(timer);
  }
}
```

---

## 7. Lộ Trình Áp Dụng & Danh Sách File Liên Quan

### Nếu giữ nguyên cấu trúc repo hiện tại để chạy Chat AI:
1. **Trên điện thoại Termux**:
   - Nếu chọn **Phương án A**: thu gọn `ocr-backend/requirements.txt` (bỏ `pillow`, `python-multipart`), viết lại `ocr-backend/main.py` thành Chat Gateway (`/health`, `/chat`), cập nhật Watchdog trong `ocr-backend/start_termux.sh`.
   - Nếu chọn **Phương án B**: dùng `start_termux_chat.sh` trỏ `cloudflared` thẳng vào `127.0.0.1:20128` (không cần chạy FastAPI trên điện thoại).
2. **Trên Backend Node.js (`server.js` & `assistant.js`)**:
   - Bảo mật `/api/settings/ai-tunnel-url` bằng `X-Tunnel-Secret`.
   - Thêm `/api/chat/status` và `/api/chat` (hỗ trợ SSE stream và fallback model).
   - *(Nếu chọn Hướng 2)* nối fallback trong `assistant.js` sang hàm gọi OmniRoute thay cho thông báo `"Tôi không hiểu lệnh này"`.
3. **Trên Frontend (`public/`)**:
   - Nếu là **App Chat độc lập (Hướng 1)**: tạo trang/giao diện chat chuyên biệt gọi `/api/chat` & `/api/chat/status`, hỗ trợ đọc stream SSE (`ReadableStream` + `TextDecoder`).
   - Nếu là **Trợ lý LISO (Hướng 2)**: cập nhật hàm `sendAssistantMessage()` trong `public/js/app.js` để trỏ về `/api/chat` (hoặc `/api/assistant/chat` mới) và hiển thị badge model đang trực tuyến.

### Checklist kiểm thử sau khi triển khai
- [ ] Gọi `GET /api/chat/status?probe=true` trả về đúng `active_model` và cache đủ `90s`.
- [ ] Tắt hoặc làm cạn quota `PRIMARY_MODEL`, gửi tin nhắn → hệ thống tự chuyển sang `FALLBACK_MODEL` và trả lời bình thường.
- [ ] Ngắt kết nối `cloudflared` trên Termux → Watchdog tự khởi động lại trong ≤ `60s`, poll được URL mới và cập nhật thành công lên server.
- [ ] Gửi request tới `/api/settings/ai-tunnel-url` thiếu/sai `X-Tunnel-Secret` → bị từ chối `401/403`.
- [ ] Với hội thoại dài (> 15 lượt) → Sliding Window cắt đúng cửa sổ ngữ cảnh và giữ nguyên `system_prompt`.
