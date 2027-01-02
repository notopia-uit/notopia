---
url: /notopia/scripts/2-capstone-project.md
---
# Kịch bản Capstone 2

## 1. Chuẩn bị trước demo

* Dùng workspace demo `Notopia`
  * `ntgnguyen` main, `kevinnitro` phụ
  * kick `kevinnitro` ra trước
* Bắt đầu bằng workspace **Free, chưa có subscription hiện tại** để trình bày checkout
* Kiểm tra giá Plus/Pro, Stripe **test mode**, test webhook và quyền owner
* Theo default plan trong source, Free có 0 AI credits và không có workspace graph. Thanh toán trước phần AI và workspace graph; kiểm tra entitlement thực tế sau webhook. Nếu thanh toán không hoạt động, dùng workspace Plus/Pro dự phòng và nói rõ không demo được chuyển đổi Free → paid
* Chuẩn bị main browser `ntgnguyen`, incognito cho `kevinnitro`
* Mở sẵn
  * App: [Notopia](https://notopia.kevinnitro.id.vn/) và [Pricing](https://notopia.kevinnitro.id.vn/pricing)
  * [Authentik](https://authentik.kevinnitro.id.vn/): kiểm tra SSO, tài khoản admin
  * [Stripe Dashboard — test mode](https://dashboard.stripe.com/test/dashboard)
  * Grafana, RustFS Console, Redpanda Console và DbGate: mở URL console của môi trường trình bày, đăng nhập trước
* Thư mục `~/Downloads/notopia/`
* Chuẩn bị `interview-diagram.png`
* Kiểm tra fixture `OSI-reference-model` trong folder `OSI`, có `Encapsulation` và reference tới `DNS`, `TCP`; `powerUp-ps1` có thể được reference
* Không có folder `Templates`, setup sau

## 2. Trang chủ và pricing — chưa sign in

1. **Cửa sổ thường, chưa sign in:** mở home, giới thiệu ngắn Notopia
2. Mở **Pricing** (`/pricing`): so sánh Free, Plus, Pro, giới hạn và giá/kỳ thanh toán đang hiển thị
3. Nói: “Plan áp dụng cho workspace; giá và quyền lợi theo cấu hình hiện tại.”

## 3. Sign in, mời member và nâng plan

1. Login `ntgnguyen`
2. Chọn workspace `Notopia`
3. Vào **Workspace Settings → Members**; tìm `kevinnitro`, editor
4. **Cửa sổ incognito:** sign in bằng `kevinnitro`, mở `Notopia`
5. **Back `ntgnguyen`:** mở **Workspace Settings → Plans & billing**; thấy plan Free và quyền lợi hiện tại
6. Chọn **Yearly**, chọn **Upgrade to Pro**
7. Stripe checkout
8. Chỉ ra payer được hiển thị trong billing
   * Nói: Owner có thể quản lý billing; editor không có cùng quyền.
   * Nói: Nếu đã có recurring subscription, thay đổi plan/kỳ có thể dẫn sang **Stripe Customer Portal**, không phải checkout mới
9. Giữ `ntgnguyen` là owner để tiếp tục

## 4. Tạo note và cộng tác

1. **`ntgnguyen` — template:** tạo folder `Templates` và note `Company Template`. Thêm các mục `## Company name`, `## Website`, `## Business`; commit note

2. Chọn `Templates` làm workspace template folder

3. Tạo note `Interview at Momo`, chọn icon 💼. Dùng `/Insert template` để chèn `Company Template`; điền tên `MoMo`, website `https://momo.vn` và business `Digital payments and financial services`

4. Thêm heading `Interview preparation`; dùng slash menu tạo table có cột `Topic` và `Question`

5. `kevinnitro`: mở cùng note `Interview at Momo`; thêm `Prepare examples from previous projects.` -> Hai cursor và cập nhật trực tiếp

6. **Trở lại `ntgnguyen`:** dùng `/ai`:

   > I have an interview at MoMo tomorrow. Create Java and Spring technical interview questions and financial-services business questions. Add a table comparing the best, average, and worst time complexity of common sorting algorithms. Write Big O notation in LaTeX. Keep the response short

7. Review kết quả; dùng table of contents tới một heading; chỉ word count và character count

8. Thêm `@reference` thật tới `powerUp-ps1` và tag `#interview`.

9. Upload `interview-diagram.png`; kiểm tra ảnh ở cả hai cửa sổ

10. **`ntgnguyen`:** nhấn **Commit** `Interview at Momo`; chờ indexing, nhấn `#interview`, tìm note vừa tạo (`Interview at Momo`)

## 5. Tổ chức, search và graph

1. **`ntgnguyen`:** tạo folder `Interview` với icon 📁; chuyển `Interview at Momo` vào folder. Cho thấy tree cập nhật ở cửa sổ `kevinnitro`
2. Mở search bằng `Ctrl + K`:
   * `OSI-reference-model`: tìm theo title
   * \[Optional] `Encapsulation`: tìm theo content
   * \[Optional] `interview`: tìm tag và note; thử `interveiw` nếu đã xác nhận typo tolerance
3. Mở `OSI-reference-model`; chỉ outgoing references tới `DNS`, `TCP`, backlinks và note graph
   > Thay graph depth nếu plan cho phép
4. Mở workspace graph; enable orphan note, kéo các option (không bị reload) và chuyển 2D/3D
5. Về `Interview at Momo`; thêm `Second revision: review Spring transactions.` và commit
6. Mở revision history, preview và apply revision trước; xác nhận câu vừa thêm biến mất. Commit nội dung đã restore nếu muốn giữ lại

## 6. Workspace Assistant

1. **`ntgnguyen`:** tạo thủ công hai note ở workspace root: `Software Engineering Tips` và `DevOps Learning Roadmap`; thêm một câu ngắn và commit từng note

2. Mở Assistant, gửi:

   > Read `OSI-reference-model` and summarize the seven layers in three short points. Tell me which notes it mentions about networking. Keep the response short

3. Approve các server tool được yêu cầu; xem câu trả lời.
   * Explain: Assistant đọc indexed content, có thể trễ sau commit

4. Gửi riêng:

   > Open `Software Engineering Tips` and add five short, practical technical interview preparation tips. Keep the response short

   Review thay đổi → **Accept** → **Commit**

5. Gửi riêng:

   > Open `DevOps Learning Roadmap` and add five short topics a software engineer should learn, including CI/CD and monitoring. Keep the response short

   Review → **Accept** → **Commit**

6. Gửi `Move Software Engineering Tips & DevOps Learning Roadmap to the Interview folder. Keep the response short.`; approve lookup nếu được hỏi, xem move preview và xác nhận

7. `kevinnitro`: thấy shared history chat AI

8. Nói ngắn
   * Assistant có thể search, read, mở note có sẵn để edit và đề xuất từng move
   * Chưa có create-note tool, delete, workspace mutate...

## 7. Theme, trash và export

1. **`ntgnguyen`:** đổi light/dark theme
2. Tạo `Demo Trash` (folder) và note `Temporary Interview Note`; chuyển folder vào Trash. Vào **Settings → Trash**, chỉ folder và note, rồi restore folder
3. **Export:** vào **Settings → General → Export workspace (.zip)**. Khi lưu, chọn `~/Downloads/notopia/`; mở thư mục đó để chỉ file ZIP
4. Show `Interview at Momo` nvim (Shift + middle click 3)

## 8. External services

1. **RustFS Console:**
   * Tìm bucket và object `interview-diagram.png`
2. **Grafana:** chọn khoảng thời gian vừa demo:
   * **Metrics:** mở dashboard service, xem request rate, error
   * **Logs:** lọc log Document theo thời gian; tìm note ID nếu log có trường này
   * **Trace:**: Pick cái commit
     * \~mở Tempo, tìm service `notopia-edge.notopia` và xem một trace request tới Document. Mở liên kết log–trace nếu có~
3. **Redpanda Console:** mở topic `events.integration.document.document.committed`; tìm event của note demo theo thời gian và note ID nếu có
4. **DbGate**

## Nguồn và phạm vi kiểm chứng

* Frontend pricing/billing: `apps/web/app/(marketing)/pricing/`, `packages/ui/src/components/billing/`, `packages/ui/src/hooks/use-workspace-billing.ts`
* Billing default plans và payer: `internal/billing/domain/plan.go`, `internal/billing/app/q_claimpayer.go`
* AI: `apps/ai/src/ai/tools/tool-registry.ts`, `apps/ai/HOW_TO_ADD_TOOLS.md`
* Commit/indexing: `docs/src/services/document/flows.md`; fixtures: `internal/notefixturegen/fixtures.gen.sql`, `apps/document/database/fixture-data/4d4062fe-415f-5e82-9b9e-838e2c337aad.md`
* Báo cáo: `docs/src/reports/2026-12-28-detail.md`, `../report/src/chapter4/index.typ`, `../report/src/chapter5/index.typ`
* Đây là kịch bản dựa trên source, không phải xác nhận deployment live. Kiểm tra URL console, dữ liệu, quyền, Stripe và tích hợp khi rehearsal
