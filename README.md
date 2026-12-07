# 页航 PageSail

页航是基于知境 ReadVerse 继承开发的移动端阅读项目。初始版本将导入、阅读、历史资料联想和问答放在同一个阅读流程中。导入、问答、音频和检索的可用性取决于部署配置、网络、端侧模型及目标设备。

2026 年 12 月的云端小样本验收覆盖了健康检查、文本和 PDF、向量检索和重排、当前文档流式问答及部分设备隔离。新 APK、完整端云同步、离线模型和音频等能力仍有待验项。参见[实施验收](docs/deployment/05_后端部署实施与验收报告.md)及[客户端联调](docs/deployment/06_客户端联调与团队交付说明.md)。

## 架构和目录

| 路径 | 内容 |
| --- | --- |
| [frontend](frontend/) | React、TypeScript、Vite，包含阅读器、IndexedDB 本地数据、关键词检索及 Transformers.js MiniLM 端侧运行时 |
| [frontend/android](frontend/android/) | Capacitor Android 工程和 BlueLM 原生接入，应用 ID 沿用 `com.readverse.app` |
| [backend](backend/) | Python、FastAPI、Uvicorn，使用 Supabase/PostgreSQL 保存业务数据、ChromaDB 保存云端向量，按功能接入百炼与 MinerU |
| [backend/migrations](backend/migrations/) | Supabase 数据库 SQL 迁移 |
| [deploy](deploy/) | 容器配套说明、Nginx、ACME、Certbot 续期钩子和 Supabase 授权 |
| [docs](docs/) | 上下文、专项源码调查、验收资料和候选设计 |

## 本地开发

前端推荐 Node.js 22 或更高的兼容 LTS，使用仓库中的 npm 锁文件。在 PowerShell 中执行：

```powershell
Set-Location frontend
npm ci
Copy-Item .env.example .env.local
npm run dev
```

默认访问 Vite 的 5173 端口。清空 `VITE_API_BASE_URL` 时，通过 `VITE_BACKEND_PROXY_TARGET` 代理 API，默认上游为 `http://localhost:8000`。使用已有部署时，从部署维护者处取得当前 HTTPS 入口，在前端本地环境文件中设置该代理目标，路径中省略 `/api`。如改用 `VITE_API_BASE_URL` 发直连请求，浏览器 Origin 还需符合后端 CORS 配置。客户端按现有逻辑初始化自己的设备身份，常规联调请保留 `VITE_DEVICE_UUID` 为空。

从仓库根目录另开终端准备本地后端。Python 3.12 与历史容器基线一致：

```powershell
Set-Location backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -c constraints-deploy.txt
Copy-Item .env.example .env
# 编辑 backend/.env，使用独立开发项目的 Supabase URL 和服务端密钥
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

独立数据库按 001–013 应用迁移，实际授权要求见[部署说明](deploy/README.md)。后端密钥只放在服务端环境。付费或会写入的调用由团队按授权、预算及测试数据范围安排。

## Android 构建及云端接入

安装 Android Studio、Android SDK Platform 36 和 JDK 21，使用工程自带的 Gradle Wrapper。构建前检查 `CAPACITOR_DEV_SERVER_URL` 未指向开发服务器。在 `frontend` 中完成 `npm ci` 后，以下命令使用带证书的团队 HTTPS 入口构建调试包：

```powershell
Set-Location frontend
$env:VITE_API_BASE_URL = 'https://<团队提供的后端主机>'
Remove-Item Env:CAPACITOR_DEV_SERVER_URL -ErrorAction SilentlyContinue
npm run build
npm run cap:sync
Set-Location android
.\gradlew.bat :app:assembleDebug
```

按实际入口替换主机，路径中省略 `/api`。调试 APK 输出在 `frontend/android/app/build/outputs/apk/debug/`。本地调试预设 `build:android:offline*` 会覆盖远程地址。真机 HTTPS、请求头、CORS、流式与上传检查见[联调清单](docs/deployment/06_客户端联调与团队交付说明.md)。

现有 Gradle 配置引用 `llm-sdk-release.aar` 和 `aisdk-cms-local-1.0.0.0.aar`，通常从 `frontend/android/app/libs/` 加载。依赖没有随 Git 分发，干净克隆需要由有授权的维护者提供兼容 SDK。SDK、包含该 SDK 的 APK 的分发许可及目标机支持范围仍需确认。BlueLM 与 MiniLM 是两套依赖，后者的端侧向量模型通过应用资源管理下载。

## 部署和协作

- Docker 与主机配置入口见[后端部署说明](deploy/README.md)，历史记录和角色阅读顺序见[技术文档索引](docs/README.md)。
- 开发使用独立分支，团队通过 Pull Request 审查。改动涉及 API、数据库、设备身份、部署或数据迁移时，先说清对客户端、测试环境和旧数据的影响。
- 在变更中记录实际验证及待验证项。更新受影响的技术文档。使用 [AGENTS.md](AGENTS.md) 约定 AI 助手的工作范围。
