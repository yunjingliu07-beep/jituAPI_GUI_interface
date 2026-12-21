# 腾讯云生产环境

当前部署以[腾讯云维护说明](tencent.md)为准。以下为香港部署历史记录，请勿在腾讯云执行旧站切换、清空数据或导入账号步骤。

## GitHub、Sites 与香港服务器的维护流程

香港服务器的正式域名为 `https://imagemeow.top`。香港机的 `/opt/image-meow` 直接从 GitHub 主仓库拉取。切换期间的现网状态见[生产迁移记录](production-migration.md)。

| 位置 | 用途 |
| --- | --- |
| [GitHub 主仓库](https://github.com/yunjingliu07-beep/jituAPI_GUI_interface) | 代码和文档统一提交至 `main` |
| 香港服务器 `/opt/image-meow` | `origin` 直连 GitHub，由用户手动拉取和部署 |
| Sites 项目 `appgprj_6ad3602eac1c8191beccd3a66e796b09` | 完整源码镜像，保留迁移暂停状态 |

历史上，腾讯云服务器经 Gitee 单向镜像读取源码。香港机的日常流程是 **GitHub `main` → 香港服务器手动拉取**。自动镜像状态无需参与香港机更新。

用户可从 Sites 项目发起维护。修改前对比 GitHub `main` 和 Sites 源码，使用最新的 GitHub 版本。修改后提交至 GitHub，记录提交 SHA，并将同一源码同步到 Sites，保留已有访问权限、密钥、数据库绑定和暂停状态。源码同步只涉及仓库文件，数据库、图片、邮件和加密密钥由运行环境独立管理。

## 核对香港服务器的拉取地址

```bash
cd /opt/image-meow &&
sudo git remote get-url origin &&
sudo git ls-remote origin refs/heads/main &&
sudo git rev-parse HEAD
```

`origin` 应为 `https://github.com/yunjingliu07-beep/jituAPI_GUI_interface.git`，或同一仓库的 GitHub SSH 地址。若香港机的检出仍指向旧镜像，可在**香港机**一次性更正：

```bash
cd /opt/image-meow &&
sudo git remote set-url origin https://github.com/yunjingliu07-beep/jituAPI_GUI_interface.git &&
sudo git ls-remote origin refs/heads/main
```

如需私有仓库访问，使用有读取权的 GitHub 凭据或只读 SSH Deploy Key。Git 操作由 root 执行时，root 需要能够使用相应的认证方式。将令牌留在凭据管理设施。

## 按变更类型更新服务器

引入的变更以**本机当前提交到 GitHub `main`** 的差异为准。有时最新一条提交只有文档，但前面仍有未拉取的程序和数据库变更。先核对完整差异：

```bash
cd /opt/image-meow &&
sudo git fetch origin main &&
sudo git log --oneline HEAD..origin/main &&
sudo git diff --name-only HEAD..origin/main
```

如果待拉取的变更只有 Markdown，执行：

```bash
cd /opt/image-meow &&
sudo git pull --ff-only origin main
```

现在可以结束更新，运行中的服务无需重启。若待拉取的是前端等运行代码，且数据库已应用所需迁移，拉取后重启：

```bash
cd /opt/image-meow &&
sudo git pull --ff-only origin main &&
sudo systemctl restart image-meow
```

若有数据库迁移，拉取后用更新脚本备份、停服迁移并恢复服务。脚本实际顺序为停服、备份、迁移、启动和健康检查。

```bash
cd /opt/image-meow &&
sudo git pull --ff-only origin main &&
sudo bash deploy/ubuntu/update.sh
```

`/opt/image-meow` 由 root 管理，`safe.directory` 只影响 Git 的信任检查。普通用户遇到 `.git/FETCH_HEAD: Permission denied` 时，用上面带 `sudo` 的命令。拉取失败时先检查分支和本地改动，保留本地文件和提交。确认更新后的 SHA 和服务：

```bash
sudo git -C /opt/image-meow rev-parse HEAD &&
systemctl is-active image-meow &&
curl --fail --silent --show-error https://imagemeow.top/healthz
```

## Sites 构建与数据库兼容

已执行的 Ubuntu SQLite 迁移文件保持原样。`drizzle/0006_owner_activity.sql` 包含历史调用回填，Sites 使用 `drizzle/sites/0006_owner_activity.sql` 的 schema-only 版本，保留相同的表、索引和触发器并省略回填。

构建运行 `npm run build`，再运行 `node scripts/package-sites.mjs /绝对路径/deployment.tar.gz`。归档从根目录包含 `.openai/hosting.json`、`dist/server/index.js` 和部署用 `drizzle/`。将对应源提交推送到 Sites 源仓库后，保存和发布对应版本，维持迁移暂停状态。生产服务器部署以香港机自己的检出和运行状态为准。
