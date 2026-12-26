set -e
cd /home/claude/inside/people; g++ -O3 -march=native -ffast-math -o gen gen.cpp -lpthread; ./gen people.bin | grep -E "MB|!!"; gzip -9 -k -f people.bin; cd /home/claude/tools/studio; node run.mjs ${1:-a.mjs}
