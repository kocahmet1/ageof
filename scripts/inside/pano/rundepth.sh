cd /home/claude/kasaba; export PTOP=34 PBOT=-22
P=/home/claude/inside/pano
r(){ SKIP=$8 $P/pano town.scn ground.bin $P/atlas_old.bin $P/z_$1.raw $5 $6 $2 $3 $4 $7 0 0 > $P/z_$1.log 2>&1; }
r bahce 16.4 49.4 3.2 1536 239 6 10.5
r pazar 60.5 48.1 3.4 1536 239 6 11.5
r okul -9 -53.75 3.2 1536 239 6 13
r saha -31.75 -61 3.2 1536 239 6 13
