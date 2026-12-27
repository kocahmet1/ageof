#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
g++ -O3 -march=native -ffast-math -o "$work/gen" gen.cpp -lpthread
"$work/gen" "$work/people.bin"
gzip -9n "$work/people.bin"
mv "$work/people.bin.gz" ../../../public/assets/inside/people.bin.gz
