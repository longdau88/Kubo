# KUBO Studio — Nền tảng Khảo sát 3D, Thiết kế ELV/MEP, Dự toán & Vận hành Dự án Toàn diện

**Kubo Studio** là nền tảng đa nền tảng (**Web + Mobile/Tablet qua Capacitor**) dành cho kỹ sư khảo sát, nhà thầu cơ điện – điện nhẹ (ELV/CCTV/Server Room/Kho thông minh), chỉ huy công trường và chủ đầu tư. Từ một không gian làm việc thống nhất, Kubo bao phủ trọn vòng đời công trình: **Khảo sát & dựng 2D/3D → Phân tích kỹ thuật 3D → Bóc tách dự toán BOQ/BOM → Triển khai hiện trường & cấu hình Camera LAN → Kiểm định ANAT & Hồ sơ thầu → 40+ mẫu Hồ sơ Nghiệm thu, Bàn giao & Quản trị Cloud đa người dùng**.

---

## Tài liệu hướng dẫn & Kỹ thuật

- 📘 **[Hướng dẫn Sử dụng Chi tiết (Microsoft Word `.docx`)](docs/Huong_Dan_Su_Dung_Kubo_Studio.docx)** — Tài liệu đầy đủ cho mọi vai trò (Kỹ sư thiết kế, Kỹ sư ELV/Camera, Chỉ huy công trường, Chủ đầu tư/TVGS và Quản trị viên Admin).
- 🏗️ [PRD & Kiến trúc hệ thống](docs/PRD_AND_ARCHITECTURE.md)
- 📐 [Đặc tả Cấu trúc Dữ liệu BIM-lite](docs/BIM_LITE_SCHEMA.md) & [JSON Schema](docs/kubo-project.schema.json)
- 📱 [Hướng dẫn đóng gói Mobile Native (Capacitor + RoomPlan/ARCore)](docs/MOBILE_NATIVE_SETUP.md)

---

## Tính năng nổi bật

### 1. Thiết kế 2D/3D Tòa nhà, Phòng Máy chủ & Nhà kho quy mô lớn
- **Smart Sketch 2D → Auto 3D (Three.js):** Vẽ tường, phòng kín, cửa đi/cửa sổ nhiều biến thể, kết cấu cột/dầm/hộp kỹ thuật, trần (thạch cao, trần thả, khung kèo, mái tôn dốc), sàn nâng kỹ thuật 600×600 và máng cáp 3D (ELV mesh, máng nguồn, máng dưới sàn nâng).
- **Hỗ trợ Nhà kho / Nhà xưởng cỡ lớn (lên đến `300m × 300m`, cao tới `20m`):** Tạo nhanh mặt bằng chữ nhật (VD: `50m × 30m`, `100m × 40m`) kèm mái tôn dốc từ hộp thoại **Tạo mới**, **Quick Start** hoặc lệnh tiếng Việt qua **Kubo AI Copilot**.
- **Import Đa định dạng:** Nạp bản vẽ nền **PDF, Ảnh, AutoCAD `.DWG` / `.DXF`**, mô hình 3D **`.GLB` / `.OBJ` / `.STL` / `.FBX`**, dựng 3D từ ảnh Datasheet/sản phẩm, và quét **LiDAR Apple RoomPlan / Google ARCore** qua `RoomScanNormalizer`.
- **Trình chiếu 3D & Camera Tour:** Chế độ đi bộ góc nhìn thứ nhất (`Walk Mode`), lưu góc nhìn (`Camera Bookmarks`), quay video 3D hành trình (`.webm`).

### 2. Tổng mặt bằng Khu vực (Site Masterplan) & Hạ tầng ELV
- Quy hoạch đa nhà kho / tòa nhà trên một tổng mặt bằng, bấm **đi sâu vào nội thất từng nhà kho (Drill-down 2D/3D)**.
- Bố trí cột camera 5m/10m, camera Bullet/Dome/ANPR, Barie, bốt gác, tủ Rack, tủ cảm biến môi trường/khí gas, hố ga, hố tiếp địa, đường nội bộ, hàng rào và các tuyến **cáp quang, cáp nguồn, Cat6, ống HDPE**.

### 3. Phân tích Kỹ thuật 3D & Tự động hóa (Engineering Suite + Kubo AI Copilot)
- **Phân tích Camera CCTV 3D & Điểm mù:** Raycasting vùng nhìn thấy thực tế bị che khuất bởi tường/cột/kệ, đánh giá mật độ điểm ảnh theo chuẩn **IEC 62676-4 (PPM)** và xem góc nhìn trực tiếp từ ống kính (**Camera POV HUD**).
- **Kiểm tra Xung đột 3D (Clash Detection):** Tự động phát hiện máng cáp va chạm dầm/cột/cửa/nội thất/trần và hỗ trợ **tự động nâng/hạ cao độ né xung đột chỉ với 1 chạm**.
- **Tự động định tuyến Máng cáp (Orthogonal A\* Auto-Router):** Tự tìm đường đi máng cáp vuông góc tối ưu né vật cản.
- **Sơ đồ nguyên lý (SLD), Topology & Quỹ PoE / Quang:** Tự sinh sơ đồ tủ điện SLD (SVG), sơ đồ mạng/quang, tính tổng công suất PoE Switch, tính suy hao quang (dB) và cảnh báo cáp UTP > 90m.
- **Tủ điện phân phối (TĐ.PP) & UPS 1+1 Song song:** Cân pha L1/L2/L3, kiểm tra tải UPS, bảng cáp động lực và quy trình nghiệm thu B1–B14.
- **So sánh Phiên bản & Phát sinh (Visual Diff / BOQ Delta):** Đối chiếu Hiện trạng ↔ Thiết kế ↔ Hoàn công và xuất bảng chênh lệch khối lượng phát sinh (`.csv`).
- **Kubo AI Copilot & Voice-to-Pin:** Kiểm toán sẵn sàng nghiệm thu (thang điểm `0–100`), thực thi lệnh thiết kế bằng tiếng Việt (*"tạo nhà kho 50m x 30m cao 8m"*), và đọc ghi chú hiện trường bằng giọng nói tiếng Việt để tự gắn ghim 3D.

### 4. Trung tâm Quản trị Triển khai & Hồ sơ Doanh nghiệp Toàn diện
Mở nhanh bằng **`Ctrl+K`** (Trung tâm Công cụ) hoặc từ menu **Tệp**:
- **Quản trị Triển khai (Enterprise Suite — 8 phân hệ):** Quản lý Tài sản/IP/VLAN, Sơ đồ tủ **Rack 42U**, Tuyến cáp quang & Nhãn **ODF**, Hồ sơ Kiểm định **CO/CQ & Comment**, Tiến độ **Gantt & Nhân sự**, **Kho Dụng cụ & Điều chuyển**, Nhật ký ảnh/Chìa khóa/Tài khoản/License và Tổng hợp Đa địa điểm.
- **Hồ sơ Pháp lý, Nghiệm thu & Bàn giao (40+ mẫu chuẩn):** Quản lý checklist `01..44` & `NS-01..NS-05`, xuất thẳng **Microsoft Word (`.doc`)**, **In/PDF** và **Excel Danh mục ký (`00`)** — bao gồm:
  - 34 biên bản khởi công, bàn giao mặt bằng, thí nghiệm vật liệu, NTCV 01–05, BBNT thiết bị/lắp đặt tĩnh/chạy thử 72h/khối lượng/tổng thể, nhật ký ATLĐ & thi công.
  - **Bộ 8 hồ sơ Bàn giao & Đào tạo**: Bàn giao chìa khóa, thiết bị/tài khoản, Lý lịch Camera, Hướng dẫn vận hành theo vai trò (**DigiCam Chỉ huy / Vệ binh**, **iVMS**, **Kiểm soát xe ANPR**, **An toàn xử lý Barie mất điện**), Bộ câu hỏi Test thực hành.
  - **Hồ sơ Nhân sự vào đơn vị**: Giấy giới thiệu, Công văn cam kết, Bản cam kết cá nhân bảo mật/ATLĐ (kèm khung CCCD từng người hoặc gộp đoàn), Giấy xác nhận nhân thân, Danh sách triển khai.
- **Giám định ANAT BTL86 & Hồ sơ Thầu (`TC_13`):** Xuất Mục lục ANAT (In 1 mặt/2 mặt), Phiếu kiểm tra giám định từng thiết bị + linh kiện con, Danh sách số Serial đính kèm, Giải trình tồn đọng/Comment, và trọn bộ **`TC_13-1..TC_13-8`** (Tiến độ cung cấp, Bảng đáp ứng thông số kỹ thuật `.doc`/`.xlsx`, BPTC, Nhân sự, Bảo hành).
- **Camera LAN, SADP CSV, Map JSON & `MyToolCamera`:** Nhập/Xuất **`SADP CSV`**, **`MyToolCamera JSON`**, **`Map_Localticon JSON`** (đồng bộ 2 chiều tọa độ camera với Tổng mặt bằng 2D/3D), quy hoạch IP/OSD/RTSP hàng loạt kèm cảnh báo trùng IP/MAC và cầu nối LAN tới `MyToolCamera.exe` (`http://127.0.0.1:3789`).
- **Hàn quang (TIA-598) & Tuyến cáp HDPE:** Bảng chuẩn 12 màu sợi quang TIA/EIA-598-C, ma trận hàn nối ODF gốc → ODF nhánh → Cột → Camera kèm đo suy hao OTDR (`> 0.15 dB` cảnh báo) và tổng hợp đào rãnh/ống HDPE/hố ga (`.xlsx`).
- **Chấm công, Báo cáo Ngày/Tuần có ảnh & Biển số xe ANPR:** Chấm công công trường (`.xlsx`), tạo Báo cáo Ngày/Tuần nhúng lưới ảnh hiện trường (`.doc`/PDF), và nhập/xuất Excel danh sách biển số xe & vé tháng.

### 5. Xuất File Chuẩn ngành, Bóc tách Dự toán & Tem QR
- **Live BOQ & Bảng Vật tư (BOM):** Tự tính khối lượng tường, sàn, trần, cửa, sàn nâng, máng cáp, thiết bị ELV và cáp quang; xuất Excel `.xlsx`, `.csv`, JSON.
- **Xuất Bản vẽ & BIM/3D:** **AutoCAD `.DXF`** (tầng & tổng mặt bằng), **OpenBIM `.IFC`**, **3D `.GLB`**, **Apple AR `.USDZ`**, và **Hồ sơ Báo giá PDF có thương hiệu** kèm mặt cắt đứng tự động.
- **Tem nhãn QR & Quét Nghiệm thu:** In tem QR thiết bị/ODF hàng loạt (khổ nhiệt/A4) và quét QR ngoài hiện trường cập nhật Serial/MAC/trạng thái.

### 6. Cloud Cộng tác, Phân quyền, Cổng Chủ đầu tư & Admin Console
- **Dự án Cloud & Chế độ hiển thị linh hoạt:**
  - Chế độ **Riêng tư (`private`)** — chỉ Chủ dự án, thành viên được phân quyền (`Owner`, `Editor`, `Field Inspector`, `Viewer`) và Admin thấy.
  - Chế độ **Mọi người xem (`public_org`)** — bật/tắt 1 chạm cho phép mọi tài khoản trong tổ chức đều thấy và mở xem dự án với quyền Chỉ xem.
  - Tự động lưu bản nháp cục bộ (Offline-First) cho đến khi đồng bộ lên Cloud, kèm **Snapshot phiên bản (Revisions)** và **Khôi phục thùng rác**.
- **Cổng Chủ đầu tư (Client Portal) & E-Sign:** Chia sẻ link công khai có thể đặt **mã PIN** & thời hạn, cho phép CĐT/TVGS xem 3D, gắn bình luận trực tiếp và ký phê duyệt điện tử; hiển thị **Live Presence** ai đang xem/chỉnh sửa dự án.
- **Kubo Admin Console (Giao diện Sidebar 3 nhóm, 8 phân hệ):** Tổng quan KPI, Quản lý tài khoản (tạo/khóa/đặt lại MK/thu hồi phiên/xuất CSV), Quản trị Dự án (đổi trạng thái/chuyển Owner/xóa vĩnh viễn), Giám sát Link chia sẻ, Bảng đơn giá tổ chức (hỗ trợ nhập CSV hàng loạt), Online & Dọn dẹp dung lượng, Hồ sơ Thương hiệu/Chính sách bảo mật/Banner thông báo, và **Nhật ký bảo mật tiếng Việt theo dòng thời gian**.
- **Backend tối ưu hiệu năng cao:** Hỗ trợ **PostgreSQL** & **SQLite**, nén **Gzip**, cache TTL trong bộ nhớ, đo độ trễ qua `Server-Timing` / `X-Response-Time`, endpoint `GET /api/v1/admin/bootstrap` gộp dữ liệu trong 1 lượt gọi.

---

## Cấu trúc Thư mục

```text
Kubo/
├── src/
│   ├── components/
│   │   ├── admin/                # Admin Console tabs & bộ diễn giải Nhật ký tiếng Việt
│   │   ├── enterprise/           # 8 phân hệ Enterprise Suite (Rack, ODF, CO/CQ, Gantt...)
│   │   ├── operations/           # Trung tâm 40+ Hồ sơ, ANAT/TC_13, Camera LAN, Hàn quang
│   │   ├── Canvas2D.tsx          # Trình vẽ 2D tòa nhà / nhà kho
│   │   ├── Viewport3D.tsx        # Trình dựng 3D Three.js + Walk Mode + Clash + FOV
│   │   ├── SiteCanvas2D.tsx      # Tổng mặt bằng 2D khu vực
│   │   ├── SiteViewport3D.tsx    # Tổng mặt bằng 3D khu vực
│   │   ├── ProjectManagerModal.tsx # Quản lý dự án Local & Cloud (Riêng tư / Mọi người xem)
│   │   └── QuickCommandHub.tsx   # Trung tâm tìm kiếm nhanh (Ctrl+K)
│   ├── core/
│   │   ├── analysis/             # CCTV FOV, Clash Detection, SLD/PoE/Optical, Auto-Router, Copilot
│   │   ├── boq/                  # Lõi bóc tách khối lượng & BOM
│   │   ├── enterprise/           # Lõi quản trị triển khai
│   │   ├── export/               # Xuất DXF, IFC, GLB/USDZ, Branded PDF, JSON
│   │   ├── operations/           # Bộ sinh 40+ hồ sơ Word/PDF, Camera LAN/SADP/Map, Hàn quang/Chấm công
│   │   └── schema/               # Schema dữ liệu KuboProject (BIM-lite)
│   └── store/                    # Zustand stores (useKuboStore, useAuthStore)
├── server/                       # Backend Express + TypeScript (SQLite / PostgreSQL, JWT, RBAC)
│   └── src/
│       ├── db/                   # Migrations & kết nối DB
│       ├── repositories/         # Data Access Layer
│       ├── services/             # Business Logic Layer
│       ├── controllers/          # HTTP Controllers
│       ├── routers/              # REST API Routes (/api/v1/*)
│       └── middlewares/          # Auth, Validation (Zod), Compression/Timing, Error Handler
├── docs/
│   └── Huong_Dan_Su_Dung_Kubo_Studio.docx  # Tài liệu Word hướng dẫn sử dụng chi tiết
└── vercel.json                   # Cấu hình deploy Frontend + Serverless API trên Vercel
```

---

## Cài đặt & Chạy cục bộ (Local Development)

### Yêu cầu hệ thống
- **Node.js** `>= 20` (khuyến nghị Node 20/22/24 LTS) và `npm`
- Trình duyệt hiện đại (Chrome / Edge / Safari / Firefox có hỗ trợ WebGL)

### 1. Cài đặt phụ thuộc
```bash
npm install
npm --prefix server install
```

### 2. Chạy Backend API (cổng `4000`)
```bash
npm run server:dev
```
*(Mặc định backend tự khởi tạo cơ sở dữ liệu SQLite cục bộ và tài khoản Admin mẫu cấu hình qua biến môi trường `ADMIN_EMAIL` / `ADMIN_PASSWORD` trong `server/.env` hoặc mặc định cho môi trường dev).*

### 3. Chạy Frontend Studio (cổng `5173`)
Mở terminal thứ hai:
```bash
npm run dev
```
Truy cập `http://localhost:5173` (Vite tự proxy `/api/v1` sang `http://localhost:4000`).

---

## Kiểm thử & Build sản xuất

```bash
# Kiểm tra TypeScript & Build Frontend
npm run build

# Build Backend TypeScript
npm run server:build

# Chạy toàn bộ Unit Test Frontend (Vitest)
npm test

# Chạy toàn bộ Integration Test Backend API (Auth, RBAC, Visibility, Admin, Portal)
npm run server:test
```

---

## Phím tắt nhanh trong Studio

| Phím tắt | Chức năng |
|---|---|
| `Ctrl + K` | Mở **Trung tâm Công cụ nhanh** (tìm mọi tính năng trong 1 giây) |
| `Ctrl + S` | Lưu nhanh dự án hiện tại |
| `Ctrl + Z` / `Ctrl + Y` | Hoàn tác (Undo) / Làm lại (Redo) |
| `Ctrl + D` | Nhân bản đối tượng đang chọn |
| `Space` | Xoay thiết bị / nội thất / kết cấu đang đặt hoặc đang chọn |
| `Delete` / `Backspace` | Xóa đối tượng đang chọn |
| `V` / `H` / `W` / `R` / `D` / `N` / `M` / `P` | Chọn / Di chuyển / Vẽ tường / Phòng / Cửa đi / Cửa sổ / Đo / Ghim 3D |
| `Esc` | Đóng hộp thoại hiện tại hoặc thoát chế độ Đi bộ 3D |

---

## Deploy lên Vercel

Repository đã cấu hình sẵn `vercel.json` để triển khai đồng bộ cả **Frontend (Vite)** và **Backend Serverless API (`/api/v1/*`)**:
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Biến môi trường khuyến nghị trên Vercel:** `DATABASE_URL` (PostgreSQL), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DEFAULT_ORG_NAME`, `DEFAULT_ORG_CODE`.
