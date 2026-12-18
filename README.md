# AI 3D Model Splitter - Công Cụ Phân Cắt Mô Hình 3D Thông Minh

Ứng dụng web chuyên nghiệp cho phép cắt, chia, tô màu và xuất file mô hình 3D (STL, OBJ, 3MF) phục vụ in 3D nhiều màu, nhiều vật liệu.

## ✨ Tính Năng Chính

### 🤖 Phân Cắt Tự Động AI (AI Auto-Split)
- Nhận diện kích thước bàn in 3D (Ender-3, Bambu Lab, CR-10, Voron...)
- Tự động chia mô hình lớn thành các khối nhỏ vừa khổ in
- Tối ưu số lượng lần in và vật liệu

### ✂️ Cắt Thủ Công Theo Mặt Phẳng (Manual Plane Cut)
- Cắt theo 3 trục: X, Y, Z
- Điều chỉnh vị trí cắt (Offset) và góc xoay mặt cắt (Angle) real-time
- Xem trước mặt phẳng cắt trong viewport 3D

### 🎨 Quản Lý Màu Sắc & Vật Liệu
- Gán màu riêng cho từng phần sau khi cắt
- Hỗ trợ in đa vật liệu / đa màu (MMU, IDEX, Tool Changer)

### 🧩 Tạo Khớp Ghép Thông Minh (Assembly Pins)
- Thêm chốt trụ (Cylinder) hoặc chốt vuông (Cube) tự động
- Hỗ trợ lắp ráp chính xác sau khi in 3D

### 📤 Xuất File Đa Định Dạng
- **STL** (Binary) - Tương thích mọi slicer (Cura, PrusaSlicer, Bambu Studio...)
- **OBJ** - Giữ nguyên thông tin màu sắc, vật liệu
- (Mở rộng) 3MF - Gói nhiều phần trong 1 file duy nhất

## 🛠️ Công Nghệ Sử Dụng
- **Three.js (r160)** - Render 3D WebGL hiệu năng cao
- **ES Modules** - Kiến trúc module hiện đại, không cần build
- **Bootstrap 5** - UI responsive, tối ưu dark mode
- **GitHub Pages** - Triển khai miễn phí, HTTPS tự động

## 🚀 Cách Sử Dụng

1. **Mở trình duyệt**: Truy cập link GitHub Pages (xem phần Deploy)
2. **Nhập mô hình**: Kéo thả file `.stl` hoặc `.obj` hoặc bấm "Tải mẫu Demo"
3. **Chọn chế độ**:
   - **AI Split**: Chọn kích thước bàn in → bấm "AI Phân Chia Theo Khổ In"
   - **Cắt tay**: Chọn trục X/Y/Z → kéo thanh Offset/Góc → bấm "Thực Hiện Cắt"
4. **Tùy chỉnh**: Đổi màu từng phần, thêm chốt ghép
5. **Xuất file**: Bấm "Xuất Tất Cả File (STL)" để tải về các file .stl riêng biệt

## 📂 Cấu Trúc Dự Án
```
3d-model-splitter/
├── index.html      # Giao diện chính (HTML + Bootstrap + CSS)
├── app.js          # Logic Three.js, AI Split, Export (ES Module)
└── README.md       # Tài liệu này
```

## 🔧 Phát Triển Mở Rộng (Roadmap)
- [ ] Thêm Boolean Operations (CSG) thực sự (ThreeCSG)
- [ ] Hỗ trợ xuất 3MF chuẩn ISO/ASTM (zip + XML)
- [ ] Tích hợp Web Worker cho Boolean phức tạp
- [ ] Cắt theo đường cong (Spline Cut)
- [ ] Tự động tạo support structure cho từng phần
- [ ] Tính toán thời gian in & vật liệu từng phần

## 📄 License
MIT License - Tự do sử dụng, sửa đổi, phân phối.

---
**Tác giả**: Công cụ được tạo bởi AI Assistant (LaLaco)  
**Ngôn ngữ**: Tiếng Việt  
**Phiên bản**: 1.0.0