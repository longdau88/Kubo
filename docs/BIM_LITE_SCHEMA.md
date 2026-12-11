# KUBO — Đặc tả Cấu trúc Dữ liệu Lõi (BIM-lite Parametric Schema)

**Schema Version:** `1.0.0`  
**Đơn vị chuẩn nội bộ:** Mét (`m`) cho chiều dài/tọa độ, Mét vuông (`m²`) cho diện tích, Mét khối (`m³`) cho thể tích, VNĐ cho đơn giá mặc định (có thể đổi tiền tệ).  
**File chuẩn JSON Schema:** Xem [kubo-project.schema.json](file:///e:/Project/Kubo/docs/kubo-project.schema.json)

---

## 1. Triết lý Thiết kế Dữ liệu

Một lỗi phổ biến của các ứng dụng vẽ 3D đơn giản là lưu trữ dưới dạng lưới đỉnh (triangle mesh) khiến việc sửa kích thước tường hoặc bóc tách khối lượng trở nên bất khả thi.

Kubo áp dụng mô hình **BIM-lite hướng đối tượng & tham số (Parametric Object Graph)**:
1. **Dữ liệu có ngữ nghĩa (Semantic):** Tường biết mình là tường gạch 110mm hay tường 220mm; cửa sổ biết nó gắn vào tường nào (`wallId`) để tự động khoét lỗ và trừ diện tích sơn/trát.
2. **Tương thích mở rộng sang chuẩn IFC (OpenBIM):** Mỗi thực thể lõi đều ánh xạ trực tiếp sang một lớp chuẩn IFC (`IfcBuildingStorey`, `IfcWall`, `IfcDoor`, `IfcWindow`, `IfcSpace`, `IfcAnnotation`), giúp tương lai dễ dàng xuất nhập với Revit/ArchiCAD.
3. **Sẵn sàng cho Dự toán (BOQ-ready) & Thi công:** Mọi đối tượng đều có `phase` (`existing` | `demolish` | `new`) và `materialId` để phân biệt hiện trạng giữ lại, hạng mục đập phá và hạng mục xây mới.

---

## 2. Sơ đồ Quan hệ Thực thể (Entity Relationship)

```mermaid
erDiagram
    KuboProject ||--o{ FloorLevel : contains
    KuboProject ||--o{ MaterialItem : defines
    KuboProject ||--o{ UnitPriceRule : configures
    FloorLevel ||--o{ WallElement : has
    FloorLevel ||--o{ RoomSpace : detects_or_defines
    FloorLevel ||--o{ SitePin : locates
    WallElement ||--o{ OpeningElement : hosts
    WallElement }o--|| MaterialItem : uses
    RoomSpace }o--|| MaterialItem : floor_finish
```

---

## 3. Chi tiết Các Thực thể Lõi

### 3.1 `KuboProject` (Gốc dự án)
| Trường | Kiểu | Mô tả |
| :--- | :--- | :--- |
| `schemaVersion` | `string` | Phiên bản schema (ví dụ `"1.0.0"`) để hỗ trợ migration dữ liệu sau này. |
| `id` | `string (UUID)` | Định danh duy nhất dự án. |
| `name` | `string` | Tên công trình (VD: `"Căn hộ 2PN Vinhomes Q9"`). |
| `address` | `string` | Địa chỉ hiện trường. |
| `clientName` | `string` | Tên chủ đầu tư. |
| `displayUnit` | `'m' \| 'mm'` | Đơn vị hiển thị cho người dùng (dữ liệu lõi luôn là mét). |
| `currency` | `string` | Đơn vị tiền tệ (mặc định `"VND"`). |
| `floors` | `FloorLevel[]` | Danh sách các tầng trong công trình. |
| `materials` | `MaterialItem[]` | Danh mục vật liệu & đơn giá áp dụng. |
| `createdAt` / `updatedAt` | `ISO 8601 string` | Dấu thời gian phục vụ đồng bộ Offline-first. |

### 3.2 `FloorLevel` (Tầng công trình — `IfcBuildingStorey`)
- `id`: UUID tầng.
- `name`: Tên tầng (VD: `"Tầng 1"`, `"Mặt bằng căn hộ"`).
- `elevation`: Cao độ cốt sàn so với mốc `0.000` (mét).
- `defaultCeilingHeight`: Chiều cao trần mặc định của tầng (VD: `2.8` m).
- `walls`: `WallElement[]` — Danh sách các đoạn tường.
- `openings`: `OpeningElement[]` — Danh sách cửa đi, cửa sổ, lỗ mở gắn trên tường.
- `rooms`: `RoomSpace[]` — Các không gian phòng (tự phát hiện từ mạch kín tường hoặc định nghĩa thủ công).
- `pins`: `SitePin[]` — Các điểm ghim khảo sát hiện trường trong không gian 3D.

### 3.3 `WallElement` (Tường — `IfcWall`)
- `id`: UUID tường.
- `start`: `{ x: number; y: number }` — Tọa độ điểm đầu trên mặt bằng 2D (mét).
- `end`: `{ x: number; y: number }` — Tọa độ điểm cuối trên mặt bằng 2D (mét).
- `thickness`: Bề dày tường (VD: `0.11` m cho tường 10, `0.22` m cho tường 20).
- `height`: Chiều cao tường (mét, mặc định lấy theo `defaultCeilingHeight`).
- `phase`: `'existing' | 'demolish' | 'new'` — Trạng thái khảo sát/cải tạo.
- `materialId`: Mã vật liệu hoàn thiện bề mặt tường.
- `captureSource`: `'manual' | 'laser_ble' | 'lidar_ar'` — Nguồn gốc số đo (phục vụ kiểm soát sai số).

### 3.4 `OpeningElement` (Cửa đi / Cửa sổ / Ô thoáng — `IfcDoor` / `IfcWindow`)
- `id`: UUID cửa.
- `wallId`: Khóa ngoại trỏ về `WallElement.id` chứa cửa này.
- `type`: `'door' | 'window' | 'arch'`
- `offsetFromStart`: Khoảng cách từ điểm `start` của tường đến **tâm** cửa (mét).
- `width`: Chiều rộng thông thủy/ô chờ (mét).
- `height`: Chiều cao ô chờ (mét).
- `sillHeight`: Cao độ bậu cửa so với mặt sàn (`0` với cửa đi, VD `0.9` m với cửa sổ).
- `swingDirection`: `'left' | 'right' | 'sliding'` (chỉ áp dụng cho cửa đi).

### 3.5 `RoomSpace` (Không gian phòng — `IfcSpace`)
- `id`: UUID phòng.
- `name`: Tên phòng (VD: `"Phòng khách"`, `"Phòng ngủ Master"`).
- `polygon`: `Point2D[]` — Đa giác bao quanh sàn phòng (mét).
- `floorMaterialId`: Vật liệu lát sàn (gạch, sàn gỗ, bê tông mài...).
- `autoDetected`: `boolean` — Đánh dấu phòng được nhận diện tự động từ mạch tường kín.

### 3.6 `SitePin` (Ghim hiện trường 3D — `IfcAnnotation`)
- `id`: UUID điểm ghim.
- `position`: `{ x: number; y: number; z: number }` — Tọa độ 3D (`x, y` mặt bằng, `z` cao độ so với sàn).
- `category`: `'mep_electric' | 'mep_plumbing' | 'defect' | 'note' | 'photo'`
- `severity`: `'info' | 'warning' | 'critical'`
- `title`: Tiêu đề ngắn (VD: `"Vết thấm góc trần"`, `"Tủ điện tổng"`).
- `description`: Ghi chú chi tiết (hỗ trợ nhập từ giọng nói).
- `photoDataUrl`: Đường dẫn ảnh cục bộ / Cloud URL (tùy chọn).
- `createdAt`: Thời điểm ghi nhận.

---

## 4. Công thức Bóc tách Khối lượng (Automated BOQ Rules)

Từ mô hình dữ liệu trên, `BOQEngine` tính toán tự động theo công thức chuẩn xây dựng:

1. **Chiều dài đoạn tường:**
   $$L_w = \sqrt{(x_2 - x_1)^2 + (y_2 - y_1)^2}$$
2. **Diện tích tường thô (1 mặt & 2 mặt):**
   $$A_{\text{gross,1}} = L_w \times H_w, \qquad A_{\text{gross,2}} = 2 \times L_w \times H_w$$
3. **Diện tích trừ ô cửa (Openings Deduction):**
   $$A_{\text{openings}}(w) = \sum_{o \in \text{Openings}(w)} (W_o \times H_o)$$
4. **Diện tích sơn / trát hoàn thiện (2 mặt tường trừ cửa):**
   $$A_{\text{paint}}(w) = \max\big(0,\; 2 \times (L_w \times H_w - A_{\text{openings}}(w))\big)$$
5. **Thể tích khối xây tường (đã trừ lỗ mở):**
   $$V_{\text{wall}}(w) = \max\big(0,\; (L_w \times H_w - A_{\text{openings}}(w)) \times T_w\big)$$
6. **Diện tích sàn phòng (Công thức Shoelace cho đa giác kín):**
   $$A_{\text{floor}} = \frac{1}{2} \left| \sum_{i=0}^{n-1} (x_i y_{i+1} - x_{i+1} y_i) \right|$$
7. **Chiều dài len chân tường (Phào chân tường):**
   $$L_{\text{skirting}} = \sum L_{\text{perimeter}} - \sum W_{\text{door}}$$
   *(Trừ đi bề rộng các ô cửa đi có `sillHeight === 0`)*
