# Báo lỗ hổng

Đừng mở issue công khai. Vào tab **Security > Report a vulnerability** của repo.

Key Lyber (`lyber_prepaid_...`) được lưu trong credential store của omp (`/lyber-keys add`), không bao giờ commit vào repo.
Có thể dùng biến môi trường `LYBER_API_KEY` thay thế; đừng ghi nó vào file trong repo, log hay ảnh chụp màn hình.

Nếu lỡ commit khóa: thu hồi khóa ở Lyber.ai trước, rồi mới xử lý lịch sử git.
