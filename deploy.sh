#!/usr/bin/env bash
# Нужен bash (printf -v, read -s, $'...'). Если запустили через `sh deploy.sh`
# (на Debian sh = dash) — перезапускаемся под bash.
if [ -z "${BASH_VERSION:-}" ]; then
  if command -v bash >/dev/null 2>&1; then exec bash "$0" "$@"; fi
  echo "deploy.sh: нужен bash (запустите: bash ./deploy.sh)" >&2; exit 1
fi
set -euo pipefail

# ─────────────────────────────────────────────────────────────────────────────
# deploy.sh — интерактивная подготовка к запуску AI Legal Agent.
#
#   • генерирует секреты (SETTINGS_ENCRYPTION_KEY, BETTER_AUTH_SECRET);
#   • спрашивает пароли и значения, собирает .env из env_template;
#   • опционально заводит БД в общем postgres (docker-server/add-db.sh);
#   • опционально гонит миграции/сид и поднимает web + worker.
#
# postgres и Caddy — общие, в docker-server (см. docs/deployment.md).
#
# Использование:  ./deploy.sh  [путь-к-docker-server]
#   путь к docker-server: аргумент → env DOCKER_SERVER_DIR → ../docker-server
# ─────────────────────────────────────────────────────────────────────────────

cd "$(dirname "$0")"

if [ -t 1 ]; then
  GREEN=$'\033[0;32m'; YELLOW=$'\033[1;33m'; RED=$'\033[0;31m'; BOLD=$'\033[1m'; NC=$'\033[0m'
else
  GREEN=''; YELLOW=''; RED=''; BOLD=''; NC=''
fi
info() { printf '%s\n' "$*" >&2; }
ok()   { printf '%s✓%s %s\n' "$GREEN" "$NC" "$*" >&2; }
warn() { printf '%s⚠%s %s\n' "$YELLOW" "$NC" "$*" >&2; }
die()  { printf '%s✗ %s%s\n' "$RED" "$*" "$NC" >&2; exit 1; }

DSRV="${1:-${DOCKER_SERVER_DIR:-../docker-server}}"

# ── зависимости ──────────────────────────────────────────────────────────────
command -v openssl >/dev/null 2>&1 || die "нужен openssl"
command -v awk     >/dev/null 2>&1 || die "нужен awk"
[ -f env_template ] || die "env_template не найден (запускайте из корня проекта)"

# ── утилиты ──────────────────────────────────────────────────────────────────
gen_hex()  { openssl rand -hex 32; }
gen_pass() { openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-24; }

# ask VAR "вопрос" "дефолт"
ask() {
  local __var="$1" __prompt="$2" __def="${3:-}" __ans
  if [ -n "$__def" ]; then printf '%s [%s]: ' "$__prompt" "$__def" >&2
  else printf '%s: ' "$__prompt" >&2; fi
  read -r __ans || true
  [ -z "$__ans" ] && __ans="$__def"
  printf -v "$__var" '%s' "$__ans"
}

# ask_secret VAR "вопрос"  — скрытый ввод с подтверждением
ask_secret() {
  local __var="$1" __prompt="$2" __a __b
  while :; do
    printf '%s: ' "$__prompt" >&2;          read -rs __a || true; printf '\n' >&2
    printf '%s (повтор): ' "$__prompt" >&2;  read -rs __b || true; printf '\n' >&2
    [ -n "$__a" ] && [ "$__a" = "$__b" ] && break
    warn "пусто или не совпадает — ещё раз"
  done
  printf -v "$__var" '%s' "$__a"
}

# confirm "вопрос" Y|N  → exit 0 если да
confirm() {
  local q="$1" def="${2:-Y}" ans hint
  [ "$def" = "Y" ] && hint="[Y/n]" || hint="[y/N]"
  printf '%s %s: ' "$q" "$hint" >&2
  read -r ans || true
  ans="$(printf '%s' "$ans" | tr '[:upper:]' '[:lower:]')"
  [ -z "$ans" ] && ans="$(printf '%s' "$def" | tr '[:upper:]' '[:lower:]')"
  case "$ans" in y|yes|д|да) return 0 ;; *) return 1 ;; esac
}

# set_var KEY VALUE — заменить (или дописать) строку KEY=... в .env. ENVIRON →
# значение берётся буквально, спецсимволы в пароле не ломают замену.
set_var() {
  local key="$1" val="$2"
  SV_VAL="$val" awk -v k="$key" '
    !seen && $0 ~ "^"k"=" { print k"="ENVIRON["SV_VAL"]; seen=1; next }
    { print }
    END { if (!seen) print k"="ENVIRON["SV_VAL"] }
  ' .env > .env.tmp && mv .env.tmp .env
}

# ── .env ─────────────────────────────────────────────────────────────────────
info "${BOLD}AI Legal Agent — подготовка .env${NC}"
info ""
if [ -f .env ]; then
  warn ".env уже существует"
  confirm "Перезаписать (старый → .env.bak)?" N || { info "Отмена."; exit 0; }
  cp .env .env.bak
  ok "бэкап: .env.bak"
fi
cp env_template .env

# ── значения ─────────────────────────────────────────────────────────────────
info ""
info "${BOLD}1/4 База данных${NC} (общий postgres из docker-server)"
ask POSTGRES_USER   "Пользователь БД"  "legal_agent"
ask WEB_POSTGRES_DB "Имя БД"           "legal_agent_v2"

POSTGRES_PASSWORD=""
ADDDB="$DSRV/add-db.sh"
if [ -x "$ADDDB" ] && confirm "Создать БД '$WEB_POSTGRES_DB' и пользователя '$POSTGRES_USER' через docker-server сейчас?" Y; then
  POSTGRES_PASSWORD="$(gen_pass)"
  info "→ docker-server/add-db.sh ..."
  if ( cd "$DSRV" && ./add-db.sh "$WEB_POSTGRES_DB" "$POSTGRES_USER" "$POSTGRES_PASSWORD" >&2 ); then
    ok "БД создана, пароль сгенерирован"
    CREATED_DB=1
  else
    die "add-db.sh упал — поднят ли docker-server? (cd $DSRV && ./up.sh)"
  fi
else
  [ -x "$ADDDB" ] || warn "не нашёл $ADDDB — БД нужно завести вручную"
  ask_secret POSTGRES_PASSWORD "Пароль пользователя БД (из add-db.sh)"
fi

info ""
info "${BOLD}2/4 Секреты${NC} (генерирую автоматически)"
SETTINGS_ENCRYPTION_KEY="$(gen_hex)"; ok "SETTINGS_ENCRYPTION_KEY"
BETTER_AUTH_SECRET="$(gen_hex)";      ok "BETTER_AUTH_SECRET"

info ""
info "${BOLD}3/4 Приложение${NC}"
ask BETTER_AUTH_URL "Базовый URL приложения (прод: https://домен)" "http://localhost:3100"
ask WEB_HOST_PORT   "Порт web на хосте (dev)"                       "3100"

info ""
info "${BOLD}4/4 Администратор${NC} (первый аккаунт, остальные — по инвайтам)"
ask        ADMIN_EMAIL    "Email админа"  "admin@example.com"
ask_secret ADMIN_PASSWORD "Пароль админа"

# ── запись ───────────────────────────────────────────────────────────────────
set_var POSTGRES_USER           "$POSTGRES_USER"
set_var POSTGRES_PASSWORD        "$POSTGRES_PASSWORD"
set_var WEB_POSTGRES_DB          "$WEB_POSTGRES_DB"
set_var SETTINGS_ENCRYPTION_KEY  "$SETTINGS_ENCRYPTION_KEY"
set_var BETTER_AUTH_SECRET       "$BETTER_AUTH_SECRET"
set_var BETTER_AUTH_URL          "$BETTER_AUTH_URL"
set_var WEB_HOST_PORT            "$WEB_HOST_PORT"
set_var ADMIN_EMAIL              "$ADMIN_EMAIL"
set_var ADMIN_PASSWORD           "$ADMIN_PASSWORD"

info ""
ok ".env собран"
if [ "${CREATED_DB:-0}" = 1 ]; then
  warn "пароль БД (сохраните, больше не покажу): ${BOLD}${POSTGRES_PASSWORD}${NC}"
fi
warn ".env содержит секреты — не коммитьте (он в .gitignore)"

# ── каталоги storage (bind-mount) ────────────────────────────────────────────
# web бежит под непривилегированным nextjs — host-папки должны быть писабельны,
# иначе загрузка падает с EACCES на mkdir. Создаём заранее с открытыми правами.
mkdir -p storage/uploads storage/documents storage/etalon
chmod -R 0777 storage/uploads storage/documents 2>/dev/null \
  || warn "не смог chmod storage (root-овые папки?) — выполните: sudo chmod -R 0777 storage/uploads storage/documents"
ok "каталоги storage готовы (uploads/documents писабельны)"

# ── опциональные шаги ────────────────────────────────────────────────────────
info ""
info "${BOLD}Дальнейшие шаги${NC}"
if confirm "Применить миграции и сид (make migrate && make seed)?" N; then
  make migrate && make seed && ok "миграции и сид готовы"
fi
if confirm "Поднять web + worker (make up-prod)?" N; then
  make up-prod && ok "сервисы подняты"
fi

info ""
info "Осталось вручную (если не сделали выше):"
info "  • поднять docker-server:   cd $DSRV && ./up.sh"
info "  • миграции и сид:          make migrate && make seed"
info "  • запуск:                  make up-prod   (dev: make up)"
info "  • привязать домен в Caddy: cd $DSRV && ./add-site.sh <домен> legal-agent-web:3000"
info "  • ключ OpenRouter:         /admin/settings → «Проверить ключ»"
ok "готово"
