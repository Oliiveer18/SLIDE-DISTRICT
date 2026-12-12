/** Entorno nocturno para los reflejos del coche: cielo oscuro, tiras de luz y focos de color. */
import {
  BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, SphereGeometry, type Texture, type WebGLRenderer,
} from 'three';

export function createEnvironment(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  const sky = new SphereGeometry(20, 48, 24);
  scene.add(new Mesh(sky, new MeshBasicMaterial({ color: new Color(0.045, 0.06, 0.10), side: BackSide })));
  const panel = (x: number, y: number, z: number, w: number, h: number, d: number, color: [number, number, number], power: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: new Color(...color).multiplyScalar(power) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  // Tiras altas: son las que recorren capó y techo al girar.
  panel(6, 9, -3, 14, 0.8, 0.2, [1.0, 0.62, 0.28], 5);
  panel(-7, 10, 4, 12, 0.6, 0.2, [0.45, 0.85, 1.0], 4);
  panel(1, 12, 6, 3, 3, 0.2, [0.85, 0.9, 1.0], 2.2);
  // Horizonte: farolas, neones y ventanas alrededor.
  panel(14, 3, 2, 2.5, 1.2, 0.2, [1.0, 0.55, 0.18], 9);
  panel(-13, 2.5, -8, 2.0, 1.0, 0.2, [1.0, 0.55, 0.18], 7);
  panel(2, 2, -15, 9, 0.8, 0.2, [0.2, 0.9, 1.0], 4);
  panel(-9, 2, 12, 7, 0.9, 0.2, [1.0, 0.16, 0.45], 5);
  panel(11, 1.5, 11, 5, 0.7, 0.2, [0.8, 0.85, 1.0], 2);
  const pmrem = new PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.015).texture;
  pmrem.dispose();
  return texture;
}
