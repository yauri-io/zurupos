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
    menu) menu_main ;;
    help | -h | --help) usage ;;
    *) usage >&2; echo >&2; die "Unknown command '$cmd'." ;;
  esac
}

main "$@"
