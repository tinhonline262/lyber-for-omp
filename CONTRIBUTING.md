# Tham gia phát triển

Viết mã trên máy của mình; không cần tài khoản trên server. Plugin không có phụ thuộc runtime, chỉ cần Node 22+.

```bash
gh repo clone tinhonline262/lyber-for-omp && cd lyber-for-omp
git switch -c fix-credits-bar origin/main    # tên nhánh theo việc đang làm
# ... sửa mã, chạy test, rồi bash build-plugin.sh để dựng lại out/ ...
git push -u origin HEAD
gh pr create --fill
gh pr checks --watch
gh pr merge --squash --auto      # tự merge khi đủ kiểm tra và lượt duyệt
```

`main` được bảo vệ: không push thẳng, PR phải qua check `build` và được code owner duyệt, chỉ squash merge.

## Trước khi gửi PR

1. Mở issue (bug hoặc feature) trước; mô tả PR ghi `Closes #số-issue`.
2. Test phải xanh và `bash build-plugin.sh` phải chạy sạch, sinh `out/lyber-for-omp.omp.tgz` mới.
3. Với thay đổi logic credits/failover/catalog: thêm ca thử trong `src/test/` và chạy test.
4. Không có khóa (`lyber_prepaid_...`), mật khẩu, ví hay dữ liệu cá nhân trong diff.
5. Tự kiểm: mỗi phần do AI viết đã đọc lại.

## Kiểm thử

Plugin là TypeScript (node 22+). Test nằm ở `src/test/`:

```bash
cd src && node --experimental-strip-types --test test/*.test.mjs
```

## Đóng gói

```bash
bash build-plugin.sh    # -> out/lyber-for-omp.omp.tgz (+ sha256.txt, manifest.json)
```

Phần `install.sh` chạy được bằng cách chấm vào scratch `HOME`:

```bash
HOME=$(mktemp -d) PLUGIN_BASE_URL=https://lyber.tkerouters.tech bash install.sh
```

Dùng `LYBER_BASE_URL` để trỏ plugin vào server giả khi thử; đừng dùng key thật trong test.

## Deploy

Merge vào `main` → GitHub Actions tự build + rsync lên VPS (xem
`.github/workflows/deploy.yml`). Secret nằm trong environment `production`. Bạn không cần quyền lên VPS để đóng góp.
