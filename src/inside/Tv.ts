// What is on television: an evening match, the news, a drama, a cartoon. All of it made up.
import { dice, wander } from './math';

const TEAMS = ['OVASPOR', 'DEREBOYU', 'YENİKÖY SK', 'BAĞLAR', 'ÇINARSPOR', 'KALEİÇİ'];
const NEWS = ['Buğday hasadı bu yıl yüz güldürdü', 'Hafta sonu yağış bekleniyor', 'İlçede yeni park açıldı', 'Üretici pazarı salı günü kuruluyor', 'Amatör küme maçları başlıyor', 'Kış hazırlıkları tamamlandı', 'Okullarda ağaç dikme günü'];
const LINES = ['— Bana yalan söyledin, Kemal!', '— Bu köşk satılmayacak.', '— Her şeyi biliyorum artık...', '— Gitme, ne olur.', '— O mektubu kim yazdı?', '— Babam bunu duymasın.'];

export class Television {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private last = -1;
  /** Something the room can react to. */
  goalAt = -100;
  constructor() { this.canvas.width = 384; this.canvas.height = 216; this.g = this.canvas.getContext('2d')!; }

  program(t: number, hour: number, kids: boolean, seed: number): 'mac' | 'haber' | 'dizi' | 'cizgi' {
    const n = Math.floor(t / 260), r = dice(n, seed, 3);
    if (kids && hour < 20) return r < 0.75 ? 'cizgi' : 'dizi';
    if (hour > 18.8 && hour < 20) return 'haber';
    if (hour >= 20) return kids ? (r < 0.6 ? 'dizi' : 'mac') : r < 0.75 ? 'mac' : 'dizi';
    return r < 0.4 ? 'haber' : r < 0.7 ? 'mac' : 'dizi';
  }

  /** Returns true when the picture has changed. */
  draw(t: number, hour: number, kids: boolean, seed: number): boolean {
    const f = Math.floor(t * 12);
    if (f === this.last) return false;
    this.last = f;
    const g = this.g, W = 384, H = 216, what = this.program(t, hour, kids, seed), n = Math.floor(t / 260);
    g.save();
    if (what === 'mac') this.match(t, seed, n);
    else if (what === 'haber') {
      const a = g.createLinearGradient(0, 0, W, H); a.addColorStop(0, '#0d2f66'); a.addColorStop(1, '#3a78b8'); g.fillStyle = a; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,255,255,.08)'; for (let i = 0; i < 6; i++) g.fillRect(((i * 90 + t * 12) % 480) - 60, 0, 34, H);
      g.fillStyle = '#20242c'; g.beginPath(); g.moveTo(130, 190); g.quadraticCurveTo(136, 118, 175, 112); g.lineTo(209, 112); g.quadraticCurveTo(248, 118, 254, 190); g.fill();
      g.fillStyle = '#eee'; g.beginPath(); g.moveTo(180, 112); g.lineTo(204, 112); g.lineTo(192, 150); g.fill(); g.fillStyle = '#a02430'; g.fillRect(188, 116, 8, 34);
      const y = Math.sin(t * 3) * 1.2; g.fillStyle = '#d6a486'; g.beginPath(); g.ellipse(192, 84 + y, 22, 28, 0, 0, 7); g.fill(); g.fillStyle = '#2a1c14'; g.beginPath(); g.ellipse(192, 66 + y, 24, 15, 0, 0, 7); g.fill();
      g.fillStyle = '#222'; g.fillRect(182, 82 + y, 5, 3); g.fillRect(197, 82 + y, 5, 3); g.fillStyle = '#7a2a2a'; g.beginPath(); g.ellipse(192, 100 + y, 6, 1.5 + 2.5 * Math.abs(Math.sin(t * 11)), 0, 0, 7); g.fill();
      g.fillStyle = '#c01820'; g.fillRect(0, 168, W, 26); g.fillStyle = '#fff'; g.font = 'bold 17px sans-serif'; g.fillText(NEWS[Math.floor(t / 9) % NEWS.length], 12, 187);
      g.fillStyle = '#f4d030'; g.fillRect(0, 194, W, 22); g.fillStyle = '#111'; g.font = '13px sans-serif'; const tick = NEWS.join('   •   '); g.fillText(tick, W - ((t * 46) % 1500), 210); g.fillStyle = '#c01820'; g.fillRect(8, 8, 74, 22); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText('CANLI', 22, 24);
    } else if (what === 'dizi') {
      const shot = Math.floor(t / 5.5), k = dice(shot, seed), warm = k > 0.5; const a = g.createLinearGradient(0, 0, 0, H); a.addColorStop(0, warm ? '#5a3a24' : '#22303e'); a.addColorStop(1, warm ? '#c08a50' : '#5a7286'); g.fillStyle = a; g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,240,200,.35)'; g.fillRect(k > 0.3 ? 250 : 40, 20, 90, 110); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect((k > 0.3 ? 250 : 40) + 43, 20, 4, 110);
      const head = (x: number, y: number, r: number, hair: string, skin: string, coat: string, dir: number) => { g.fillStyle = coat; g.beginPath(); g.ellipse(x, y + r * 2.9, r * 2.1, r * 1.9, 0, 0, 7); g.fill(); g.fillStyle = hair; g.beginPath(); g.ellipse(x - dir * r * 0.15, y - r * 0.1, r * 1.12, r * 1.3, 0, 0, 7); g.fill(); g.fillStyle = skin; g.beginPath(); g.ellipse(x + dir * r * 0.22, y + r * 0.12, r * 0.86, r * 1.05, 0, 0, 7); g.fill(); g.fillStyle = '#1a1412'; g.fillRect(x + dir * r * 0.5, y, r * 0.16, r * 0.12); g.fillStyle = '#8a3a34'; g.fillRect(x + dir * r * 0.36, y + r * 0.62, r * 0.3, r * (0.08 + 0.12 * Math.abs(Math.sin(t * 9)))); };
      if (dice(shot, 5) > 0.45) { head(130, 92 + wander(t, 1) * 3, 34, '#2a1712', '#e0b294', '#7a2030', 1); head(262, 86 + wander(t, 2) * 3, 37, '#1c1410', '#c99272', '#2a3444', -1); } else head(192, 92 + wander(t, 3) * 3, 52, dice(shot, 6) > 0.5 ? '#3a1f14' : '#1c1410', '#d6a486', '#3a3040', dice(shot, 7) > 0.5 ? 1 : -1);
      g.fillStyle = 'rgba(0,0,0,.85)'; g.fillRect(0, 0, W, 18); g.fillRect(0, H - 18, W, 18); g.fillStyle = '#fff'; g.font = '15px sans-serif'; g.textAlign = 'center'; if (dice(shot, 8) > 0.35) g.fillText(LINES[Math.floor(dice(shot, 9) * LINES.length)], W / 2, H - 28);
    } else {
      g.fillStyle = '#7ad0f0'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff4b0'; g.beginPath(); g.arc(330, 40, 24, 0, 7); g.fill(); g.fillStyle = '#8ad05a'; for (let i = -1; i < 5; i++) { g.beginPath(); g.ellipse(i * 120 - ((t * 40) % 120) + 60, 226, 100, 70, 0, 0, 7); g.fill(); }
      const b = (x: number, c: string, ph: number, s: number) => { const y = 160 - Math.abs(Math.sin(t * 5 + ph)) * 46, q = 1 + 0.18 * Math.cos((t * 5 + ph) * 2); g.fillStyle = c; g.beginPath(); g.ellipse(x, y, 25 * s * q, (30 * s) / q, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x - 8 * s, y - 8 * s, 7 * s, 0, 7); g.arc(x + 9 * s, y - 8 * s, 7 * s, 0, 7); g.fill(); g.fillStyle = '#222'; g.beginPath(); g.arc(x - 6 * s, y - 7 * s, 3 * s, 0, 7); g.arc(x + 11 * s, y - 7 * s, 3 * s, 0, 7); g.fill(); g.strokeStyle = '#222'; g.lineWidth = 2.5; g.beginPath(); g.arc(x + 1, y + 4 * s, 9 * s, 0.2, 2.9); g.stroke(); g.fillStyle = '#e06030'; g.fillRect(x - 14 * s, y + 27 * s, 9 * s, 8); g.fillRect(x + 6 * s, y + 27 * s, 9 * s, 8); };
      b(150 + Math.sin(t) * 40, '#f0a030', 0, 1.1); b(250 + Math.cos(t * 0.8) * 40, '#e05a90', 1.2, 0.85);
    }
    g.restore();
    return true;
  }

  private match(t: number, seed: number, n: number): void {
    const g = this.g, W = 384, H = 216, a = Math.floor(dice(n, seed, 11) * TEAMS.length), b = (a + 1 + Math.floor(dice(n, seed, 12) * (TEAMS.length - 1))) % TEAMS.length, min = 12 + ((t % 260) / 260) * 74;
    const bx = wander(t * 0.23, seed) * 0.55 + wander(t * 0.7, seed + 1) * 0.35, by = wander(t * 0.31, seed + 2) * 0.7, cam = bx * 150;
    for (let i = -6; i < 7; i++) { g.fillStyle = i % 2 ? '#3f8a3a' : '#4a9a42'; g.fillRect(W / 2 + i * 60 - cam, 0, 60, H); }
    g.fillStyle = '#5a5a66'; g.fillRect(0, 0, W, 26); for (let i = 0; i < 90; i++) { g.fillStyle = ['#d04040', '#e0e0e0', '#4060b0', '#e0b040'][i % 4]; g.fillRect((i * 37 - cam * 0.6 + 900) % 420, 4 + (i * 7) % 18, 4, 5); }
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; g.strokeRect(W / 2 - 290 - cam, 40, 580, 160); g.beginPath(); g.moveTo(W / 2 - cam, 40); g.lineTo(W / 2 - cam, 200); g.stroke(); g.beginPath(); g.ellipse(W / 2 - cam, 120, 44, 27, 0, 0, 7); g.stroke(); for (const s of [-1, 1]) g.strokeRect(W / 2 + s * 250 - 40 - cam, 74, 80, 92);
    for (let i = 0; i < 20; i++) { const team = i % 2, px = W / 2 - cam + (((i * 0.37) % 1) - 0.5) * 460 + bx * 70 + wander(t * 0.5, i + 20) * 26, py = 52 + ((i * 0.618) % 1) * 132 + wander(t * 0.5, i + 50) * 14; g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(px - 5, py + 7, 12, 3); g.fillStyle = team ? '#f0f0f0' : '#c02030'; g.fillRect(px - 3, py - 6, 7, 8); g.fillStyle = team ? '#2040a0' : '#202020'; g.fillRect(px - 3, py + 1, 7, 4); g.fillStyle = '#c99272'; g.fillRect(px - 2, py - 10, 5, 4); }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(W / 2 - cam + bx * 270, 120 + by * 70 - Math.abs(Math.sin(t * 3)) * 5, 3.2, 0, 7); g.fill();
    const goals = [0, 1].map((q) => { let c = 0; for (let k = 0; k < 4; k++) if (dice(n, seed, q, k, 13) > 0.5 && min > dice(n, seed, q, k, 14) * 90) c++; return c; });
    const score = `${goals[0]}-${goals[1]}`; if (this.score !== score) { if (this.score && this.scoreOf === n) this.goalAt = t; this.score = score; this.scoreOf = n; }
    g.fillStyle = 'rgba(10,20,40,.88)'; g.fillRect(10, 8, 214, 20); g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.fillText(`${TEAMS[a]}  ${goals[0]} - ${goals[1]}  ${TEAMS[b]}`, 16, 22); g.fillStyle = '#f4d030'; g.fillRect(226, 8, 34, 20); g.fillStyle = '#111'; g.fillText(`${Math.floor(min)}'`, 233, 22);
    if (t - this.goalAt < 4 && t >= this.goalAt) { g.fillStyle = `rgba(240,40,40,${0.6 + 0.4 * Math.sin(t * 14)})`; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.fillText('GOOOL!', W / 2, 130); }
  }
  private score = '';
  private scoreOf = -1;
}
