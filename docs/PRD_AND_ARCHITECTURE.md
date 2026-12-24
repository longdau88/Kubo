# KUBO — Tài liệu Đặc tả Sản phẩm (PRD) & Kiến trúc Hệ thống

**Phiên bản:** 1.0 (MVP Cross-Platform Blueprint)  
**Tên sản phẩm:** **Kubo** *(On-site Spatial Survey, 3D Design & BIM-lite Platform)*  
**Nền tảng ưu tiên MVP:** Web (Desktop/Browser) + Mobile/Tablet (iOS/iPadOS/Android) song song  

---

## 1. Tầm nhìn & Định vị Sản phẩm

### 1.1 Tầm nhìn
Biến quá trình khảo sát hiện trạng công trình từ **ghi chép thủ công rời rạc** thành **một mô hình không gian 3D có cấu trúc ngay tại hiện trường**, dùng làm nguồn dữ liệu duy nhất (*Single Source of Truth*) cho toàn bộ vòng đời dự án:

> **Khảo sát hiện trạng → Dựng & Thiết kế 3D tại chỗ → Bóc tách khối lượng & Dự toán (BOQ) → Quản lý thi công & Nghiệm thu**

### 1.2 Đối tượng người dùng mục tiêu
1. **Kiến trúc sư & Thiết kế nội thất:** Cần đo đạc nhanh căn hộ/nhà phố/văn phòng, dựng khối 3D ngay để tư vấn chủ đầu tư, xuất DXF/3D về hoàn thiện hồ sơ.
2. **Kỹ sư khảo sát & Nhà thầu cải tạo:** Cần độ chính xác cao (kết hợp thước Laser Bluetooth), chụp ảnh định vị hệ thống điện nước (MEP), hư hỏng hiện trạng và ra dự toán sơ bộ nhanh để chốt hợp đồng.
3. **Chủ đầu tư (Giai đoạn mở rộng):** Xem mô hình 3D trực quan trên Web Portal không cần cài app, theo dõi bảng dự toán và tiến độ thi công.

### 1.3 Chỉ số thành công (KPIs cho MVP)
- Giảm **≥ 50%** thời gian từ lúc khảo sát thực địa đến khi có bản vẽ mặt bằng 2D + mô hình 3D sơ bộ.
- **0% mất dữ liệu** khi làm việc ở công trình không có kết nối Internet (Offline-first).
- Tự động tính đúng **100%** diện tích sàn, diện tích tường (đã trừ cửa đi/cửa sổ), chu vi phào chỉ theo thời gian thực khi người dùng chỉnh kích thước.

---

## 2. Phạm vi Tính năng & Lộ trình (Product Roadmap)

### 2.1 Giai đoạn 1 — MVP (Web + Mobile/Tablet song song)
| Nhóm tính năng | Mô tả chi tiết | Ưu tiên |
| :--- | :--- | :---: |
| **Smart Sketch 2D → Auto 3D** | Vẽ tường liên tiếp trên lưới tọa độ (hỗ trợ bắt điểm đầu/cuối, khóa góc vuông 90°/45°), tự động dựng khối 3D theo chiều cao tầng & bề dày tường. | P0 |
| **Chỉnh sửa tham số chính xác** | Chạm vào tường để nhập trực tiếp chiều dài (mm/m), độ dày, chiều cao; kéo chỉnh nút giao tường. | P0 |
| **Đặt cửa đi & cửa sổ (Openings)** | Gắn cửa đi, cửa sổ lên tường; tự động khoét lỗ thật trên mô hình 3D và tự trừ diện tích khi bóc tách. | P0 |
| **Ghim dữ liệu hiện trường (Site Pins)** | Đánh dấu vị trí MEP (ổ điện, cấp thoát nước), vết thấm/nứt, cao độ trần bằng tọa độ 3D kèm ảnh/ghi chú/phân loại mức độ. | P0 |
| **Bóc tách khối lượng trực tiếp (Live BOQ)** | Tự động tính diện tích sàn ($m^2$), diện tích sơn/trát 2 mặt tường đã trừ cửa ($m^2$), thể tích tường xây ($m^3$), dài len chân tường ($m$), số lượng cửa và tổng dự toán sơ bộ (VNĐ). | P0 |
| **Chế độ Ngoài trời (Sunlight Mode)** | Giao diện tương phản cao dành riêng cho thao tác dưới ánh nắng công trường; tối ưu nút chạm ≥ 44px cho Mobile/Tablet. | P1 |
| **Lưu trữ Offline & Xuất file ngành** | Tự lưu dự án/bản nháp Cloud trên thiết bị để khôi phục sau khi tải lại hoặc đóng đột ngột; bản nháp Cloud được giữ đến khi đồng bộ. Xuất `.kubo.json`, `.DXF`, `.xlsx` và `.CSV`. | P0 |
| **Cầu nối cảm biến Native (Capacitor)** | Plugin kết nối thước đo Laser Bluetooth (BLE GATT cho Bosch/Leica/Mileseey) và quét nhanh LiDAR/AR (ARKit RoomPlan / ARCore Depth) trên iOS/Android. | P1 |

### 2.2 Giai đoạn 2 — Thiết kế & Dự toán Chuyên sâu
- Thư viện nội thất & thiết bị 3D parametric (tủ bếp, giường, thiết bị vệ sinh).
- Quản lý nhiều tầng (Multi-floor), cầu thang, dầm/cột kết cấu.
- Bộ định mức vật tư & đơn giá theo vùng miền/nhà thầu, xuất hồ sơ báo giá PDF có thương hiệu doanh nghiệp.
- Xuất `.GLTF` / `.USDZ` (xem AR trực tiếp trên iPhone/iPad).

### 2.3 Giai đoạn 3 — Quản lý Công trình & Cộng tác Đám mây
- Đồng bộ nhóm theo thời gian thực (CRDT / PowerSync).
- Chế độ so sánh **Hiện trạng (As-is) ↔ Thiết kế (To-be) ↔ Thực tế thi công**.
- Nhật ký công trình theo mốc thời gian, danh sách lỗi nghiệm thu (Snag list) gắn vào mô hình 3D, Web Portal chia sẻ cho Chủ đầu tư.

---

## 3. Kiến trúc Hệ thống Đa nền tảng (Cross-Platform Architecture)

Để triển khai **Web + Mobile/Tablet song song** với 1 đội ngũ gọn nhẹ nhưng vẫn đảm bảo hiệu năng 3D và khả năng mở rộng lâu dài, Kubo áp dụng kiến trúc **Shared TypeScript Core + WebGL/Three.js Engine + Native Capacitor Shell**.

```mermaid
flowchart TD
    subgraph Clients["Tầng Ứng dụng Đa nền tảng (1 Codebase UI & Engine)"]
        Web["Web App / PWA (Desktop & Browser)"]
        Mobile["Mobile & Tablet App (iOS / iPadOS / Android via Capacitor)"]
    end

    subgraph Presentation["Tầng Giao diện & Đồ họa (React + Tailwind + Three.js)"]
        UI["Responsive CAD UI (8pt Grid, Sunlight Mode, Touch ≥44px)"]
        View2D["2D Smart Sketch Canvas (Snap, Ortho, Dimensions)"]
        View3D["3D Interactive Viewport (Three.js, Cutouts, Orbit, Pins)"]
        BOQUI["Live BOQ & Cost Estimator Panel"]
    end

    subgraph Core["Kubo Shared Core Engine (Pure TypeScript - Độc lập UI)"]
        Schema["BIM-lite Parametric Schema"]
        Geom["Geometry & Room Detection Engine"]
        BOQ["Quantity Takeoff (BOQ) Calculator"]
        Exp["Exporters (DXF, GLTF, CSV, PDF, JSON)"]
    end

    subgraph NativeBridge["Tầng Cảm biến Native (Capacitor Plugins)"]
        BLE["Bluetooth BLE Laser Meter (Bosch / Leica / Mileseey)"]
        AR["LiDAR / AR Capture (ARKit RoomPlan / ARCore)"]
        Cam["Native Camera & Voice-to-Text"]
    end

    subgraph Storage["Tầng Lưu trữ Offline-First & Cloud Sync"]
        LocalDB["Local Storage (IndexedDB / SQLite)"]
        Sync["Sync Engine (Delta Sync / Conflict Resolution)"]
        Cloud["Backend API (PostgreSQL + S3/R2 Media Storage)"]
    end

    Web --> Presentation
    Mobile --> Presentation
    Mobile --> NativeBridge
    NativeBridge --> Core
    Presentation --> Core
    Core --> LocalDB
    LocalDB <--> Sync
    Sync <--> Cloud
```

### 3.1 Lý do chọn Kiến trúc này
1. **Tách biệt hoàn toàn `Core Engine` khỏi lớp hiển thị (`src/core/`):** Toàn bộ thuật toán hình học, tính diện tích phòng, trừ ô cửa, tính dự toán và xuất DXF là Pure TypeScript không phụ thuộc React hay DOM. Nhờ đó sau này có thể chạy chính bộ engine đó trên Node.js Backend (xuất báo cáo hàng loạt, kiểm tra dự toán server-side) hoặc Web Worker.
2. **Một mã nguồn cho cả Web, Tablet và Mobile:** Dùng React + Vite + TailwindCSS + Three.js cho Web/PWA, đóng gói thành ứng dụng native iOS/Android bằng **Capacitor** để gọi trực tiếp API hệ điều hành (LiDAR, BLE, Camera, Filesystem).
3. **Offline-First từ ngày đầu:** Mọi thao tác vẽ, ghi chú, chụp ảnh đều ghi thẳng vào Local DB trước (latency = 0ms), sau đó mới đẩy đồng bộ nền lên Cloud khi công trình có mạng.

### 3.2 Chiến lược Đồng bộ & Dữ liệu Đám mây (Cho Giai đoạn 2–3)
- **Structured Data (Project/Walls/Openings/BOQ):** Lưu JSONB / bảng quan hệ trên PostgreSQL (Supabase hoặc NestJS + Prisma) với cơ chế versioning (`schemaVersion`, `revision`, `updatedAt`).
- **Binary Assets (Ảnh chụp hiện trường, file quét Point Cloud):** Lưu trên Object Storage (Cloudflare R2 / AWS S3), nén ảnh WebP tại client trước khi upload để tiết kiệm băng thông 4G công trường.

---

## 4. Yêu cầu Phi chức năng (Non-Functional Requirements)

- **Hiệu năng đồ họa:** Giữ ổn định ≥ 60 FPS trên Desktop/iPad và ≥ 30 FPS trên thiết bị di động tầm trung với mô hình ≤ 300 đoạn tường & 100 vật thể nội thất.
- **Độ chính xác hình học:** Lưu tọa độ chuẩn nội bộ theo đơn vị **mét (`m`)** với độ chính xác dấu phẩy động đến **0.001 m (1 mm)**; giao diện cho phép chuyển đổi hiển thị `m` hoặc `mm`.
- **Trải nghiệm công trường (Field Ergonomics):**
  - Toàn bộ nút điều khiển trên màn hình cảm ứng tuân thủ tối thiểu `44×44px` và hệ thống lưới `8pt`.
  - Hỗ trợ thao tác Undo/Redo không giới hạn phiên làm việc.
  - Có chế độ tương phản cao (*Sunlight Mode*) giảm chói khi đứng ngoài trời.
