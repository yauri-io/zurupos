#!/usr/bin/env bash
# ZuruPOS server operations, for people who'd rather not remember
# docker compose commands. Runs the production stack through deploy/prod.sh,
# so it uses the same compose file and deploy/.env.prod (docs/DEPLOY.md).
#
#   deploy/ops.sh                        # interactive menu (pick by number)
#   deploy/ops.sh help
#   deploy/ops.sh restart                # restart everything
#   deploy/ops.sh restart api worker     # restart only these services
#   deploy/ops.sh restart -y api         # don't ask for confirmation
#
# To add a command: write a cmd_<name> function, add it to main() and usage(),
# and add a line for it in menu_main().
set -euo pipefail

DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
PROD="$DIR/prod.sh"
ENV_FILE=${ZURU_ENV_FILE:-$DIR/.env.prod}
WAIT_TIMEOUT=${ZURU_WAIT_TIMEOUT:-180} # seconds to wait for services to be healthy

# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------
if [[ -t 1 ]]; then
  BOLD=$'\e[1m' RED=$'\e[31m' GREEN=$'\e[32m' YELLOW=$'\e[33m' RESET=$'\e[0m'
else
  BOLD='' RED='' GREEN='' YELLOW='' RESET=''
fi

info() { printf '%s==>%s %s\n' "$BOLD" "$RESET" "$*"; }
ok()   { printf '%s✔%s %s\n' "$GREEN" "$RESET" "$*"; }
warn() { printf '%s!%s %s\n' "$YELLOW" "$RESET" "$*" >&2; }
die()  { printf '%sError:%s %s\n' "$RED" "$RESET" "$*" >&2; exit 1; }

compose() { "$PROD" "$@"; }

# Ask a yes/no question. Default is "no". Refuses to guess when nobody is
# at the keyboard (cron, CI): pass -y in that case.
confirm() {
  local answer
  if [[ ! -t 0 ]]; then
    die "Not running in a terminal, so I can't ask for confirmation. Add -y to go ahead."
  fi
  read -r -p "$1 [y/N] " answer
  [[ $answer =~ ^[Yy]([Ee][Ss])?$ ]]
}

# ---------------------------------------------------------------------------
# Checks shared by all commands
# ---------------------------------------------------------------------------
preflight() {
  command -v docker >/dev/null 2>&1 || die "Docker isn't installed on this machine."
  docker compose version >/dev/null 2>&1 || die "The Docker Compose plugin isn't installed ('docker compose' doesn't work)."
  if ! docker info >/dev/null 2>&1; then
    die "Can't talk to Docker. Is it running? If it says 'permission denied', run this script with sudo or add your user to the 'docker' group."
  fi
  [[ -x $PROD ]] || die "$PROD is missing or not executable."
  [[ -f $ENV_FILE ]] || die "Settings file $ENV_FILE not found (see docs/DEPLOY.md, section 4)."
}

# All services defined in the production stack, one per line.
all_services() { compose config --services; }

# What each service is, in plain words (shown in the menu).
describe_service() {
  case $1 in
    postgres)  echo "Database: all shop data" ;;
    migrate)   echo "Database updates (runs once, then stops)" ;;
    api)       echo "API: the cashier app and dashboard talk to it" ;;
    worker)    echo "Sends emails: low stock, invites, reports" ;;
    scheduler) echo "Queues the daily and weekly report emails" ;;
    dashboard) echo "Owner dashboard website" ;;
    menu)      echo "Public online menu website" ;;
    caddy)     echo "Front door: HTTPS, sends traffic to the sites" ;;
    backup)    echo "Nightly database backup" ;;
    *)         echo "-" ;;
  esac
}

# Services worth restarting by hand. `migrate` is left out: it only runs once
# when the stack starts, and restarting the API runs it again anyway.
menu_services() { all_services | grep -vx migrate; }

# Exit with a helpful message if any name isn't a real service.
check_services() {
  (($#)) || return 0
  local known name
  known=$(all_services) || die "Couldn't read the stack's service list (is $ENV_FILE complete?)."
  for name in "$@"; do
    grep -qx -- "$name" <<<"$known" ||
      die "There's no service called '$name'. Services: $(tr '\n' ' ' <<<"$known")"
  done
}

# Show each container's state and ask the API whether it can reach the database.
show_status() {
  echo
  info "Current state"
  compose ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}'
  echo
  local health
  if health=$(compose exec -T api wget -qO- http://127.0.0.1:4000/healthz 2>/dev/null); then
    ok "API health check: $health"
  else
    warn "API health check didn't answer. Look at the logs: deploy/prod.sh logs --tail 50 api"
  fi
}

# ---------------------------------------------------------------------------
# restart
# ---------------------------------------------------------------------------
usage_restart() {
  cat <<EOF
Usage: deploy/ops.sh restart [-y] [SERVICE...]

Restarts the ZuruPOS stack, or only the services you name, then waits until
they are healthy and shows their state.

  -y, --yes   Don't ask for confirmation.

What it does:
  - Recreates the containers, so changes in deploy/.env.prod take effect.
  - Keeps all data: the database, backups and media live in Docker volumes
    and are not touched.
  - Does NOT pull or build new code. Use the update command for that.

Services: postgres, migrate, api, worker, scheduler, dashboard, menu, caddy, backup
Common cases:
  deploy/ops.sh restart                 everything
  deploy/ops.sh restart api             after changing an API setting
  deploy/ops.sh restart api dashboard caddy
EOF
}

cmd_restart() {
  local assume_yes=0
  local -a services=()
  while (($#)); do
    case $1 in
      -y | --yes) assume_yes=1 ;;
      -h | --help) usage_restart; return 0 ;;
      -*) die "Unknown option '$1'. See: deploy/ops.sh restart --help" ;;
      *) services+=("$1") ;;
    esac
    shift
  done

  preflight
  check_services ${services[@]+"${services[@]}"}

  local target="the whole ZuruPOS stack"
  ((${#services[@]})) && target="${services[*]}"

  echo "This restarts: ${BOLD}${target}${RESET}"
  # Which restarts cut shops off: anything that the cashier app or dashboard
  # needs on the request path.
  local s down=0
  if ((${#services[@]} == 0)); then
    down=1
  else
    for s in "${services[@]}"; do
      case $s in postgres | api | caddy | dashboard) down=1 ;; esac
    done
  fi
  if ((down)); then
    warn "Shops can't use the cashier app or the dashboard until it's back (usually under a minute)."
  fi

  if ((!assume_yes)) && ! confirm "Continue?"; then
    echo "Cancelled. Nothing was restarted."
    return 0
  fi

  local -a wait_flags=(--wait)
  if compose up --help 2>/dev/null | grep -q -- '--wait-timeout'; then
    wait_flags+=(--wait-timeout "$WAIT_TIMEOUT")
  fi

  info "Restarting $target ..."
  local started=$SECONDS
  if ! compose up -d --force-recreate "${wait_flags[@]}" ${services[@]+"${services[@]}"}; then
    echo
    warn "Something didn't come back healthy. Last log lines:"
    compose ps -a || true
    compose logs --tail 30 ${services[@]+"${services[@]}"} || true
    die "Restart failed. Read the logs above, or run: deploy/prod.sh logs -f ${services[*]:-api}"
  fi

  ok "Restarted $target in $((SECONDS - started))s."
  show_status
}

# ---------------------------------------------------------------------------
# Interactive menu
# ---------------------------------------------------------------------------
pause() { echo; read -r -p "Press Enter to go back to the menu..." _; }

# Pick services from a numbered list, then restart them.
menu_restart() {
  local -a services=()
  mapfile -t services < <(menu_services) || true
  ((${#services[@]})) || die "Couldn't read the stack's service list (is $ENV_FILE complete?)."

  # Current state of each service, e.g. "Up 3 days (healthy)" or "Exited (1)".
  local -A state=()
  local svc st
  while IFS=$'\t' read -r svc st; do
    [[ -n $svc ]] && state[$svc]=$st
  done < <(compose ps -a --format '{{.Service}}\t{{.Status}}' 2>/dev/null || true)

  while true; do
    echo
    echo "${BOLD}Which services do you want to restart?${RESET}"
    echo
    printf '  %-3s %-10s %-24s %s\n' "#" "Service" "State" "What it is"
    local i
    for i in "${!services[@]}"; do
      svc=${services[$i]}
      st=${state[$svc]:-not running}
      printf '  %-3s %-10s %-24.24s %s\n' "$((i + 1))" "$svc" "$st" "$(describe_service "$svc")"
    done
    echo
    printf '  %-3s %s\n' "a" "Everything (the whole stack)"
    printf '  %-3s %s\n' "b" "Back"
    echo
    local answer
    read -r -p "Type one or more numbers separated by spaces (e.g. 2 3), a or b: " answer || return 0

    case ${answer,,} in
      b | back | 0 | q) return 0 ;;
      a | all) cmd_restart; pause; return 0 ;;
    esac

    # Turn "2 3" (or "2,3") into service names; reject anything else.
    local -a picked=()
    local token bad=0
    for token in ${answer//,/ }; do
      if [[ $token =~ ^[0-9]+$ ]] && ((token >= 1 && token <= ${#services[@]})); then
        svc=${services[$((token - 1))]}
        [[ " ${picked[*]-} " == *" $svc "* ]] || picked+=("$svc")
      else
        warn "'$token' isn't one of the choices."
        bad=1
      fi
    done
    if ((bad)) || ((${#picked[@]} == 0)); then
      warn "Please pick from the list."
      continue
    fi

    cmd_restart "${picked[@]}"
    pause
    return 0
  done
}

usage_check_env() {
  cat <<EOF
Usage: deploy/ops.sh check-env

Lists the settings that deploy/env.prod.example has and $ENV_FILE doesn't,
and checks that Docker Compose accepts the settings. Run it after git pull and
before 'up': a new version can need new settings, and a service that can't
start takes the services behind Caddy down with it. Prints names only, never
values.
EOF
}

cmd_check_env() {
  if [[ ${1:-} == -h || ${1:-} == --help ]]; then
    usage_check_env
    return 0
  fi
  preflight
  local example="$DIR/env.prod.example" key missing=()
  [[ -f $example ]] || die "$example not found."
  while IFS= read -r key; do
    grep -qE "^$key=" "$ENV_FILE" || missing+=("$key")
  done < <(grep -oE '^[A-Z][A-Z0-9_]*=' "$example" | tr -d '=' | sort -u)
  if ((${#missing[@]})); then
    warn "Not in $ENV_FILE (add them, even empty, after reading env.prod.example):"
    printf '  %s\n' "${missing[@]}"
  else
    ok "Every setting in env.prod.example is in $ENV_FILE."
  fi
  compose config -q || die "Docker Compose refuses the settings (see the message above)."
  ok "Docker Compose accepts the settings."
  ((${#missing[@]} == 0))
}

# ---------------------------------------------------------------------------
# Operator console (SPEC §19.8, B3)
# ---------------------------------------------------------------------------
# A value from the settings file (KEY=value lines, as docs/DEPLOY.md writes them).
env_value() {
  local line
  line=$(grep -E "^$1=" "$ENV_FILE" | tail -n 1) || return 1
  [[ -n ${line#*=} ]] || return 1
  printf '%s' "${line#*=}"
}

# The migration role's connection, for the commands that must run as the
# table owner (never from the console's own role).
owner_url() {
  local pw
  pw=$(env_value ZURU_MIGRATOR_PASSWORD) || die "ZURU_MIGRATOR_PASSWORD isn't set in $ENV_FILE."
  printf 'postgres://zuru_migrator:%s@postgres:5432/zuru?sslmode=disable' "$pw"
}

usage_operator_role() {
  cat <<EOF
Usage: deploy/ops.sh operator-role

Creates the zuru_operator database role (or sets its password) on the existing
database, from ZURU_OPERATOR_PASSWORD. A new database gets it on its first
start; an existing one needs this once, before the first update with the
operator console (docs/DEPLOY.md). Safe to run again.
EOF
}

cmd_operator_role() {
  if [[ ${1:-} == -h || ${1:-} == --help ]]; then
    usage_operator_role
    return 0
  fi
  preflight
  env_value ZURU_OPERATOR_PASSWORD >/dev/null || die "Set ZURU_OPERATOR_PASSWORD in $ENV_FILE first."
  info "Starting the database with the current settings"
  compose up -d --wait postgres
  info "Creating or updating zuru_operator"
  compose exec -T postgres sh /docker-entrypoint-initdb.d/01-operator-role.sh
  ok "zuru_operator is ready."
}

usage_operator_create() {
  cat <<EOF
Usage: deploy/ops.sh operator-create EMAIL

Creates an operator account for the console (or resets its password and
authenticator). Asks for the password, then prints the authenticator setup key
once: add it to an authenticator app (Google Authenticator, 1Password, ...).
EOF
}

cmd_operator_create() {
  if [[ ${1:-} == -h || ${1:-} == --help ]]; then
    usage_operator_create
    return 0
  fi
  (($# == 1)) || { usage_operator_create >&2; return 2; }
  preflight
  compose exec -e OWNER_DATABASE_URL="$(owner_url)" operator node dist/operator/cli/create-operator.js "$1"
}

usage_operator_rename() {
  cat <<EOF
Usage: deploy/ops.sh operator-rename EMAIL NAME

Sets the operator's name, the one shop owners see on Zuru support's changes
(*Zuru Support (NAME)*). The password and authenticator stay as they are.
EOF
}

cmd_operator_rename() {
  if [[ ${1:-} == -h || ${1:-} == --help ]]; then
    usage_operator_rename
    return 0
  fi
  (($# == 2)) || { usage_operator_rename >&2; return 2; }
  preflight
  compose exec -T -e OWNER_DATABASE_URL="$(owner_url)" operator node dist/operator/cli/rename-operator.js "$1" "$2"
}

usage_delete_shop() {
  cat <<EOF
Usage: deploy/ops.sh delete-shop [-y] TENANT_ID OPERATOR_EMAIL [--force]

Deletes an ended shop's data once its deletion date has passed (the console's
Ringkasan lists them): every row of the shop, its menu photos and transfer
receipts, logged with the operator's email. --force deletes before the date.
This can't be undone; the nightly backups keep a copy for BACKUP_KEEP_DAYS.

  -y, --yes   Don't ask for confirmation.
EOF
}

cmd_delete_shop() {
  local yes=0 arg args=()
  for arg in "$@"; do
    case $arg in
      -h | --help) usage_delete_shop; return 0 ;;
      -y | --yes) yes=1 ;;
      *) args+=("$arg") ;;
    esac
  done
  ((${#args[@]} >= 2)) || { usage_delete_shop >&2; return 2; }
  preflight
  if ((yes == 0)); then
    confirm "Delete all data of shop ${args[0]}? This can't be undone." || { warn "Nothing deleted."; return 0; }
  fi
  compose exec -T -e OWNER_DATABASE_URL="$(owner_url)" operator node dist/operator/cli/delete-shop.js "${args[@]}"
}

menu_main() {
  preflight
  while true; do
    echo
    echo "${BOLD}ZuruPOS server operations${RESET}"
    echo
    echo "  1) Restart services"
    echo "  0) Exit"
    echo
    local choice
    read -r -p "Choose: " choice || { echo; return 0; }
    case $choice in
      1) menu_restart ;;
      0 | q | exit) return 0 ;;
      *) warn "'$choice' isn't one of the choices." ;;
    esac
  done
}

# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
usage() {
  cat <<EOF
ZuruPOS server operations

Usage: deploy/ops.sh                Open the menu (pick by number)
       deploy/ops.sh COMMAND [options]

Commands:
  restart [-y] [SERVICE...]   Restart everything, or only the named services
  check-env                   Settings this version needs that .env.prod lacks
  operator-role               Create the console's database role (once, for B3)
  operator-create EMAIL       Create an operator account for the console
  operator-rename EMAIL NAME  Set the name shops see for an operator
  delete-shop [-y] ID EMAIL [--force]
                              Delete an ended shop's data after its date
  help                        Show this help

Run 'deploy/ops.sh COMMAND --help' for details on a command.
EOF
}

main() {
  if (($# == 0)); then
    # Menu when someone is at the keyboard; plain help otherwise (cron, scripts).
    if [[ -t 0 ]]; then menu_main; else usage; fi
    return 0
  fi
  local cmd=$1
  shift
  case $cmd in
    restart) cmd_restart "$@" ;;
    check-env) cmd_check_env "$@" ;;
    operator-role) cmd_operator_role "$@" ;;
    operator-create) cmd_operator_create "$@" ;;
    operator-rename) cmd_operator_rename "$@" ;;
    delete-shop) cmd_delete_shop "$@" ;;
    menu) menu_main ;;
    help | -h | --help) usage ;;
    *) usage >&2; echo >&2; die "Unknown command '$cmd'." ;;
  esac
}

main "$@"
