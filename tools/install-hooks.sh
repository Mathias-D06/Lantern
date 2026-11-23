#!/bin/sh
# .git/hooks isn't committed, so point git at the committed hooks in tools/hooks/. Run once per clone.
cd "$(dirname "$0")/.." && git config core.hooksPath tools/hooks && echo "Hooks installed: core.hooksPath=tools/hooks"
