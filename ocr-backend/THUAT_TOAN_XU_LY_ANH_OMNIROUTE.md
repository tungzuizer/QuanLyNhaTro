# Đặc Tả & Thiết Kế Logic Thuật Toán Xử Lý Ảnh Công Tơ Điện Qua OmniRoute Trên Điện Thoại

Tài liệu này hệ thống hóa lại toàn bộ **kiến trúc, thuật toán xử lý ảnh, cơ chế gọi OmniRoute AI Gateway, fallback đa tầng và phiên bản logic cải tiến (V2)** cho tính năng đọc chỉ số công tơ điện cơ khí 1 pha trong hệ thống **Quản Lý Nhà Trọ**.

---

## 1. Tổng Quan Kiến Trúc & Vai Trò "Điện Thoại"

Trong hệ thống hiện tại, luồng xử lý ảnh liên kết qua **5 thành phần** (trong đó có thể dùng 1 điện thoại cầm đi chụp ảnh thực địa và 1 điện thoại Samsung cắm sạc chạy Termux 24/7 làm Edge AI Server):

1. **Frontend (Trình duyệt / Điện thoại đi chụp)** — `public/index.html`, `public/css/style.css`, `public/js/app.js`
   - Mở camera sau, hỗ trợ đèn flash, zoom lai (phần cứng + kỹ thuật số), cắt ảnh theo khung ngắm (WYSIWYG), thu nhỏ và nén sơ bộ trước khi gửi.
2. **Web Backend Proxy (Node.js / Express trên Render)** — `server.js`
   - Lưu giữ địa chỉ tunnel động trong PostgreSQL (`settings.ai_ocr_tunnel_url`) và làm cầu nối HTTPS chuyển tiếp ảnh từ web client về điện thoại Samsung.
3. **Cloudflare Quick Tunnel (chạy trên Termux)** — `ocr-backend/start_termux.sh`
   - Tạo đường hầm public `https://*.trycloudflare.com` trỏ vào cổng `8000` trên điện thoại Samsung mà không cần mở port router hay IP tĩnh.
4. **Edge OCR Backend (Python FastAPI + Pillow trên Termux)** — `ocr-backend/main.py`
   - Nhận ảnh Base64, chuẩn hóa hướng xoay EXIF, resize/nén chuẩn Vision LLM, dựng prompt chuyên biệt cho công tơ cơ khí, gọi OmniRoute và hậu kiểm kết quả.
5. **OmniRoute AI Gateway (cổng `20128` trên Termux)**
   - Cung cấp API chuẩn OpenAI (`/v1/chat/completions`, `/v1/models`) để định tuyến tới các mô hình Vision LLM (`antigravity/gemini-3.7-flash-high` làm chính và `antigravity/claude-sonnet-4-6` làm dự phòng).

### 1.1. Sơ đồ tuần tự tổng thể

```mermaid
sequenceDiagram
    autonumber
    participant PhoneCam as "Client / Camera ĐT"
    participant Render as "Node.js Proxy (Render)"
    participant Tunnel as "Cloudflare Quick Tunnel"
    participant FastAPI as "FastAPI OCR (ĐT Samsung:8000)"
    participant Omni as "OmniRoute (ĐT Samsung:20128)"

    Note over FastAPI,Tunnel: "Khởi động trên Termux (start_termux.sh)"
    Tunnel->>Render: "POST /api/settings/ai-tunnel-url (sync URL)"

    Note over PhoneCam,Omni: "Pha 1: Kiểm tra sẵn sàng (khi mở Tab Điện)"
    PhoneCam->>Render: "GET /api/ocr-meter/status?probe=true"
    Render->>FastAPI: "GET /health?probe=true (timeout 6s)"
    FastAPI->>Omni: "GET /v1/models + ping 1 token (cache 90s)"
    Omni-->>FastAPI: "Trạng thái Primary / Fallback model"
    FastAPI-->>PhoneCam: "active_model + trạng thái Online/Offline"

    Note over PhoneCam,Omni: "Pha 2: Chụp ảnh & Nhận diện chỉ số"
    PhoneCam->>PhoneCam: "Crop WYSIWYG + Resize <= 800px + JPEG 0.85"
    PhoneCam->>Render: "POST /api/ocr-meter (Base64 + old_reading)"
    Render->>FastAPI: "POST /ocr-meter (timeout 45s)"
    FastAPI->>FastAPI: "Pillow: EXIF rotate + RGB + Lanczos <= 800px + JPEG 82"
    FastAPI->>Omni: "POST /v1/chat/completions (Prompt Rollover + Ảnh)"
    Omni-->>FastAPI: "JSON chỉ số 5 số đen + 1 số đỏ"
    FastAPI-->>Render: "MeterOCRResponse + cảnh báo (nếu có)"
    Render-->>PhoneCam: "Hiển thị 6 ô số + nút Lưu & Sang phòng tiếp theo"
```

---

## 2. Đặc Tả Chi Tiết 5 Thuật Toán Cốt Lõi

### 2.1. Thuật toán 1: Thu nhận Camera, Zoom lai & Cắt ảnh WYSIWYG (Frontend)

Mục tiêu của bước này là đảm bảo **ảnh gửi lên AI khớp chính xác phần mắt người nhìn trong khung ngắm 4:3** và **giảm dung lượng ngay trên trình duyệt** trước khi đi qua mạng di động.

#### Bước 1 — Khởi tạo luồng Camera & Điều khiển phần cứng
- Gọi `navigator.mediaDevices.getUserMedia` với cấu hình ưu tiên:
  - `facingMode: { ideal: "environment" }` (camera sau)
  - `width: { ideal: 1920 }`, `height: { ideal: 1080 }`, `audio: false`
- Đọc `track.getCapabilities()`:
  - Nếu có `capabilities.torch`: bật nút Flash (`#ocr-btn-torch`).
  - Áp dụng mức zoom mặc định `1.3x` theo vòng xoay `[1.3, 1.8, 2.5, 1.0]`.

#### Bước 2 — Logic Zoom lai (`applyOcrZoom`)
```text
HÀM applyOcrZoom(zoomLevel):
  NẾU track.getCapabilities().zoom TỒN TẠI:
    clampedZoom = clamp(zoomLevel, cap.zoom.min || 1, cap.zoom.max || 5)
    THỬ track.applyConstraints({ advanced: [{ zoom: clampedZoom }] })
    NẾU thành công -> hasHardwareZoom = true, bỏ CSS transform
  NẾU chưa áp dụng được hardware zoom:
    hasHardwareZoom = false
    NẾU zoomLevel > 1.0:
      videoEl.style.transform = "scale(" + zoomLevel + ")"
    NGƯỢC LẠI:
      videoEl.style.transform = "none"
```

#### Bước 3 — Toán học cắt ảnh WYSIWYG & Resize (`captureOcrPhoto`)
Thẻ `<video>` hiển thị bằng CSS `aspect-ratio: 4 / 3` và `object-fit: cover`, do đó phần rìa video gốc (thường là 16:9) bị che khuất trên màn hình. Thuật toán tính lại đúng vùng đang hiển thị:

1. Gọi kích thước gốc video là $(v_w, v_h)$ (mặc định fallback $640 \times 480$) và tỷ lệ khung hiển thị trên DOM là $R_{\text{disp}} = \frac{\text{rect.width}}{\text{rect.height}}$ (fallback $\frac{4}{3}$). Tỷ lệ video gốc là $R_{\text{vid}} = \frac{v_w}{v_h}$.
2. Bù cắt `object-fit: cover`:
   - Nếu $R_{\text{vid}} > R_{\text{disp}}$ (video rộng hơn khung):
     $$s_{\text{width}} = v_h \cdot R_{\text{disp}}, \quad s_{\text{height}} = v_h, \quad s_x = \frac{v_w - s_{\text{width}}}{2}, \quad s_y = 0$$
   - Ngược lại (video cao hơn khung):
     $$s_{\text{width}} = v_w, \quad s_{\text{height}} = \frac{v_w}{R_{\text{disp}}}, \quad s_x = 0, \quad s_y = \frac{v_h - s_{\text{height}}}{2}$$
3. Thu hẹp vùng lấy mẫu nếu đang dùng **Digital Zoom**:
   $$\text{digitalZoom} = \begin{cases} \text{zoom} & \text{nếu } \neg \text{hasHardwareZoom} \land \text{zoom} > 1.0 \\ 1.0 & \text{ngược lại} \end{cases}$$
   $$W_{\text{crop}} = \frac{s_{\text{width}}}{\text{digitalZoom}}, \quad H_{\text{crop}} = \frac{s_{\text{height}}}{\text{digitalZoom}}$$
   $$x_{\text{crop}} = s_x + \frac{s_{\text{width}} - W_{\text{crop}}}{2}, \quad y_{\text{crop}} = s_y + \frac{s_{\text{height}} - H_{\text{crop}}}{2}$$
4. Chuẩn hóa kích thước xuất ra nhằm tối ưu Vision Token (~1 vision tile):
   $$W_{\text{target}} = \min(800, \text{round}(W_{\text{crop}})), \quad H_{\text{target}} = \text{round}\left(\frac{W_{\text{target}}}{R_{\text{disp}}}\right)$$
5. Vẽ vùng $(x_{\text{crop}}, y_{\text{crop}}, W_{\text{crop}}, H_{\text{crop}})$ lên `<canvas>` kích thước $(W_{\text{target}}, H_{\text{target}})$ và xuất `canvas.toDataURL('image/jpeg', 0.85)`.

> **Luồng phụ (Fallback chọn ảnh có sẵn)**: Nếu thiết bị không mở được camera hoặc người dùng chọn ảnh từ thư viện (`handleOcrFileFallback`), `FileReader.readAsDataURL(file)` đọc trực tiếp ảnh gốc và gửi sang Backend để lớp Pillow xử lý xoay EXIF + resize + nén.

---

### 2.2. Thuật toán 2: Chuẩn Hóa Ảnh Tại Edge Server Điện Thoại (`preprocess_and_compress_image`)

Vì ảnh có thể đến từ nhiều nguồn (Canvas camera đã nén hoặc ảnh gốc vài MB từ thư viện điện thoại), FastAPI luôn chuẩn hóa lại ảnh trước khi đẩy vào OmniRoute:

```text
HÀM preprocess_and_compress_image(base64_str):
  1. Tách tiền tố Data URI nếu có dấu "," (giữ phần payload Base64 phía sau).
  2. Decode Base64 -> bytes -> Image.open(BytesIO).
  3. Xoay ảnh đúng hướng thực tế theo metadata EXIF:
       img = ImageOps.exif_transpose(img)
     (Khắc phục ảnh chụp dọc trên điện thoại bị xoay ngang 90/180/270 độ).
  4. Nếu img.mode thuộc {"RGBA", "P"} -> chuyển về "RGB" để tương thích JPEG.
  5. Giới hạn cạnh dài tối đa max_dim = 800 px:
       (w, h) = img.size
       NẾU max(w, h) > 800:
         Tính (new_w, new_h) giữ nguyên tỷ lệ khung hình
         img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
  6. Nén ra bộ nhớ đệm với JPEG (quality = 82, optimize = True).
  7. Mã hóa lại thành "data:image/jpeg;base64," + base64(buffer).
```

> **Ghi chú đối chiếu code**: Trong `ocr-backend/main.py`, comment docstring ghi `1200px` / `quality 85`, nhưng tham số thực thi trong code là `max_dim = 800` và `quality = 82` (cho file đầu ra nhẹ ~30–40KB).

---

### 2.3. Thuật toán 3: Kiểm Tra Sức Khỏe & Chuyển Model Chủ Động (`Proactive Health Probe`)

Để tránh việc người dùng chụp ảnh xong mới phát hiện model chính (`antigravity/gemini-3.7-flash-high`) hết quota dẫn đến chờ lỗi rồi mới chuyển model, hệ thống thực hiện kiểm tra chủ động khi người dùng vừa mở tab **Số điện**:

```mermaid
flowchart TD
    A["GET /health?probe=true"] --> B["Kiểm tra OmniRoute /v1/models (timeout 3s)"]
    B --> C{"probe == true?"}
    C -- "Không" --> Z["Trả trạng thái hiện tại"]
    C -- "Có" --> D{"Cache probe PRIMARY_MODEL < 90s?"}
    D -- "Còn hạn" --> E["Dùng kết quả cache"]
    D -- "Hết hạn" --> F["Gửi ping 1 token tới OmniRoute (timeout 4s)"]
    E --> G{"PRIMARY_MODEL sẵn sàng?"}
    F --> G
    G -- "Có" --> H["CURRENT_ACTIVE_MODEL = PRIMARY_MODEL"]
    G -- "Không" --> I["Probe FALLBACK_MODEL (claude-sonnet-4-6)"]
    I --> J{"FALLBACK_MODEL sẵn sàng?"}
    J -- "Có" --> K["CURRENT_ACTIVE_MODEL = FALLBACK_MODEL"]
    J -- "Không" --> Z
    H --> Z
    K --> Z
```

- Cache `PROBE_CACHE_TTL = 90` giây giúp việc chuyển tab qua lại trên web không gây spam request kiểm tra tới OmniRoute.

---

### 2.4. Thuật toán 4: Suy Luận Công Tơ Cơ Khí, Odometer Rollover & Fallback Đa Tầng

#### Quy tắc đọc mặt số công tơ cơ khí 1 pha (Emic / Gelex / Vinakip)
Prompt trong `build_ocr_prompt(old_reading, room_code)` mô tả cấu trúc cố định **6 ô bánh xe số**:
- **5 ô đầu (màu đen)**: phần nguyên `kWh` (`reading`), dùng để tính tiền điện.
- **1 ô cuối bên phải (màu đỏ / khung đỏ)**: phần thập phân `0.1 kWh` (`decimal_reading`).

#### Quy tắc xử lý bánh xe quay lơ lửng (**Odometer Rollover Rule**)
Khi một bánh xe số màu đen nằm lơ lửng giữa hai chữ số liên tiếp $N$ và $N+1$ (thấy nửa trên của $N$ và nửa dưới của $N+1$), thuật toán ép model phải soi **chữ số màu đỏ** $d_{\text{red}}$ ở ô thập phân bên phải để quyết định:

| Giá trị ô màu đỏ ($d_{\text{red}}$) | Trạng thái cơ học của bánh răng | Kết quả chọn cho chữ số đen |
| :---: | :--- | :---: |
| **$0 \le d_{\text{red}} \le 2$** | Số đỏ vừa quay qua vạch `0` → bánh xe đen đã sang nấc mới | **Chọn số lớn hơn ($N+1$)** |
| **$8 \le d_{\text{red}} \le 9$** | Số đỏ sắp chạm `0` nhưng chưa qua → bánh xe đen chưa chuyển hẳn | **Chọn số nhỏ hơn ($N$)** |
| **$3 \le d_{\text{red}} \le 7$** | Đang ở giữa chu kỳ → không dựa vào rollover ranh giới | **Chọn số chiếm tỷ lệ lớn hơn ở giữa cửa sổ** |

Ngoài ra, prompt chèn thêm ngữ cảnh:
- `old_reading` (chỉ số tháng trước) kèm gợi ý biên độ tiêu thụ thông thường `10–600 kWh/tháng`.
- `room_code` (mã phòng).

#### Chuỗi gọi OmniRoute & 3 tầng Fallback trong `/ocr-meter`
```text
1. Lập danh sách candidate_models không trùng:
     [CURRENT_ACTIVE_MODEL] + [PRIMARY_MODEL, FALLBACK_MODEL]
   (Model nào vừa được probe khỏe nhất sẽ chạy đầu tiên).

2. VÒNG LẶP qua từng current_model trong candidate_models:
   Gửi POST tới OMNIROUTE_URL (temperature=0.1, image_url.detail="high", timeout=45s)

   NẾU gặp httpx.RequestError (không nối được port 20128):
     NẾU còn model sau -> thử tiếp; NGƯỢC LẠI -> trả HTTP 503.

   NẾU HTTP status != 200 (hết quota / rate limit / lỗi provider):
     - Đánh dấu MODEL_HEALTH[current_model].available = False
     - Cập nhật CURRENT_ACTIVE_MODEL = candidate_models[idx + 1] (nếu còn)
     - Chuyển ngay sang model tiếp theo.

   NẾU HTTP 200:
     - Trích xuất JSON từ block ```json ... ``` hoặc cặp {...}.
     - NẾU json.loads() thành công:
         Cập nhật CURRENT_ACTIVE_MODEL = current_model, đánh dấu healthy
         Kiểm tra cảnh báo nếu old_reading != None và reading < old_reading
         Trả MeterOCRResponse -> KẾT THÚC.
     - NẾU json.loads() thất bại:
         Thử Regex fallback: tìm cụm 4–6 chữ số (\b\d{4,6}\b) đầu tiên
         NẾU có -> lấy 5 chữ số đầu làm reading (confidence = 0.5) -> KẾT THÚC.
         NẾU không -> chuyển sang model tiếp theo.

3. Nếu hết vòng lặp vẫn thất bại -> trả HTTP 502.
```

---

### 2.5. Thuật toán 5: Hậu Kiểm Nghiệp Vụ, Lưu Liên Hoàn & Watchdog 24/7

1. **Hậu kiểm đa tầng**:
   - FastAPI kiểm tra `reading < old_reading` để gắn `warning`.
   - Node.js proxy kiểm tra lại `numNew < numOld` để gắn `is_anomalous = true` + `warning`.
   - UI hiển thị 6 ô số (`5 đen + 1 đỏ`), mức tin cậy, giải thích Rollover (`rollover_explanation`) và hộp cảnh báo nếu nhỏ hơn số cũ.
2. **Luồng thao tác thực địa (`handleOcrSaveAndNext` → `moveToNextOcrRoom`)**:
   - Xác nhận giá trị (hoặc cho sửa tay trên ô `#ocr-input-final-reading`) → gọi `saveSingleRoomReading` lưu vào PostgreSQL (`/api/electricity`) → tự quét danh sách `#bulk-elec-tbody` tìm phòng đang thuê kế tiếp (hoặc quay vòng tìm phòng chưa lưu ở phía trên) để mở ngay modal camera cho phòng mới.
3. **Watchdog trên Termux (`start_termux.sh`)**:
   - Chu kỳ ngủ `60s`: kiểm tra `pgrep -f "uvicorn main:app"` và `pgrep -f "cloudflared tunnel"`. Nếu tiến trình nào tắt sẽ khởi động lại và đẩy URL mới lên `/api/settings/ai-tunnel-url`.

---

## 3. Bản Thiết Kế Logic Cải Tiến (V2 Spec — Viết Lại Để Khắc Phục Lỗi Hiện Tại)

Dựa trên phân tích mã nguồn hiện tại, khi chuẩn hóa hoặc viết lại logic thuật toán này vào code, nên áp dụng **6 điểm nâng cấp sau**:

### Cải tiến 1 — Phân bổ lại Timeout Budget giữa Proxy và Edge AI
- **Vấn đề hiện tại**: Node.js proxy timeout `45s` (`server.js#L1172`), trong khi FastAPI cho phép tối đa `45s` **cho mỗi model** (`main.py#L308`). Nếu model chính treo ~45s rồi mới chuyển sang model dự phòng, Node.js đã cắt kết nối trước khi model thứ 2 kịp chạy.
- **Logic viết lại**:
  - Đặt timeout mỗi model ở FastAPI là **`18s`** (cho Primary) và **`22s`** (cho Fallback).
  - Đặt tổng timeout ở Node.js proxy là **`50s`** (lớn hơn tổng thời gian tối đa của 2 model + truyền ảnh qua tunnel).

### Cải tiến 2 — Đồng bộ chuẩn lỗi FastAPI (`detail`) về Node.js Proxy
- **Vấn đề hiện tại**: FastAPI `HTTPException` trả JSON `{"detail": "..."}`, nhưng `server.js#L1199` chỉ đọc `errData.error`, làm mất thông điệp lỗi gốc (như lỗi mất kết nối port `20128` hoặc hết quota cả 2 model).
- **Logic viết lại**:
  ```javascript
  const errorMsg = errData.error || errData.detail || `Lỗi từ AI OCR backend (${ocrResponse.status})`;
  ```

### Cải tiến 3 — Chuẩn hóa `raw_digits` và sửa Regex Fallback an toàn hơn
- **Vấn đề hiện tại**:
  - Tại Frontend (`renderOcrResult`), nếu `raw_digits` trả về dạng `"12345.6"` (độ dài `7 >= 6`), vòng lặp `0..5` sẽ đưa dấu `.` vào ô số đỏ thứ 6.
  - Tại FastAPI, regex `\b\d{4,6}\b` có thể bắt nhầm số phòng/số cũ (ví dụ `1010` hoặc năm `2026`) nếu AI viết câu giải thích dài, và bỏ sót công tơ mới dưới `1000 kWh` (3 chữ số).
- **Logic viết lại**:
  - Ở Frontend: lọc sạch ký tự không phải số trước khi đổ vào 6 ô:
    ```javascript
    let cleanDigits = String(data.raw_digits || '').replace(/\D/g, '');
    ```
    Nếu `cleanDigits.length !== 6`, tái tạo từ `String(data.reading).padStart(5, '0') + redDigit`.
  - Ở FastAPI: ưu tiên trích các field `"reading"` / `"raw_digits"` bằng regex theo key trước khi quét số tự do, và cho phép phạm vi `\d{1,6}` khi không tìm thấy JSON hoàn chỉnh, kèm đối chiếu độ gần với `old_reading` nếu có nhiều ứng viên số.

### Cải tiến 4 — Khóa nén ảnh phía Client khi dùng File Upload & bảo vệ độ nét khi Digital Zoom
- **Vấn đề hiện tại**:
  - `handleOcrFileFallback` đọc file gốc qua `FileReader` mà không thu nhỏ ở trình duyệt; nếu người dùng chọn ảnh 20–50MB từ camera điện thoại đời mới, body có thể vượt mức `limit: '15mb'` của Express (`server.js#L16`).
  - Khi nguồn camera chỉ đạt `640x480` và người dùng bật digital zoom `2.5x`, `finalCropW` giảm còn `256px`, ảnh quá mờ để phân biệt bánh xe rollover.
- **Logic viết lại**:
  - Đưa ảnh từ `handleOcrFileFallback` đi qua một hàm chung `resizeImageDataUrl(dataUrl, maxDim = 1000, quality = 0.85)` trên `<canvas>` trước khi `POST /api/ocr-meter`.
  - Khi `finalCropW < 400`, cảnh báo nhẹ hoặc giữ `targetWidth >= min(640, finalCropW)` / ưu tiên chụp ở mức zoom `1.3x`–`1.8x` nếu không có hardware zoom.

### Cải tiến 5 — Nhất quán luồng xác nhận khi `new_reading < old_reading`
- **Vấn đề hiện tại**: Trong `handleOcrSaveAndNext` (`app.js#L4381-L4399`), nếu người dùng bấm **OK** trong `confirm(...)` khi số mới < số cũ, hàm `saveSingleRoomReading` vẫn chặn không cho lưu và thoát sớm nhưng không báo kết quả `false`, khiến `moveToNextOcrRoom()` vẫn chuyển sang phòng tiếp theo dù phòng hiện tại chưa được lưu.
- **Logic viết lại**:
  - Cho `saveSingleRoomReading` trả về boolean `true/false` (hoặc nhận tham số `allowLowerReading = false` khi đã xác nhận thay công tơ/quay vòng 99999).
  - Chỉ gọi `moveToNextOcrRoom()` khi `const saved = await saveSingleRoomReading(...)` trả về `true`.

### Cải tiến 6 — Gia cố Watchdog & Bảo mật Endpoint trên điện thoại
- **Vấn đề hiện tại**:
  - Vòng lặp watchdog trong `start_termux.sh` chưa giám sát `omniroute`, và khi restart `cloudflared` chỉ `sleep 5` đúng 1 lần nên dễ hụt URL mới nếu mạng chậm.
  - Endpoint `POST /api/settings/ai-tunnel-url` chưa có khóa xác thực, và `OMNIROUTE_API_KEY` đang đặt giá trị mặc định trực tiếp trong mã nguồn.
- **Logic viết lại**:
  - Thêm khối kiểm tra `pgrep -f "omniroute"` trong vòng lặp `60s` của `start_termux.sh`.
  - Khi `cloudflared` restart trong watchdog, dùng vòng lặp poll tối đa `15 lần × 2s` (tương tự lúc khởi động) cho đến khi đọc được `https://...trycloudflare.com` mới.
  - Thêm header bí mật (ví dụ `X-Tunnel-Secret` đối chiếu với `process.env.AI_TUNNEL_SECRET`) trên `POST /api/settings/ai-tunnel-url` và chuyển `OMNIROUTE_API_KEY` ra biến môi trường/file `.env` cục bộ trên Termux.

---

## 4. Bảng Ánh Xạ Thành Phần Trong Codebase Hiện Tại

| Lớp hệ thống | File | Hàm / Endpoint / Khối lệnh | Vai trò hiện tại |
| :--- | :--- | :--- | :--- |
| **UI Modal** | `public/index.html` | `#modal-ocr-camera` (`L1071-L1203`) | Khung ngắm 6 ô (5 đen + 1 đỏ), nút zoom/flash/đổi cam/chọn ảnh, bảng xác nhận số |
| **Frontend Logic** | `public/js/app.js` | `startOcrCamera`, `applyOcrZoom`, `captureOcrPhoto`, `sendOcrRequest`, `renderOcrResult`, `handleOcrSaveAndNext`, `checkAiOcrStatus` (`L3871-L4532`) | Điều khiển camera, cắt ảnh WYSIWYG ≤ 800px, gọi API OCR, probe model, lưu liên hoàn |
| **Proxy Backend** | `server.js` | `POST /api/settings/ai-tunnel-url`, `GET /api/ocr-meter/status`, `POST /api/ocr-meter` (`L1111-L1218`) | Lưu tunnel URL vào bảng `settings`, proxy health check & chuyển tiếp ảnh (timeout 45s) |
| **Edge OCR AI** | `ocr-backend/main.py` | `preprocess_and_compress_image`, `build_ocr_prompt`, `probe_model_health`, `health_check`, `ocr_meter` (`L64-L422`) | Xử lý Pillow (EXIF + Lanczos 800px + JPEG 82), prompt Rollover, gọi OmniRoute & fallback model |
| **Termux Runner** | `ocr-backend/start_termux.sh` | Startup + Sync URL + Watchdog 60s (`L1-L112`) | Chạy `sshd`, `omniroute`, `uvicorn`, `cloudflared`, đồng bộ URL lên Render |
| **Benchmark** | `ocr-backend/eval_accuracy.py` | `run_evaluation` (`L43-L108`) | Gửi hàng loạt ảnh trong `test_images/` vào `127.0.0.1:8000/ocr-meter` để đo tốc độ & độ chính xác |
