#!/bin/zsh
set -e
for f in server/*.js; do node --check "$f"; done
npm run build --prefix client
echo "CHECK OK"
