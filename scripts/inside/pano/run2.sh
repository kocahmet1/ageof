cd /home/claude/kasaba; export PTOP=34 PBOT=-22
P=/home/claude/inside/pano
r(){ SKIP=$8 $P/pano town.scn ground.bin $P/atlas_old.bin $P/$1.raw $5 $6 $2 $3 $4 $7 0 2 > $P/$1.log 2>&1; }
r cadde 55 20.5 1.9 4096 637 20 3
r okul -9 -53.75 3.2 6144 956 20 13
r saha -31.75 -61 3.2 6144 956 20 13
