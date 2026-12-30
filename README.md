<a id="readme-top"></a>

[![CI][ci-shield]][ci-url]
[![License][license-shield]][license-url]
[![Contributors][contributors-shield]][contributors-url]
[![Issues][issues-shield]][issues-url]

# Lyber.ai cho omp

Plugin cài được bằng một dòng `curl` cho **omp** (Oh My Pi / Paseo): dùng [Lyber.ai](https://www.lyber.ai) làm provider
(các model coding uncensored/abliterated, API tương thích OpenAI), thanh số dư credits dưới editor,
`/lyber-usage` và `/lyber-keys` để tự chuyển key (failover) khi hết credits.

**[lyber.tkerouters.tech][web-url]** · [Tài liệu Lyber][docs-url] · [Báo lỗi][bug-url] · [Đề xuất tính năng][feature-url]

> **Trạng thái:** đang chạy được. Mỗi key Lyber hiện một dòng số dư; có bao nhiêu key thì check đủ bấy nhiêu.

<details>
  <summary>Mục lục</summary>
  <ol>
    <li><a href="#về-dự-án">Về dự án</a></li>
    <li><a href="#bắt-đầu">Bắt đầu</a></li>
    <li><a href="#sử-dụng">Sử dụng</a></li>
    <li><a href="#model">Model</a></li>
    <li><a href="#credits-và-giới-hạn">Credits và giới hạn</a></li>
    <li><a href="#cách-hoạt-động">Cách hoạt động</a></li>
    <li><a href="#phát-triển">Phát triển</a></li>
    <li><a href="#đóng-góp">Đóng góp</a></li>
    <li><a href="#giấy-phép">Giấy phép</a></li>
  </ol>
</details>

## Về dự án

Plugin đăng ký provider `lyberai` trên transport `openai-completions` có sẵn của omp, gọi
`https://api.lyber.ai/v1/chat/completions` với `Authorization: Bearer lyber_prepaid_...`. Danh sách model được làm
mới từ Lyber catalog; số dư và giới hạn tháng đọc từ credits API, nhiều key được quản lý trong credential store của omp.

- Cài một lệnh: `curl -fsSL https://lyber.tkerouters.tech/install.sh | bash`.
- Provider `lyberai` với các model abliterated; `usage.fetchUsage` cấp dữ liệu cho `omp usage`.
- `fetchDynamicModels` làm mới danh sách model từ `GET /v1/models?client=coding`.
- Thanh số dư hiện **mỗi key một dòng** phía trên editor, làm mới mỗi 60 giây.
- `/lyber-usage` in số dư, giới hạn tháng và thanh theo từng key; `/lyber-keys add|remove|list` quản lý pool key.
- Key hết credits tự động bị park 15 phút, omp chuyển sang key còn credits.
- Biến môi trường: `LYBER_API_KEY`, `LYBER_BASE_URL`.
- Provider id là `lyberai` (đổi từ `lyber`): catalog của NanoGPT có model id bắt đầu bằng `lyber/` nên omp resolve nhầm sang NanoGPT. Key cũ tự migrate; config `lyber/...` tự đổi thành `lyberai/...` khi chạy lại install.sh.

### Công nghệ

- TypeScript (extension omp), chạy trên Node 22+, không có phụ thuộc runtime.
- Bash cho `install.sh` / `build-plugin.sh`.
- GitHub Actions (CI + deploy), Nginx + Cloudflare để phục vụ artifacts.

### Cấu trúc

| Thư mục | Nội dung |
| --- | --- |
| [`src/`](src/README.md) | Plugin nguồn (`src/omp/lyber.ts`) và test |
| `out/` | Artifacts đóng gói: tarball + `sha256.txt` + `manifest.json` |
| `web/` | Landing page tĩnh (HTML, CSS, JS, không cần build); xem thử: `python3 -m http.server -d web` |
| `.github/workflows/` | CI + deploy tới VPS |

## Bắt đầu

Máy chạy omp (node 22+), có key `lyber_prepaid_...` (64 ký tự hex) từ [Lyber.ai][lyber-url]:

```bash
curl -fsSL https://lyber.tkerouters.tech/install.sh | bash
```

Khởi động lại omp hoặc `/reload`, rồi thêm khóa và chọn model:

```bash
/lyber-keys add lyber_prepaid_...
/lyber-usage
omp --model lyberai/kimi-k31-pro-abliterated
```

Hoặc dùng biến môi trường thay cho `/lyber-keys`:

```bash
export LYBER_API_KEY=lyber_prepaid_...
```

Nếu artifacts ở nơi khác:

```bash
PLUGIN_BASE_URL=https://lyber.tkerouters.tech \
  curl -fsSL https://lyber.tkerouters.tech/install.sh | bash
```

## Sử dụng

| Lệnh | Công dụng |
| --- | --- |
| `/lyber-usage` | Hiện số dư, giới hạn tháng (account + key) và thanh theo từng key |
| `/lyber-keys add lyber_prepaid_...` | Thêm key vào pool failover |
| `/lyber-keys list` | Liệt kê key, đánh dấu key đang dùng |
| `/lyber-keys remove <n>` | Gỡ key theo số thứ tự |

| Biến môi trường | Công dụng |
| --- | --- |
| `LYBER_API_KEY` | Key dự phòng khi chưa lưu key nào trong omp |
| `LYBER_BASE_URL` | Đổi API base (mặc định `https://api.lyber.ai/v1`), dùng cho proxy hoặc server thử |

Mức suy luận chọn bằng thinking của omp; `--thinking off` gửi `reasoning_effort: "none"`.

## Model

Đã kiểm: ~1M context, một số model nhận ảnh, `reasoning_effort` tùy model trong `{none, low, high, xhigh, max}`.
Giá tính theo USD / 1M token (vào / ra):

| Model | Vào | Ra |
| --- | --- | --- |
| `kimi-k31-pro-abliterated` | $4.00 | $15.00 |
| `deepseek-v4.1-flash-1214-fast-abliterated` | $0.60 | $2.40 |
| `cyberseek-1214` | $0.33 | $1.33 |
| `deepseek-v4.1-flash-1214-abliterated` | $0.30 | $1.20 |
| `ergo-abliterated` | $1.10 | $3.33 |
| `qwen4-35b-a3b-abliterated` | $0.04 | $0.15 |
| `hy4.1-flash-abliterated` | $0.05 | $0.20 |

Catalog thật lấy từ `GET /v1/models?client=coding` (cần key) hoặc `GET /v1/catalog` (công khai); bảng trên chỉ là
snapshot dự phòng khi API không truy cập được.

## Credits và giới hạn

Lyber là **trả trước**: nạp credits (USDC), mỗi request bị trừ `token × giá USD/Mtok` của model.

- `GET /v1/credits` trả số dư theo **micro-USDC** (số nguyên; 1.000.000 = $1).
- `GET /v1/credits/limits` trả giới hạn chi tiêu theo tháng cho **account** và cho từng **key**.
- Lyber giữ trước (reserve) credits cho `max_tokens`, nên plugin giới hạn output mỗi request ở 32.768 token.

Thanh dưới editor: số dư còn lại của từng key; key hiện tại đánh dấu `→`; key hết credits tô đỏ.

## Cách hoạt động

Failover bằng cách **park**, không proxy:

1. Trước mỗi turn/request, plugin check số dư key đang dùng qua credits API.
2. Key hết credits (số dư = 0) bị park 15 phút (số dư đổi khi nạp thêm, nên không có giờ reset cố định).
3. omp đọc key kế tiếp còn credits; hết sạch thì bar báo tất cả key đều hết.
4. Hết credits giữa chừng: omp retry, request sau chuyển sang key khác.

Key lưu trong credential store của omp, dùng chung với `/login lyber`.

## Phát triển

```bash
cd src && node --experimental-strip-types --test test/*.test.mjs
bash build-plugin.sh    # dựng lại out/lyber-for-omp.omp.tgz (+ sha256 + manifest)
```

Merge vào `main` → GitHub Actions (`.github/workflows/ci.yml` + `deploy.yml`) tự build và rsync lên VPS.
Xem [CONTRIBUTING.md](CONTRIBUTING.md).

## Đóng góp

Đọc [CONTRIBUTING.md](CONTRIBUTING.md). Mở issue cho lỗi và tính năng, gửi PR theo template.
Lỗ hổng bảo mật: xem [SECURITY.md](SECURITY.md).

## Giấy phép

MIT — [LICENSE](LICENSE). Không liên kết chính thức với Lyber.ai.

[ci-shield]: https://img.shields.io/github/actions/workflow/status/tinhonline262/lyber-for-omp/deploy.yml?branch=main&label=ci
[ci-url]: https://github.com/tinhonline262/lyber-for-omp/actions
[license-shield]: https://img.shields.io/github/license/tinhonline262/lyber-for-omp
[license-url]: LICENSE
[contributors-shield]: https://img.shields.io/github/contributors/tinhonline262/lyber-for-omp
[contributors-url]: https://github.com/tinhonline262/lyber-for-omp/graphs/contributors
[issues-shield]: https://img.shields.io/github/issues/tinhonline262/lyber-for-omp
[issues-url]: https://github.com/tinhonline262/lyber-for-omp/issues
[web-url]: https://lyber.tkerouters.tech
[docs-url]: https://www.lyber.ai/docs
[lyber-url]: https://www.lyber.ai
[bug-url]: https://github.com/tinhonline262/lyber-for-omp/issues/new?labels=bug&template=bug.yml
[feature-url]: https://github.com/tinhonline262/lyber-for-omp/issues/new?labels=feature&template=feature.yml
