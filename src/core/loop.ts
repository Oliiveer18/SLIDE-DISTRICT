/** Paso fijo: la simulación da el mismo resultado a 30, 60 o 120 Hz de pantalla. */
export const FIXED_DT = 1 / 120;

export class FixedStepper {
  private acc = 0;
  constructor(private readonly maxSteps = 8) {}
  /** Devuelve cuántos pasos fijos tocan y el factor de interpolación para dibujar. */
  advance(frameSeconds: number): { steps: number; alpha: number } {
    this.acc += Math.max(0, frameSeconds);
    let steps = Math.floor(this.acc / FIXED_DT + 1e-9);
    if (steps > this.maxSteps) {
      steps = this.maxSteps; // tras un parón no se intenta recuperar todo
      this.acc = steps * FIXED_DT;
    }
    this.acc = Math.max(0, this.acc - steps * FIXED_DT);
    return { steps, alpha: this.acc / FIXED_DT };
  }
}
