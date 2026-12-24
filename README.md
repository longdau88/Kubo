# KUBO Studio — On-site 3D Construction Survey & BIM-lite BOQ Platform

**Kubo** (*từ Cube*) là nền tảng khảo sát công trình, dựng mô hình 3D tại chỗ và bóc tách khối lượng dự toán (BOQ) tự động theo mô hình dữ liệu **BIM-lite**, xây dựng đa nền tảng **Web + Mobile/Tablet (Capacitor)** từ một mã nguồn duy nhất.

## Tính năng nổi bật (MVP / POC)

- **Smart Sketch 2D → Auto 3D:** Vẽ mặt bằng trực quan trên lưới tọa độ, tự bắt điểm đầu tường/ngã ba chữ T, khóa góc 90°/45°, kéo chỉnh kích thước chính xác từng `mm`.
- **Mô hình 3D thời gian thực (Three.js):** Tự dựng tường có bề dày, khoét lỗ cửa đi/cửa sổ thật kèm khung cửa & kính bán trong suốt, tự tạo sàn phòng kín theo vật liệu.
- **Quét Camera 3D & Bộ chuẩn hóa `RoomScanNormalizer`:**
  - Tích hợp **Capacitor** cùng khung plugin native cho **Apple RoomPlan (LiDAR — Swift)** và **Google ARCore (Kotlin)**.
  - Bộ lõi `RoomScanNormalizer` tự xoay thẳng trục X/Y, nắn tường vuông góc 90°, khép kín góc hở LiDAR và đọc trực tiếp file JSON `CapturedRoom` từ Apple RoomPlan.
- **Bóc tách khối lượng & Dự toán trực tiếp (Live BOQ):** Tự tính diện tích sàn (`m²`), sơn tường 2 mặt đã trừ ô cửa (`m²`), khối xây (`m³`), len chân tường (`m`), số lượng cửa và tổng dự toán VNĐ (cho phép sửa đơn giá trực tiếp).
- **Công trường Offline-First & Xuất file chuẩn ngành:** Chế độ **Ngoài trời (Sunlight Mode)** tương phản cao, mô phỏng **Thước Laser BLE**, tự lưu dự án/bản nháp trên thiết bị để khôi phục sau khi tải lại, xuất **AutoCAD `.DXF`**, **Excel `.xlsx`**, **`.CSV`** và **`.kubo.json`**. Bản sửa của dự án Cloud được giữ trên thiết bị cho đến khi đồng bộ lên Cloud.
- **Bảng vật tư thi công (BOM):** Chọn từng vật tư hoặc nhóm đang lọc trước khi xuất Excel `.xlsx`, CSV, JSON hoặc in/PDF.

## Tài liệu kỹ thuật

- [PRD & Kiến trúc hệ thống](docs/PRD_AND_ARCHITECTURE.md)
- [Đặc tả Cấu trúc Dữ liệu BIM-lite](docs/BIM_LITE_SCHEMA.md) & [JSON Schema](docs/kubo-project.schema.json)
- [Hướng dẫn đóng gói Mobile Native (Capacitor + RoomPlan/ARCore)](docs/MOBILE_NATIVE_SETUP.md)

## Chạy cục bộ (Local Development)

```bash
npm install
npm run dev
```

Kiểm thử & Build sản xuất:

```bash
npm test
npm run build
```

## Deploy nhanh lên Vercel

Import trực tiếp repository này trên [Vercel](https://vercel.com) (đã cấu hình sẵn `vercel.json` cho Vite):
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
