# 腾讯云生产环境

当前部署以[腾讯云维护说明](tencent.md)为准。以下为香港部署历史记录，请勿在腾讯云执行旧站切换、清空数据或导入账号步骤。

## Ubuntu 24.04 自托管部署

香港服务器的正式域名为 **`https://imagemeow.top/`**。香港机直接从 GitHub `main` 拉取源码，运行 Node.js 24、Nginx、systemd 和本机 SQLite。迁移和上线状态见[生产迁移记录](production-migration.md)，日常维护见[源码同步说明](source-sync.md)。

## 全新实例首次安装

在香港机准备 Node.js 24、Nginx、Git、curl 和 Certbot。安装器与 systemd 都使用 `/usr/bin/node`。先运行 `/usr/bin/node --version` 并确认输出为 `v24.x.x`。报 `Install Node.js 24 first.` 时，可在 Ubuntu 24.04 使用 [NodeSource 的 APT 源](https://www.nodesource.com/blog/Update-Node.js-versions-on-linux)安装：

```bash
sudo apt-get update &&
sudo apt-get install -y ca-certificates curl gnupg &&
node_setup=$(mktemp /tmp/image-meow-node24.XXXXXX) &&
curl -fsSL https://deb.nodesource.com/setup_24.x -o "$node_setup" &&
sudo bash "$node_setup" &&
sudo apt-get install -y nodejs nginx git certbot &&
/usr/bin/node --version
```

香港机的防火墙或安全组对外开放 TCP 80、443。后端 3000 端口仅监听本机，保留已有 SSH 管理入口。

```bash
sudo git clone --branch main https://github.com/yunjingliu07-beep/jituAPI_GUI_interface.git /opt/image-meow &&
cd /opt/image-meow &&
sudo git rev-parse HEAD
```

如需和旧站运行同一版，先记录旧站提交，核对它在 GitHub `main` 的历史中。仅在全新克隆时，可以用 `sudo git reset --keep <旧站提交SHA>` 定位到该版本。若 `/opt/image-meow` 已存在，先检查其中的 Git 状态、远端和版本，保留已有文件。私有仓库认证见[源码同步说明](source-sync.md#核对香港服务器的拉取地址)。

```bash
cd /opt/image-meow &&
sudo bash deploy/ubuntu/install.sh imagemeow.top
```

安装器创建专用服务账号，初始化空库，设置 `PUBLIC_ORIGIN=https://imagemeow.top`，并为新实例生成独立的 `API_VAULT_KEY`。健康检查成功时输出 `{"ok":true}`。HTTP 首页显示 `HTTPS setup pending.` 时，Nginx 已提供证书验证入口。首次从腾讯云切换时，按[迁移说明](production-migration.md)导入账号，再对外启用站点。注册与密码找回的邮件配置见 [Resend 指南](resend-email.md)。

## 生产域名与 HTTPS

1. 在 `imagemeow.top` 的 DNS 管理平台将 `@`、`chat` 和 `canvas` 的 A 记录指向香港机公网 IPv4，核对 AAAA 和邮件记录。详见[域名配置](custom-domain.md)。
2. 确认公网能访问 Nginx 的 TCP 80。在香港机开放证书验证路径并签发证书：

```bash
cd /opt/image-meow &&
sudo bash deploy/ubuntu/enable-https.sh imagemeow.top --stage-workspaces &&
sudo certbot certonly --webroot -w /var/www/image-meow-acme \
  --cert-name imagemeow.top -d imagemeow.top -d chat.imagemeow.top -d canvas.imagemeow.top
```

3. 在账号导入完成且已准备对外开放后，启用 HTTPS：

```bash
cd /opt/image-meow &&
sudo bash deploy/ubuntu/enable-https.sh imagemeow.top --workspaces &&
sudo systemctl start image-meow &&
curl --fail --silent --show-error https://imagemeow.top/healthz
```

4. 安装证书续期后的重载钩子，并检查续期：

```bash
sudo install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy &&
sudo install -m 0755 /opt/image-meow/deploy/ubuntu/reload-nginx.sh /etc/letsencrypt/renewal-hooks/deploy/image-meow-nginx &&
sudo certbot renew --dry-run &&
systemctl list-timers certbot.timer
```

启用后按[上线验收](production-migration.md#上线验收)检查登录、权限、邮件和实际生图。

## 双工作区域名

先按[域名配置](custom-domain.md#dns-记录)将 `chat` 和 `canvas` 解析到香港服务器。保留现有根域名记录和 `PUBLIC_ORIGIN=https://imagemeow.top`。新版使用现有数据库，通过迁移为两个工作区划分创作记录。

在香港机拉取代码后，开放两个子域名的 HTTP 验证入口，扩展当前证书，再启用三个域名的 HTTPS：

```bash
cd /opt/image-meow &&
sudo git pull --ff-only origin main &&
sudo bash deploy/ubuntu/enable-https.sh imagemeow.top --stage-workspaces &&
sudo certbot certonly --webroot -w /var/www/image-meow-acme \
  --cert-name imagemeow.top --expand \
  -d imagemeow.top -d chat.imagemeow.top -d canvas.imagemeow.top &&
sudo bash deploy/ubuntu/enable-https.sh imagemeow.top --workspaces &&
sudo bash deploy/ubuntu/update.sh
```

已经启用三个域名的服务器，按下方的迁移更新流程拉取并运行更新脚本即可。启用后核对三个地址：

```bash
for host in imagemeow.top chat.imagemeow.top canvas.imagemeow.top; do
  curl -fsS "https://$host/healthz" || exit 1
  printf '\n'
done
```

打开主站点击两个入口，使用同一账号分别登录。迁移前的记录保存在无限画布中。分别在两边新建创作，确认历史各自显示，并核对删除一边的记录后另一边的记录仍然可见。

## 文件位置与维护

| 路径 | 用途 |
| --- | --- |
| `/opt/image-meow` | GitHub 检出，root 管理 |
| `/etc/image-meow/server.env` | PUBLIC_ORIGIN、端口、数据目录、邮件设置和站点密钥，权限 0600 |
| `/var/lib/image-meow/studio.sqlite` | 生产 SQLite，包含账号和新站运行数据 |
| `/var/lib/image-meow/references` | 用户的参考图和遮罩 |
| `/var/lib/image-meow/generated` | 用户的生成结果 |
| `/etc/nginx/sites-available/image-meow.conf` | Nginx 域名和反向代理配置 |
| `/etc/letsencrypt/live/imagemeow.top/` | 正式域名证书和私钥 |

`API_VAULT_KEY` 用于加密用户在本站重新保存的 API Key。香港机首次安装生成密钥，日常升级和完整备份须保留香港机的密钥。站点配置、数据库、图片和证书私钥均存放于服务器。邀请码管理和首次设站长见[邀请码指南](invitations.md#ubuntu-首次上线)。若已导入原站长，继续使用该账号。

日常先对比本机版本与 GitHub `main`，根据**所有待拉取提交**选择[更新方式](source-sync.md#按变更类型更新服务器)。只有 Markdown 时，拉取即可。涉及数据库迁移时执行：

```bash
cd /opt/image-meow &&
sudo git pull --ff-only origin main &&
sudo bash deploy/ubuntu/update.sh
```

更新脚本会停服、备份完整数据目录和配置、迁移、启动和检查健康，备份目录为 `/var/backups/image-meow-update-*`。SQLite 使用 WAL，直接复制一个正在使用的主库文件可能缺少已提交的记录。等待当前更新退出再发起下一次。若失败，查看脚本报告的失败阶段和备份位置，再检查：

```bash
systemctl is-active image-meow
sudo systemctl status image-meow --no-pager -l
sudo journalctl -u image-meow -n 50 --no-pager
sudo nginx -t
```

首次安装和迁移期间使用的账号文件有独立流程。日常更新通过 GitHub 获取程序与文档，恢复生产数据时使用正式备份流程。
