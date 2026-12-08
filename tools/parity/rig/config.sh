# Shared settings for the shell scripts. Override any of these in the environment.
PARITY_WORK="${PARITY_WORK:-$HOME/.cache/pmv-parity}"     # build, emulator user folder, logs, RAM snapshots (never in the repo)
PARITY_USER="${PARITY_USER:-/tmp/pmvu}"                   # short link to $PARITY_WORK/user (Unix socket paths are limited to 108 bytes)
RIG="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$RIG/../../.." && pwd)"
case "$(realpath -m "$PARITY_WORK")/" in "$REPO"/*) echo "PARITY_WORK must be outside the repository (logs and RAM snapshots hold game data)" >&2; exit 1;; esac
