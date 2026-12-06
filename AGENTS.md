# Project maintenance

The Hong Kong deployment uses Ubuntu 24.04 and the canonical hostname
`imagemeow.top`. The previous Tencent Cloud hostname is `imagemeow.yoband.cn`.
Check the live state against the [migration acceptance steps](docs/production-migration.md#上线验收).
The migration uses a fresh installation and imports only account ID, email,
password hash, creation time, and role. See [domain configuration](docs/custom-domain.md)
and [deployment](docs/ubuntu-deployment.md).

- The user may start a change from the Sites project. Read its source and check
  GitHub `main` before editing or pushing.
- GitHub `yunjingliu07-beep/jituAPI_GUI_interface` is the authoritative repository.
  The Hong Kong server uses the GitHub HTTPS or SSH URL as its `origin`, and the
  user pulls `main` manually. Gitee was the previous Tencent server's mirror.
- Share the GitHub commit SHA after publishing. Use the full diff between the
  server's existing commit and GitHub `main` to choose an update procedure.
  Pull-only updates apply when all pending changes are documentation.
- Sites project `appgprj_6ad3602eac1c8191beccd3a66e796b09` is a paused source mirror.
  DNS, TLS, and the Hong Kong server's running revision are checked independently
  of repository and Sites publication status.
- Keep the full tracked source tree in Sites and GitHub
  `yunjingliu07-beep/jituAPI_GUI_interface` synchronized after each change. Preserve
  both repositories' history; do not force-push to reconcile them.
- Verify changes and add a release entry in `worker/core.js` for user-visible
  changes. Operational documentation/build-only changes need no release popup.
- Save and publish the matching Sites version, preserving its existing audience,
  secrets, database bindings, and migration pause. Do not unfreeze the Site unless
  the user explicitly requests it. Publishing the mirror does not update production.
- Do not run commands on the user's Ubuntu server. Give manual update instructions
  after changes. Frontend-only changes with no pending schema changes require a pull
  and service restart; schema changes require the backup/migration update script.
- The production checkout `/opt/image-meow` is owned and managed by root. Every
  server update instruction must use `sudo git pull --ff-only origin main`,
  followed by the appropriate `sudo` update script or service restart. Chain
  dependent steps with `&&` so a failed pull cannot continue into deployment.
  `safe.directory` only establishes Git trust; it does not grant write access to
  `.git/FETCH_HEAD`. Do not omit `sudo` or change checkout ownership/permissions
  to work around this error; the `image-meow` service account must not own code.
- Never copy server data, secrets, uploads, runtime files or Git credentials into
  either repository. Code synchronization does not synchronize databases or files.
  Mirror access tokens belong only in the platform's secure settings, never in
  repository files, Git remote URLs, logs, or chat.
- Applied SQLite migration files in `drizzle/` are immutable. The Sites build uses
  the explicit schema-only override in `drizzle/sites/` for migration 0006, whose
  original server migration contains a legacy historical-data backfill. Keep both
  resulting schemas compatible and do not modify an applied hosted override.
- For this custom Worker build, run `npm run build`, then
  `node scripts/package-sites.mjs /absolute/path/deployment.tar.gz`. The archive
  must contain `.openai/hosting.json`, `dist/server/index.js`, and `drizzle/` at
  the root so Sites can discover the hosted migrations. Do not package only dist/.
