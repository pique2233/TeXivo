#!/bin/bash
cd "$(dirname "$0")"
clear
echo "================================"
echo "  TeXivo"
echo "  http://localhost:${PORT:-3939}"
echo "================================"
echo ""
node server.js
