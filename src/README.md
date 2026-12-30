# lyber-for-omp

Extension [omp](https://github.com/oh-my-pi) cho [Lyber.ai](https://www.lyber.ai): provider `lyber` (API tương thích OpenAI,
`https://api.lyber.ai/v1/chat/completions`) với các model coding abliterated, thanh số dư credits, `/lyber-usage` và
`/lyber-keys` để failover nhiều key.

Không liên kết chính thức với Lyber.ai. Extension omp chạy với quyền của người dùng; hãy đọc mã trước khi cài.

## Yêu cầu

- omp và Node.js 22.19+.
- Key `lyber_prepaid_...` từ [Lyber.ai](https://www.lyber.ai) với credits trả trước.

## Cài đặt

```console
curl -fsSL https://lyber.tkerouters.tech/install.sh | bash
```

Khởi động lại omp hoặc `/reload`, rồi:

```console
/lyber-keys add lyber_prepaid_...
omp --model lyber/<id>
```

Ví dụ `omp --model lyber/kimi-k31-pro-abliterated`. Hoặc đặt `LYBER_API_KEY`.

## Lệnh

| Lệnh | Công dụng |
| --- | --- |
| `/lyber-usage` | Số dư, giới hạn tháng, thanh theo từng key |
| `/lyber-keys add lyber_prepaid_...` | Thêm key |
| `/lyber-keys list` | Liệt kê key |
| `/lyber-keys remove <n>` | Gỡ key |

`LYBER_BASE_URL` đổi API base (mặc định `https://api.lyber.ai/v1`). `omp usage` cũng hiện số dư Lyber.

## Model

Danh sách làm mới từ `GET /v1/models?client=coding`; fallback gồm `kimi-k31-pro-abliterated` ($4/$15),
`deepseek-v4.1-flash-1214-fast-abliterated` ($0.60/$2.40), `cyberseek-1214` ($0.33/$1.33),
`deepseek-v4.1-flash-1214-abliterated` ($0.30/$1.20), `ergo-abliterated` ($1.10/$3.33),
`qwen4-35b-a3b-abliterated` ($0.04/$0.15), `hy4.1-flash-abliterated` ($0.05/$0.20) — USD / 1M token (vào/ra).
~1M context, một số model nhận ảnh.

## Credits

Trả trước: số dư `GET /v1/credits` tính bằng micro-USDC (1.000.000 = $1); giới hạn tháng ở `GET /v1/credits/limits`.
Key hết credits bị park 15 phút và omp chuyển sang key khác.

## Phát triển

```console
node --experimental-strip-types --test test/*.test.mjs
```

Xem [CONTRIBUTING.md](../CONTRIBUTING.md). Tài liệu Lyber: <https://www.lyber.ai/docs>.

## License

[MIT](LICENSE)
