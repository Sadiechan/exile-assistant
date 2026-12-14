// Lógica pura de la guía: sin Tauri ni DOM, para poder testearla.

export interface Reward {
  text: string;
  required: boolean;
}

export interface Step {
  area: string;
  title: string;
  objectives: string[];
  rewards?: Reward[];
  optional?: boolean;
  boss?: boolean;
}

export interface ActGuide {
  act: number;
  steps: Step[];
}

export interface GameState {
  area_id: string | null;
  area_level: number | null;
  area_name: string | null;
  character: string | null;
  class: string | null;
  level: number | null;
}

export type LevelVerdict = "bajo" | "ok" | "sobrado";

export interface LevelAdvice {
  verdict: LevelVerdict;
  target: [number, number];
  text: string;
}

/**
 * Rango recomendado frente al nivel de área: entre el nivel del área y +2,
 * y +1 a +2 antes de un jefe final. Regla inicial, a calibrar jugando.
 */
export function levelAdvice(charLevel: number, areaLevel: number, boss = false): LevelAdvice {
  const target: [number, number] = boss ? [areaLevel + 1, areaLevel + 2] : [areaLevel, areaLevel + 2];
  // Más de 3 por encima empieza a costar experiencia (margen de PoE 1, por confirmar en PoE 2).
  if (charLevel < target[0]) {
    return { verdict: "bajo", target, text: `Vas ${target[0] - charLevel} por debajo: mata lo que encuentres de camino.` };
  }
  if (charLevel > areaLevel + 3) {
    return { verdict: "sobrado", target, text: "Vas sobrado: no te pares a limpiar, avanza." };
  }
  return { verdict: "ok", target, text: "Nivel correcto para la zona." };
}

/** Índice del paso de la zona actual, o -1 si la zona no está en la guía. */
export function stepIndexFor(guide: ActGuide, areaId: string | null): number {
  if (!areaId) return -1;
  return guide.steps.findIndex((s) => s.area === areaId);
}

/** Siguiente paso no opcional tras `index`, o null si es el último. */
export function nextStep(guide: ActGuide, index: number): Step | null {
  for (let i = index + 1; i < guide.steps.length; i++) {
    const s = guide.steps.at(i);
    if (s && !s.optional) return s;
  }
  return null;
}
