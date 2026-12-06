# Remontar tudo do zero

Guia para recriar o Casa Brasa num servidor novo (ou num PC) se o VPS atual
se perder. **Nenhuma senha está neste arquivo** (o repositório é público): ele
diz *onde* cada coisa fica e *de onde* recuperar.

## O que está onde

| O quê | Onde fica | Cópia de segurança |
| --- | --- | --- |
| Código do app, Convex, serviços (`services/`) | este repositório (GitHub) | o próprio GitHub |
| Banco de dados (produtos, estoque, faturas, vendas, equipe…) | Postgres do Convex self-hosted no VPS (`/opt/convex`) | Google Drive, `db/daily` (14 dias) e `db/monthly` (6 meses) |
| Arquivos do app (fotos, faturas originais, logos) | volume Docker `convex_data` | Google Drive, `files/` (espelho) + `files-deleted/` (30 dias) |
| Senhas, `.env`, serviços systemd, Caddy, robôs MT5 | VPS (`/etc`, `/root/.secrets`, `/opt/*`, pastas MQL5) | Google Drive, `config/config-AAAAMMDD.tar.gz` (14 dias) |

O backup fora do VPS roda **toda noite às 03:40** (`offsite-backup.timer`,
script `/usr/local/bin/offsite-backup`), logo depois do dump do Postgres das
03:00 (`convex-pg-backup.timer`, guarda 7 dias no próprio VPS em
`/var/backups/convex/daily`).

## A chave do backup

O backup no Drive é **criptografado** (rclone crypt). No Drive só aparecem nomes
embaralhados na pasta `casa-brasa-backup`. Para abrir é preciso a chave:
`BACKUP_CRYPT_PASSWORD` e `BACKUP_CRYPT_SALT` (no VPS em
`/root/.secrets/backup-crypt.env`; o dono guarda uma cópia fora do VPS).
**Sem essa chave o backup não pode ser lido por ninguém, nem por nós.**

## Passo a passo

### 1. Servidor

Ubuntu 24.04, 6 vCPU / 12 GB RAM / 100 GB disco (o atual é assim). Instalar:
`docker` (com compose), `caddy`, `nodejs` 22 + `pnpm`, `rclone`, `git`, `gh`,
`python3`.

### 2. Recuperar o backup do Drive

```bash
rclone config create gbackup drive scope=drive.file
#   (abre o login do Google: entrar na conta onde está o backup)
rclone config create gbackup-crypt crypt remote=gbackup:casa-brasa-backup \
  filename_encryption=standard directory_name_encryption=true \
  password="$(rclone obscure '<BACKUP_CRYPT_PASSWORD>')" \
  password2="$(rclone obscure '<BACKUP_CRYPT_SALT>')"

rclone lsf gbackup-crypt:db/daily/            # escolher o dump mais novo
rclone copy gbackup-crypt:db/daily/<arquivo>.sql.gz /restore/
rclone copy gbackup-crypt:config/ /restore/ --max-age 2d
rclone copy gbackup-crypt:files/ /restore/files/
```

### 3. Configurações e senhas

```bash
tar -xzf /restore/config-AAAAMMDD.tar.gz -C /restore/cfg
```

Dentro dele, nos mesmos caminhos do VPS antigo: `/etc/systemd/system/*`
(serviços), `/etc/caddy/Caddyfile`, `/etc/*.env` (syncs), `/root/.secrets/*`
(chaves e logins), `/opt/convex/{docker-compose.yml,.env}`, `/opt/*-sync`,
`/opt/mt5-relay`, `/opt/anydesk-desktop`, `/usr/local/bin/*` e as pastas
`MQL5` dos dois MetaTrader (robôs e presets). Copiar de volta para os mesmos
caminhos.

### 4. Convex (banco)

```bash
cd /opt/convex && docker compose up -d postgres
gunzip -c /restore/<arquivo>.sql.gz | docker compose exec -T postgres \
  psql -U convex -d convex_self_hosted
# arquivos do app no volume:
docker compose up -d   # cria o volume convex_data
cp -a /restore/files/. "$(docker volume inspect -f '{{.Mountpoint}}' convex_data)/"
docker compose restart
```

`INSTANCE_NAME` precisa continuar `convex-self-hosted` (o nome do banco vem dele).
Senhas do Postgres e `INSTANCE_SECRET` ficam em `/opt/convex/.env`; a chave
de admin em `/root/.secrets/convex-admin-key`.

### 5. Domínio e HTTPS

Apontar `reinert1996.duckdns.org` (DuckDNS) para o IP novo; o Caddy pega os
certificados sozinho (`api.` → 3210, `site.` → 3211, `/rembg/*` → 7010).

### 6. Serviços

```bash
cd /opt/lightspeed-sync && npm ci   # idem tableo-sync, wine-monitor-sync, mt5-relay
systemctl daemon-reload
systemctl enable --now convex-pg-backup.timer offsite-backup.timer \
  lightspeed-sync.timer lightspeed-login-agent tableo-sync.timer \
  wine-monitor-sync.timer rembg mt5-relay
```

- **Lightspeed**: os logins de navegador não vão no backup (expiram em 14
  dias). Usar "Renovar login" no Dashboard de cada bar.
- **rembg**: recriar o venv em `/opt/rembg` (`pip install rembg[cpu] fastapi
  uvicorn`); o modelo u2net baixa sozinho.
- **MetaTrader 5** (Wine, telas `:1` e `:2`): instalar o MT5 com Wine nos prefixos
  `/root/.mt5` e `/root/.mt5b`, copiar as pastas `MQL5` do backup, entrar na conta
  da corretora e reativar os robôs nos gráficos. Serviços: `xvfb`, `fluxbox`,
  `x11vnc`, `novnc`, `mt5` (e os `-mt5b`).
- **AnyDesk**: `apt install anydesk xfce4`, ativar `xvfb-anydesk`,
  `anydesk-desktop`, `anydesk` e criar senha nova com `anydesk-admin new-password`.

### 7. App (frontend)

Nada a fazer no servidor: o app roda na Cloudflare
(`casa-brasa.casabrasa.workers.dev`) e publica sozinho a cada merge no `main`
(GitHub Actions, segredos `CLOUDFLARE_*` no repositório). Se o endereço do
Convex mudar, ajustar a variável do Convex no build e publicar de novo.

Para mexer no código num PC: `git clone`, `pnpm install`, copiar
`apps/dashboard/.env.local` do backup (`config/…/home/claude/code/bklit-ui/apps/dashboard/.env.local`),
`pnpm --filter dashboard dev`.

## Testar de vez em quando

Uma vez por mês: baixar o dump mais novo do Drive e restaurar num Postgres de
teste (`docker run postgres:17`). Um backup que nunca foi restaurado não é
garantia.
