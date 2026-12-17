# Bầu Cua Lab

https://baucua.tanninh.id.vn — lắc bát bầu cua 3D, máy "nhìn xuyên bát" đoán ba mặt ngửa bằng cách mô phỏng trước chuyển động của xúc xắc.

- `game/sim.js` vật lý (cannon-es) dùng chung cho trang, worker dự đoán và test node.
- `game/predictor.js` Web Worker: nhận trạng thái xúc xắc (có nhiễu như cảm biến) → chạy 40 tương lai → phân bố mặt ngửa.
- Chơi bằng điểm ảo, không quy đổi tiền.

Test: `node test/sim-bench.js 30 6` (độ chính xác theo thời gian quan sát), `node test/e2e.js <url> <outdir>` và `node test/accuracy.js 12` (Chromium, cần playwright-core).

Nguồn: three.js r186 (MIT), cannon-es 0.20 (MIT), font Be Vietnam Pro + Playfair Display (OFL). Hình 6 con vật vẽ bằng AI (Gemini) theo phong cách tranh Đông Hồ; hình vẽ bằng code trong `faces.js` là dự phòng.
