set shell := ["bash", "-eu", "-o", "pipefail", "-c"]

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
    pnpm exec tsc -p tsconfig.build.json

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
    pnpm exec vitest run {{ args }}

# --- Dogfooding ---

# Sample the generator on .langium grammars: parse failures, lexer rejections, warnings
dogfood +grammars:
    node scripts/dogfood.ts {{ grammars }}

# Pack the library into PROJECT/vendor/ for a project to depend on
vendor project: build
    scripts/vendor.sh "{{ project }}"

# --- Combined ---

# Everything the pre-push hook runs
check: format-check lint typecheck test build
