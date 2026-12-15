import { describe, expect, it } from 'vitest';
import kestrel from '../data/cars/kestrel.json';
import { applyTuning, buy, equip, measure, MAX_LEVEL, newSave, PARTS, sanitize, STOCK } from './tuning';
import type { CarParams } from './vehicle';

const base = kestrel as CarParams;

describe('garaje', () => {
  it('el coche de serie no cambia', () => {
    expect(applyTuning(base, STOCK)).toEqual(base);
  });
  it('no modifica el original', () => {
    const copy = JSON.stringify(base);
    applyTuning(base, { ...STOCK, motor: 3, peso: 3 });
    expect(JSON.stringify(base)).toBe(copy);
  });
  it('cada pieza mejora lo que promete', () => {
    const s0 = measure(base);
    const motor = measure(applyTuning(base, { ...STOCK, motor: 3 }));
    expect(motor.zeroTo150).toBeLessThan(s0.zeroTo150);
    expect(motor.topKmh).toBeGreaterThan(s0.topKmh);
    expect(measure(applyTuning(base, { ...STOCK, frenos: 3 })).brake100).toBeLessThan(s0.brake100);
    expect(measure(applyTuning(base, { ...STOCK, neumaticos: 3 })).gripG).toBeGreaterThan(s0.gripG);
    expect(measure(applyTuning(base, { ...STOCK, peso: 3 })).zeroTo150).toBeLessThan(s0.zeroTo150);
    expect(applyTuning(base, { ...STOCK, suspension: 3 }).spinDamping).toBeGreaterThan(base.spinDamping);
    expect(applyTuning(base, { ...STOCK, diferencial: 3 }).driftGripLoss).toBeGreaterThan(base.driftGripLoss);
  });
  it('los niveles son crecientes en precio', () => {
    for (const p of PARTS) expect(p.prices[0] < p.prices[1] && p.prices[1] < p.prices[2]).toBe(true);
  });
  it('comprar descuenta, monta y respeta el máximo', () => {
    const s = newSave();
    s.credits = 1e6;
    for (let i = 0; i < MAX_LEVEL; i++) expect(buy(s, 'motor')).toBe(true);
    expect(buy(s, 'motor')).toBe(false);
    expect(s.owned.motor).toBe(MAX_LEVEL);
    expect(s.credits).toBe(1e6 - PARTS[0]!.prices.reduce((a, b) => a + b, 0));
  });
  it('sin puntos no se compra', () => {
    const s = newSave();
    s.credits = 10;
    expect(buy(s, 'motor')).toBe(false);
    expect(s.credits).toBe(10);
  });
  it('se puede volver a montar un nivel que ya tienes, pero no uno que no', () => {
    const s = newSave();
    s.credits = 1e5;
    buy(s, 'frenos'); buy(s, 'frenos');
    expect(equip(s, 'frenos', 1)).toBe(true);
    expect(s.equipped.frenos).toBe(1);
    expect(equip(s, 'frenos', 3)).toBe(false);
  });
  it('un guardado corrupto vuelve a valores seguros', () => {
    const s = sanitize({ credits: -5, owned: { motor: 99, frenos: 'x' }, equipped: { motor: 7 } });
    expect(s.credits).toBe(newSave().credits);
    expect(s.owned.motor).toBe(MAX_LEVEL);
    expect(s.equipped.motor).toBe(MAX_LEVEL);
    expect(s.owned.frenos).toBe(0);
    expect(sanitize('basura')).toEqual(newSave());
  });
});
