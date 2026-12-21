# 腾讯云广州 · 现有实例维护

Ubuntu 24.04、Node.js 24、Nginx 和 systemd。DNS 的 imagemeow 记录指向实例当前公网 IP。保留 /etc/image-meow/server.env 的密钥和 /var/lib/image-meow 的数据。PUBLIC_ORIGIN=https://imagemeow.yoband.cn，末尾无斜杠。Nginx 传递原 Host 到 127.0.0.1:3000。无需增加子域名。

首页 / 提供两个入口，/chat 和 /canvas 可独立收藏。/workspaces 兼容旧链接。两种工作区共享登录与 API 配置。

GitHub main 是主仓库，腾讯云的 origin 为 https://gitee.com/Texas0601Blaze/jituAPI_GUI_interface.git 。先核对镜像提交和 GitHub 目标提交，检查本地差异及备份空间。存在未执行的数据库迁移时执行

```bash
cd /opt/image-meow &&
sudo git pull --ff-only origin main &&
sudo bash deploy/ubuntu/update.sh
```

仅前端或路由变更且数据库已升级时，拉取后执行 sudo systemctl restart image-meow 即可。更新脚本在健康检查成功后保留本次更新前的完整快照，清理更早的自动更新备份。迁移和恢复存档另行管理。检查 /healthz、首页、两种工作区及原账号登录。不要在现有实例重新运行安装器。
