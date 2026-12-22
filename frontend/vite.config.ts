import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 인증서(certs/server.crt · server.key)가 있으면 개발 화면도 https 로 띄웁니다.
// 만드는 법:  .venv\Scripts\python scripts\make_cert.py
// 없으면 지금까지처럼 http 로 뜹니다. scripts/dev.ps1 · dev.sh 도 같은 기준으로
// 백엔드를 띄우므로 둘이 어긋나지 않습니다.
const cert = fileURLToPath(new URL("../certs/server.crt", import.meta.url));
const key = fileURLToPath(new URL("../certs/server.key", import.meta.url));
const tls = existsSync(cert) && existsSync(key);

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    https: tls ? { cert: readFileSync(cert), key: readFileSync(key) } : undefined,
    // 개발 중 /api 로 가는 요청은 백엔드(8000)로 넘깁니다.
    // 같은 주소에서 오가는 것처럼 보이게 해야 세션 쿠키가 정상 동작합니다.
    proxy: {
      "/api": {
        target: `${tls ? "https" : "http"}://127.0.0.1:8000`,
        changeOrigin: true,
        // 내 PC 안에서 도는 구간이고 인증서가 사내용이라, 발급처 확인은 건너뜁니다.
        secure: false,
      },
    },
  },
});
