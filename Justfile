set shell := ["bash", "-eu", "-o", "pipefail", "-c"]

# Recipe arguments also reach the shell as $1, $2, ...: "$@" passes each one as a single word.
set positional-arguments

# List recipes
default:
    @just --list

# --- Development setup ---

# Install dependencies
install:
    pnpm install

# --- Library ---

# Build dist/ (JavaScript and declarations)
build:
    pnpm run build

# Type-check sources and tests
typecheck:
    pnpm exec tsc -p tsconfig.json

# Lint with ESLint (typescript-eslint strict, sonarjs, unicorn, security)
lint:
    pnpm exec eslint . --max-warnings 0

# Check formatting with Prettier
format-check:
    pnpm exec prettier --check .

# Format with Prettier
format:
    pnpm exec prettier --write .

# Run the test suite
test *args:
    pnpm exec vitest run "$@"

# --- Project rules ---

# Run the project's semgrep rules (.semgrep/) over the code; needs `poetry install --no-root` in .lint once
semgrep:
    cd .lint && EIO_BACKEND=posix poetry run semgrep --metrics=off --error --quiet --config ../.semgrep ../src ../scripts ../examples ../test

# Test the project's semgrep rules against their planted ruleid/ok cases
semgrep-test:
    #!/usr/bin/env bash
    set -euo pipefail
    # `semgrep --test DIR` skips dot-directories, so each rule is tested with its own file named explicitly.
    cd .lint
    for rule in ../.semgrep/*.yml; do
        EIO_BACKEND=posix poetry run semgrep --metrics=off --test --config "$rule" "${rule%.yml}.ts"
    done

# Report copy-pasted code in the library, scripts and examples (.jscpd.json)
duplication:
    pnpm exec jscpd

# --- Dogfooding ---

# Sample the generator on .langium grammars: parse failures, lexer rejections, warnings
dogfood +grammars:
    node scripts/dogfood.ts "$@"

# Pack the library into PROJECT/vendor/ for a project to depend on
vendor project: build
    scripts/vendor.sh "{{ project }}"

# --- Docs ---

# Serve the docs site with live reload (builds the library and the API data first)
docs: install
    pnpm --dir docs run dev

# Type-check, lint and build the docs site
check-docs:
    pnpm --dir docs run check
    pnpm --dir docs run lint
    pnpm --dir docs run build

# Build the docs site as GitHub Pages serves it (under /langium-fuzz)
docs-build-pages:
    BASE_PATH=/langium-fuzz pnpm --dir docs run build

# Preview the built docs site
docs-preview:
    pnpm --dir docs run preview

# --- Backlog board ---
#
# Tasks live in backlog/ (gitignored: local planning, not shared). The board is a fork of Backlog.md
# that adds a Graph view; it serves this project on port 6432 so it can run beside other projects'
# boards on the default 6420.

# Checkout of the Backlog.md fork that adds a Graph view to the web board (override: BACKLOG_BOARD_DIR)
board_dir := env("BACKLOG_BOARD_DIR", home_directory() / "Projects/ext-projects/Backlog.md")

# Build the board fork (needs bun 1.4.4); run again after pulling or editing the fork
board-build:
    cd {{ board_dir }} && bun install --frozen-lockfile --ignore-scripts && bun scripts/build.ts

# Open this project's Backlog board (LAN host + printed ?token= URL; `just board 6432 127.0.0.1` stays local)
board port="6432" host=env("BACKLOG_BOARD_HOST", ""):
    #!/usr/bin/env bash
    set -euo pipefail
    # On a non-loopback address the server refuses every request without a session token: open the
    # `?token=` URL it prints once per browser (it sets a cookie), or send `Authorization: Bearer
    # <token>`. The token is random per start; BACKLOG_BROWSER_TOKEN (16+ characters) keeps it across
    # restarts. Anyone who holds it can edit tasks, so treat the URL as a password.
    test -x {{ board_dir }}/dist/backlog || { echo "no build in {{ board_dir }}: run just board-build (or set BACKLOG_BOARD_DIR)" >&2; exit 1; }
    test -f backlog/config.yml || { echo "no backlog/ here: run {{ board_dir }}/dist/backlog init" >&2; exit 1; }
    host={{ quote(host) }}
    if [ -z "$host" ]; then
        # The source address of the default route, i.e. this machine's LAN address.
        host=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}' || true)
        host=${host:-127.0.0.1}
    fi
    echo "board on http://$host:{{ port }} (open the ?token= URL printed below unless the host is 127.0.0.1)" >&2
    exec {{ board_dir }}/dist/backlog browser --port {{ port }} --host "$host" --no-open

# --- Combined ---

# Everything the pre-push hook runs
check: format-check lint typecheck semgrep semgrep-test duplication test build check-docs
