#!/bin/bash
cd "$(dirname "$0")"
echo "Starting TeXivo..."
echo "Open http://localhost:${PORT:-3939} in your browser"
node server.js
