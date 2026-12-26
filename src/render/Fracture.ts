// Cut in texture space, then move the intact pieces in world pixels.
// Each Voronoi cell is convex and can be rendered with one triangle fan.
type Point = { x: number; y: number };
export interface Shard {
  points: Point[];
  u: number;
  v: number;
  delay: number;
  travel: number;
  drop: number;
  scatter: number;
  turn: number;
}

function bisect(polygon: Point[], a: Point, b: Point): Point[] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const limit = (dx*(a.x+b.x)+dy*(a.y+b.y))*.5;
  const out: Point[] = [];
  let p = polygon[polygon.length-1];
  let side = dx*p.x+dy*p.y-limit;
  for(const q of polygon) {
    const next = dx*q.x+dy*q.y-limit;
    if ((side>0)!==(next>0)) {
      const t = side/(side-next);
      out.push({x:p.x+t*(q.x-p.x),y:p.y+t*(q.y-p.y)});
    }
    if (next<=0) out.push(q);
    p=q;
    side=next;
  }
  return out;
}

export function fracture(width: number, height: number, anchor: number, base: number, seed: number): Shard[] {
  let state = seed|0;
  const random = () => (state = (Math.imul(1664525,state)+1013904223)>>>0) / 4294967296;
  const columns = Math.max(3,Math.min(7,Math.round(width/35)));
  const rows = Math.max(4,Math.min(7,Math.round(height/34)));
  const sites: Point[] = [];
  for (let j=0;j<rows;j++) for (let i=0;i<columns;i++)
    sites.push({x:(i+.08+.84*random())/columns,y:(j+.08+.84*random())/rows});

  const side = random()>.5?1:-1;
  return sites.map(site => {
    let points = [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
    for(const other of sites) if(site!==other) points=bisect(points,site,other);
    const u=points.reduce((sum,p)=>sum+p.x,0)/points.length;
    const v=points.reduce((sum,p)=>sum+p.y,0)/points.length;
    // The supporting walls give way first. Failure travels across the
    // facade and the upper storeys have farther to fall under gravity.
    const delay=.045 + .21*(1-v) + .19*(.5+side*(u-.5)) + random()*.135;
    const landing=height*(.105*random()-.06) + base*.16;
    const drop=Math.max(0,landing - ((v-anchor)*height+base));
    const scatter=width*((u-.5)*(.31-v*.41) + (random()-.5)*.16);
    const turn=(random()-.5)*(1.26+.87*(1-v));
    const travel=.11+Math.sqrt(2*drop/1020);
    return { points,u,v,delay,drop,scatter,turn,travel };
  });
}

export function fall(piece: Shard, age: number) {
  const t = Math.max(0,age-piece.delay);
  const a = Math.min(1,t/piece.travel);
  const after = Math.max(0,t-piece.travel);
  const bounce = Math.sin(Math.min(1,after/.164)*Math.PI);
  const y = piece.drop*a*a - bounce*Math.min(6,piece.drop*.075);
  const x = piece.scatter*(.32*a+.68*a*a + .1*Math.min(1,after/.18));
  const angle = piece.turn*(a*a+.075*bounce);
  // Pitch into the rubble on contact. Foreshortening is per loose face.
  const settle = Math.min(1, after/.27);
  const pitch = 1 - .74*settle;
  const alpha = 1 - settle*settle;
  const shade = Math.min(1,a*.69+after);
  return { x,y,angle,alpha,shade,pitch };
}
