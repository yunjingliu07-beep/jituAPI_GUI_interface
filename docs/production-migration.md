# 腾讯云生产环境

当前部署以[腾讯云维护说明](tencent.md)为准。以下为香港部署历史记录，请勿在腾讯云执行旧站切换、清空数据或导入账号步骤。

## 从腾讯云广州迁往香港服务器

本次切换把正式域名恢复为 **`https://imagemeow.top/`**。香港服务器使用 Ubuntu 24.04、Node.js 24、Nginx、systemd 和本机 SQLite，源码直接从 GitHub 主仓库拉取。旧腾讯云站点是 `https://imagemeow.yoband.cn/`。

本文记录本次切换的目标和步骤。账号导入、DNS、HTTPS 和正式启用以[上线验收](#上线验收)为准。新服务器公网 IP 以云厂商控制台为准。

| 项目 | 香港服务器配置 |
| --- | --- |
| 代码 | `/opt/image-meow`，root 管理，`origin` 指向 `https://github.com/yunjingliu07-beep/jituAPI_GUI_interface.git` |
| 服务 | `image-meow.service`，应用监听 `127.0.0.1:3000`，Nginx 对外提供 80/443 |
| 数据库 | `/var/lib/image-meow/studio.sqlite`，由全新实例初始化 |
| 站点配置 | `/etc/image-meow/server.env`，权限 0600，`PUBLIC_ORIGIN=https://imagemeow.top` |
| 证书 | 香港服务器为 `imagemeow.top` 独立签发与续期 |

## 迁移范围

账号只转移 `users` 表的 `id`、`email`、`password_hash`、`created_at` 和 `role`。现有用户在新域名用原密码重新登录，站长和管理员权限随账号保留。

新站的对话、提示词、画布和生图任务、参考图与生成图、已保存的 API Key、登录会话、验证码、邀请码、调用历史和自定义配额都从空白开始。安装器会生成新的 `API_VAULT_KEY`，它不影响原密码。邮件服务按香港机实际配置单独设置，见 [Resend 指南](resend-email.md)。用户需要重新添加自己的 API Key，站长或管理员可重新发邀请码。

## 安装和在线导出

1. 在香港机按 [首次安装](ubuntu-deployment.md#全新实例首次安装)克隆 GitHub 和安装空站。在腾讯云执行 `sudo git -C /opt/image-meow rev-parse HEAD`，记录旧站提交。如果要沿用同一版本，先在 GitHub 确认这个提交存在，再在香港机的全新检出里定位到该提交后安装。
2. 确认香港机尚无账号，再取用于正式切换的一份快照。如果先做了测试注册，请使用独立测试实例，正式库保持为空。
3. 在**腾讯云旧服务器**执行以下命令。SQLite 查询读取开始时已提交的账号记录，旧站可以继续运行。命令使用 Node.js 24 的内置 SQLite 支持。

```bash
sudo bash <<'BASH'
set -euo pipefail
umask 077
export_dir=$(mktemp -d /root/image-meow-accounts.XXXXXX)

/usr/bin/node --input-type=module - "$export_dir/accounts.sqlite" <<'NODE'
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(process.argv[2]);
try {
  db.exec(`
    ATTACH DATABASE 'file:/var/lib/image-meow/studio.sqlite?mode=ro' AS old;
    CREATE TABLE accounts AS
    SELECT id, email, password_hash, created_at, role FROM old.users;
  `);
  console.table(
    db.prepare('SELECT role, COUNT(*) AS accounts FROM accounts GROUP BY role').all()
  );
} finally {
  db.close();
}
NODE

cd "$export_dir"
sha256sum accounts.sqlite > accounts.sha256
printf '导出目录：%s\n' "$export_dir"
BASH
```

在正式导入前，如果旧站已有新注册、改密码或角色变更，重新导出一次。两边的账号数据库各自写入，快照不会持续同步。

## 传输与导入

香港机先执行 `sudo install -d -m 0700 /root/image-meow-import`。通过 SSH/SFTP 传输导出目录内的 `accounts.sqlite` 和 `accounts.sha256`，在香港机保存到这个目录。如果香港机已有可以通过 SSH 登录的 root 账号，可在腾讯云执行以下命令，先替换示例中的路径和 IP：

```bash
export_dir='/root/image-meow-accounts.实际后缀'
hk_ip='香港机公网IPv4'
sudo scp "$export_dir/accounts.sqlite" "$export_dir/accounts.sha256" \
  "root@${hk_ip}:/root/image-meow-import/"
```

使用普通 SSH 用户时，先传至该用户的私有目录，再用 `sudo install -m 0600` 安装到接收目录。只传这两个文件，避开旧站完整数据库、配置和图片目录。导出文件含密码哈希，保存在服务器私有目录。

在**香港服务器**执行下面的命令。安装器应已建好数据库。这段命令校验 SHA-256，在同一个 SQLite 事务中检查账号表为空并导入，检查失败时关闭连接会回滚未提交的写入。

```bash
sudo bash <<'BASH'
set -euo pipefail
cd /root/image-meow-import
chmod 600 accounts.sqlite accounts.sha256
sha256sum -c accounts.sha256
test -s /var/lib/image-meow/studio.sqlite

/usr/bin/node --input-type=module <<'NODE'
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('/var/lib/image-meow/studio.sqlite');
try {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    ATTACH DATABASE 'file:/root/image-meow-import/accounts.sqlite?mode=ro' AS src;
    BEGIN IMMEDIATE;
  `);
  if (db.prepare('SELECT 1 FROM main.users LIMIT 1').get()) {
    throw new Error('香港机已有账号，导入已中止。');
  }
  if (!db.prepare('SELECT 1 FROM src.accounts LIMIT 1').get()) {
    throw new Error('导出文件中没有账号，导入已中止。');
  }
  db.exec(`
    INSERT INTO main.users (id, email, password_hash, created_at, role)
    SELECT id, email, password_hash, created_at, role FROM src.accounts;
  `);
  if (db.prepare('PRAGMA main.foreign_key_check').get()) {
    throw new Error('数据库外键检查失败，导入已中止。');
  }
  db.exec('COMMIT');
  console.table(
    db.prepare('SELECT role, COUNT(*) AS accounts FROM main.users GROUP BY role').all()
  );
} finally {
  db.close();
}
NODE
BASH
```

核对两端各角色的账号数量。如果香港库已包含测试或真实账号，先确认来源与处置方式，再决定如何继续。导入命令会保护现有账号，避免快照覆盖已写入的数据。

## 上线验收

1. 按[域名配置](custom-domain.md)将 `imagemeow.top` 的 `@` A 记录指向香港机公网 IPv4，并按[部署指南](ubuntu-deployment.md#生产域名与-https)签发证书、启用 HTTPS。证书可以在旧站继续服务时准备，香港机在导入前保持 HTTP 验证配置。
2. 从公网访问 `https://imagemeow.top/healthz`，确认有效 HTTPS 和 `{"ok":true}`。选择至少一个普通账号和站长账号，核对旧密码、角色，以及空的历史和 API 列表。
3. 验证邮件找回密码、签发新邀请码、上传与生图下载。实际生图使用供应商额度。添加证书续期钩子并跑一次 `certbot renew --dry-run`。
4. 验收后发布新地址。如需兼容旧链接，可为旧域名另配有效 HTTPS 和跳转。核对旧站在快照之后产生的账号变更，以及香港站已接收的新写入，再决定退役旧机或回退。两边都接受写入时，简单改回 DNS 不会处理这些差异。
5. 验收和回退安排确认后，从两端移除临时账号导出文件。日常只从 GitHub 更新源码，见[源码同步说明](source-sync.md)。

## 历史迁移

2026-11-07，站点曾从阿里云香港迁移到腾讯云广州，域名变为 `imagemeow.yoband.cn`。那次使用完整 SQLite 与图片目录、原加密主密钥和邮件配置，腾讯云通过 Gitee 拉取。本次切换采用全新香港实例和单独的账号快照。更早的 Sites → 香港迁移另见[历史迁移说明](migration-cutover.md)。Sites 保留暂停的源码副本，生产账号和图片由自托管服务器管理。
