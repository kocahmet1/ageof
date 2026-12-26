D=/home/claude/game/public/assets/inside; mkdir -p $D/tex $D/pano
cd /home/claude/inside/rooms/out && cp place/*.gz $D/ && cp tex/*.webp $D/tex/ && cp pano/*.webp $D/pano/ && cp /home/claude/inside/people/people.bin.gz $D/
du -sh $D; ls -la $D | awk '{print $5,$9}'
python3 /home/claude/inside/flat.py
