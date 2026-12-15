/** Atlas de rótulos de neón en japonés: 8 horizontales arriba y 16 verticales abajo. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace } from 'three';

export const ATLAS_W = 2048, ATLAS_H = 1024;
export const H_SIGNS = ['ラーメン 一番', '居酒屋 やまと', 'CAFÉ 喫茶', 'SLIDE DISTRICT', '薬局 24H', 'カラオケ BOX', 'ゲームセンター', 'ホテル 月光'];
export const V_SIGNS = ['ラーメン', '居酒屋', '焼肉', '寿司', '酒', 'BAR', '麻雀', 'パチンコ', '喫茶', '夜', 'ホテル', 'KARAOKE', 'カラオケ', '薬', '歯科', '24H'];
const COLORS = ['#ff3b6b', '#2fe6ff', '#ffd23f', '#7dff8a', '#ff8a3b', '#f5f1ff', '#c77dff', '#ff5fd2'];
const FONT = '"Noto Sans JP","Noto Sans CJK JP","Hiragino Sans","Yu Gothic","Meiryo",sans-serif';

/** UV (u0, v0, u1, v1) de un rótulo; v crece hacia arriba como en Three. */
export function signUv(vertical: boolean, index: number): [number, number, number, number] {
  if (!vertical) {
    const col = index % 2, row = Math.floor(index / 2);
    const x = col * 1024, y = row * 128;
    return [(x + 4) / ATLAS_W, 1 - (y + 124) / ATLAS_H, (x + 1020) / ATLAS_W, 1 - (y + 4) / ATLAS_H];
  }
  const x = index * 128, y = 512;
  return [(x + 4) / ATLAS_W, 1 - (y + 508) / ATLAS_H, (x + 124) / ATLAS_W, 1 - (y + 4) / ATLAS_H];
}

function neon(c: CanvasRenderingContext2D, color: string, draw: () => void): void {
  c.save();
  c.fillStyle = color;
  c.shadowColor = color;
  c.shadowBlur = 18;
  draw();
  c.shadowBlur = 8;
  draw();
  c.shadowBlur = 0;
  c.fillStyle = '#ffffff';
  c.globalAlpha = 0.55;
  draw();
  c.restore();
}

export function createSignAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  H_SIGNS.forEach((text, i) => {
    const col = i % 2, row = Math.floor(i / 2), x = col * 1024, y = row * 128;
    const color = COLORS[(i * 3) % COLORS.length]!;
    c.fillStyle = 'rgba(8,6,16,0.92)';
    c.fillRect(x + 4, y + 4, 1016, 120);
    c.strokeStyle = color; c.lineWidth = 4; c.strokeRect(x + 10, y + 10, 1004, 108);
    c.font = `900 78px ${FONT}`;
    neon(c, color, () => c.fillText(text, x + 512, y + 68, 940));
  });
  V_SIGNS.forEach((text, i) => {
    const x = i * 128, y = 512, color = COLORS[(i * 5 + 2) % COLORS.length]!;
    c.fillStyle = 'rgba(8,6,16,0.92)';
    c.fillRect(x + 4, y + 4, 120, 504);
    c.strokeStyle = color; c.lineWidth = 4; c.strokeRect(x + 10, y + 10, 108, 492);
    const chars = [...text];
    const size = Math.min(84, 470 / chars.length);
    c.font = `900 ${size}px ${FONT}`;
    chars.forEach((ch, k) => neon(c, color, () => c.fillText(ch, x + 64, y + 14 + (k + 0.5) * (480 / chars.length), 100)));
  });
  const t = new CanvasTexture(canvas);
  t.colorSpace = NoColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  void SRGBColorSpace;
  return t;
}
