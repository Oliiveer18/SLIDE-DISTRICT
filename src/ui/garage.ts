import { applyTuning, buy, equip, type GarageSave, MAX_LEVEL, measure, newSave, PARTS, priceOf, sanitize, type CarStats } from '../core/tuning';
import type { CarParams } from '../core/vehicle';

const KEY = 'slide-district:garaje';
const fmt = (n: number) => n.toLocaleString('es-ES');

export class Garage {
  save: GarageSave;
  private root: HTMLElement;
  private onClose: () => void;

  constructor(root: HTMLElement, private base: CarParams, onClose: () => void) {
    this.root = root;
    this.onClose = onClose;
    let raw: unknown = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* sin almacenamiento */ }
    this.save = raw ? sanitize(raw) : newSave();
  }

  /** Parámetros del coche con las piezas montadas. */
  params(): CarParams { return applyTuning(this.base, this.save.equipped); }

  /** Puntos ganados conduciendo. */
  earn(points: number): void {
    if (points <= 0) return;
    this.save.credits += Math.floor(points);
    this.persist();
  }

  private persist(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.save)); } catch { /* sin almacenamiento */ }
  }

  open(): void { this.render(); this.root.hidden = false; }
  close(): void { this.root.hidden = true; this.persist(); this.onClose(); }

  private bars(now: CarStats, stock: CarStats): string {
    // Cada barra va de "peor que el de serie" a "mejor que el máximo posible": mejora = más larga.
    const row = (label: string, value: string, ratio: number, delta: number) =>
      `<div class="stat"><span>${label}</span><div class="bar"><i style="width:${Math.max(6, Math.min(100, ratio * 100)).toFixed(0)}%"></i></div><b>${value}${delta ? ` <small class="${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${delta.toFixed(1)}</small>` : ''}</b></div>`;
    return [
      row('0–150 km/h', `${now.zeroTo150.toFixed(1)} s`, stock.zeroTo150 / now.zeroTo150 / 1.5, stock.zeroTo150 - now.zeroTo150),
      row('Punta', `${now.topKmh.toFixed(0)} km/h`, now.topKmh / stock.topKmh / 1.3, now.topKmh - stock.topKmh),
      row('Agarre', `${now.gripG.toFixed(2)} g`, now.gripG / stock.gripG / 1.3, now.gripG - stock.gripG),
      row('Frenada 100→0', `${now.brake100.toFixed(0)} m`, stock.brake100 / now.brake100 / 1.5, stock.brake100 - now.brake100),
    ].join('');
  }

  private render(): void {
    const s = this.save;
    const stock = measure(this.base), now = measure(this.params());
    const rows = PARTS.map((part) => {
      const owned = s.owned[part.id], eq = s.equipped[part.id];
      const pips = Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < eq ? 'on' : i < owned ? 'own' : ''}"></i>`).join('');
      const next = owned + 1, cost = next <= MAX_LEVEL ? priceOf(part, next) : 0;
      const canBuy = next <= MAX_LEVEL && s.credits >= cost;
      const buyLabel = next > MAX_LEVEL ? 'Máximo' : `Mejorar · ${fmt(cost)}`;
      return `<div class="part"><div class="top"><b>${part.name}</b><div class="pips">${pips}</div></div><small>${part.note}</small>
        <div class="acts"><button data-act="down" data-id="${part.id}" ${eq <= 0 ? 'disabled' : ''} aria-label="Montar nivel inferior">−</button>
        <button data-act="up" data-id="${part.id}" ${eq >= owned ? 'disabled' : ''} aria-label="Montar nivel superior">+</button>
        <button data-act="buy" data-id="${part.id}" class="${canBuy ? 'primary' : ''}" ${canBuy ? '' : 'disabled'}>${buyLabel}</button></div></div>`;
    }).join('');
    this.root.innerHTML = `<div class="garageHead"><h2>GARAJE · KESTREL</h2><div class="credits"><small>PUNTOS</small><b>${fmt(s.credits)}</b></div><button id="garageClose" class="primary">Volver</button></div>
      <div class="garageBody"><div class="parts">${rows}</div><div class="stats"><h3>Prestaciones</h3>${this.bars(now, stock)}
      <p class="hint">Gana puntos derrapando: se acumulan al cobrar la cadena. Las piezas que compras son tuyas; puedes montar un nivel menor gratis si prefieres un coche más manejable.</p></div></div>`;
    this.root.onclick = (e) => {
      const t = (e.target as HTMLElement).closest('button');
      if (!t) return;
      if (t.id === 'garageClose') { this.close(); return; }
      const id = t.dataset.id as keyof GarageSave['equipped'] | undefined;
      if (!id) return;
      if (t.dataset.act === 'buy') buy(this.save, id);
      else if (t.dataset.act === 'up') equip(this.save, id, this.save.equipped[id] + 1);
      else if (t.dataset.act === 'down') equip(this.save, id, this.save.equipped[id] - 1);
      this.persist();
      this.render();
    };
  }
}
