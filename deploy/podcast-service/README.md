# PageSail 播客服务部署

本目录供负责部署单篇伴读和思想织锦语音服务的同学使用。下载 [播客服务部署包](PageSail-podcast-service.zip)，解压后进入 `tools/local-tts/`。包中包含服务源码、安装脚本、配置模板、访问码工具和完整部署指南。

## 部署到团队服务器

1. 准备 Linux/systemd 主机、Python 3.11、Nginx、HTTPS 域名和证书，以及已获授权的百炼和私有 OSS 配置。
2. 在解压后的 `tools/local-tts/` 执行 `sudo sh install-release.sh v1`。参照 [配置模板](../../tools/local-tts/service.env.example) 填写服务器上的 `/etc/pagesail-tts/service.env`。
3. 按 [完整部署指南](../../tools/local-tts/DEPLOY.md) 启动服务、配置 HTTPS、检查健康状态，并为平板签发访问码。解压包内也附有这份指南（`DEPLOY.md`）。
4. 把 HTTPS 服务地址和该设备的访问码交给平板使用者。在「偏好设置 → 朗读与播客 → 播客服务 → 独立播客服务」填写两项，点击「验证并启用」。打开一篇尚未生成播客的文章，生成并试听，确认命中新服务。

仓库中的 [服务源码与脚本](../../tools/local-tts/) 是部署包的来源。本包对应服务源码版本 `6afd401`。
