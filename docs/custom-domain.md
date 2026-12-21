# 腾讯云生产环境

当前部署以[腾讯云维护说明](tencent.md)为准。以下为香港部署历史记录，请勿在腾讯云执行旧站切换、清空数据或导入账号步骤。

## image meow 域名配置

香港部署的正式域名为 **`https://imagemeow.top/`**。`imagemeow.yoband.cn` 是腾讯云旧站地址。对外切换以[上线验收](production-migration.md#上线验收)为准。

## DNS 记录

在 `imagemeow.top` 当前的 DNS 管理平台配置：

| 类型 | 主机记录 | 记录值 |
| --- | --- | --- |
| A | `@` | 香港服务器的公网 IPv4，以云厂商控制台为准 |
| A | `chat` | 同一香港服务器的公网 IPv4 |
| A | `canvas` | 同一香港服务器的公网 IPv4 |

替换 `@` 指向旧主机的 A 记录。检查同名 AAAA、CNAME 和分线路解析，清理旧指向。只有香港机已配置并验证公网 IPv6 时才保留指向它的 AAAA。记录值填 IP，邮件和 Resend 的 MX、TXT 等验证记录应保留。

```bash
dig +short imagemeow.top A
dig +short imagemeow.top AAAA
dig +short chat.imagemeow.top A
dig +short canvas.imagemeow.top A
```

首次签证书前，确认公开 DNS 已指向香港服务器，且 TCP 80 可达。这里是自托管 DNS，GitHub 推送和 Sites 发布都不会替服务器改解析。

## Nginx 与 HTTPS

- Nginx 公网监听 TCP 80、443，应用后端监听 `127.0.0.1:3000`。
- Nginx 配置文件为 `/etc/nginx/sites-available/image-meow.conf`。
- `/etc/image-meow/server.env` 中的来源应为 `PUBLIC_ORIGIN=https://imagemeow.top`。
- 三个域名共用香港机上的 Node.js 后端和数据库。证书涵盖三个域名，目录为 `/etc/letsencrypt/live/imagemeow.top/`，ACME 验证目录为 `/var/www/image-meow-acme`。上线命令见[双工作区域名](ubuntu-deployment.md#双工作区域名)。
- `imagemeow.top` 显示工作区选择页。`chat.imagemeow.top` 打开对话生图，`canvas.imagemeow.top` 打开无限画布。账号、API 配置和存储额度共用，两个子域名各自保存登录状态和创作记录。

```bash
sudo nginx -t &&
systemctl is-active image-meow &&
curl --fail --silent --show-error https://imagemeow.top/healthz
```

若要让 `https://imagemeow.yoband.cn/` 或 `https://www.imagemeow.top/` 跳转到根域名，需要控制相应 DNS、配置覆盖对应域名的有效证书，再添加独立的 Nginx 跳转配置。域名切换后用户需要重新登录。

## 相关配置

- `public/workspaces.html` 是主站选择页。`public/index.html` 是两个工作区共用的页面，应用会为各工作区设置对应的 canonical 地址。
- `.openai/hosting.json` 管理 Sites 源码镜像的项目及 D1/R2 绑定，与香港站的 DNS 独立。
- [早期 Sites 迁移步骤](migration-cutover.md)与 [`site-config.json`](site-config.json) 保留历史配置。本次香港部署使用带域名参数的安装和 HTTPS 脚本。
