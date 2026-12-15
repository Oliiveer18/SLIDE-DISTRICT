/** Cámaras de los mundos en 3D. */
/**
 * Cámaras de la versión B. 0 = aérea inclinada (la original); 1 y 2 persiguen al coche.
 * back/up: metros detrás y por encima del coche; ahead/lift: punto al que mira (delante y arriba del coche).
 */
export const CAMERAS = [
  { name: 'aérea' },
  { name: 'persecución alta', back: 11.5, up: 6.2, ahead: 6, lift: 0.4, fov: 42, widen: 6 },
  { name: 'persecución baja', back: 7.6, up: 2.9, ahead: 4.5, lift: 0.9, fov: 52, widen: 9 },
] as const;
