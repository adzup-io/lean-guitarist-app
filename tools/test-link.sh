#!/usr/bin/env bash
# Prints the app test link: opens the Lean Guitarist app signed in as the test buyer,
# with no email or code. Usage: bash tools/test-link.sh [preview address]
#   bash tools/test-link.sh                                            -> live app
#   bash tools/test-link.sh https://deploy-preview-37--leanguitar.netlify.app
# The key is never kept in this repo. It is read from the LEA112_TEST_LINK_KEY environment variable
# (any computer or cloud session, any AI tool), else from ~/.adzup_lea112_test_link_key (Cliff's Mac).
# Its master copy is the n8n credential "LEA112 | n8n | app test link". See docs/app-test-link.md.
set -u
KEYFILE="$HOME/.adzup_lea112_test_link_key"
if [ -n "${LEA112_TEST_LINK_KEY:-}" ]; then
  K=$(printf '%s' "$LEA112_TEST_LINK_KEY" | tr -d '\n\r ')
elif [ -s "$KEYFILE" ]; then
  K=$(tr -d '\n\r ' < "$KEYFILE")
else
  echo "No key: set LEA112_TEST_LINK_KEY or put it in $KEYFILE (see docs/app-test-link.md)"; exit 0
fi
LINK="https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=$K"
if [ $# -gt 0 ]; then
  TO=$(printf '%s' "$1" | sed -E 's#/+$##')
  case "$TO" in https://*) ;; *) echo "Not an app address: '$1' (give the full https:// preview address)"; exit 1;; esac
  LINK="$LINK&to=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$TO")"
fi
echo "$LINK"
