#!/bin/sh
cd "$(dirname "$0")/.."
exec node tools/diag-panels.cjs "$@"
