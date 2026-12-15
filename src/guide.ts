// Lógica pura de la guía: sin Tauri ni DOM, para poder testearla.

export interface Reward {
  text: string;
  required: boolean;
}

export interface Step {
  /** Id interno del área (`G2_4_1`). Sin él, la zona se reconoce por su nombre (`title`). */
  area?: string;
  /** Otros ids que cuentan como la misma zona (variantes de un mismo mapa). */
  alt_areas?: string[];
  title: string;
  objectives: string[];
  rewards?: Reward[];
  optional?: boolean;
  boss?: boolean;
  /** Ciudad: no se da consejo de nivel. */
  town?: boolean;
  /** Se puede hacer en cualquier orden con los pasos flexibles vecinos. */
  flexible?: boolean;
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

export type LevelVerdict = "under" | "ok" | "over";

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
    return { verdict: "under", target, text: `${target[0] - charLevel} below target: kill what you meet on the way.` };
  }
  if (charLevel > areaLevel + 3) {
    return { verdict: "over", target, text: "Overleveled: skip the clearing and push on." };
  }
  return { verdict: "ok", target, text: "Right level for this zone." };
}

/** Índice del paso de la zona actual, o -1 si la zona no está en la guía. */
export function stepIndexFor(guide: ActGuide, areaId: string | null): number {
  if (!areaId) return -1;
  return guide.steps.findIndex((s) => s.area === areaId || (s.alt_areas ?? []).includes(areaId));
}

/** Índice del paso cuyo nombre coincide con la zona (para áreas sin id conocido). */
export function stepIndexByName(guide: ActGuide, areaName: string | null): number {
  if (!areaName) return -1;
  const n = areaName.trim().toLowerCase();
  return guide.steps.findIndex((s) => s.title.toLowerCase() === n);
}

export interface Located {
  guide: ActGuide;
  index: number;
  step: Step;
}

/**
 * Busca la zona actual en todas las guías: primero por id interno y, si no
 * aparece, por el nombre que da la línea `[SCENE] Set Source`.
 */
export function locate(guides: ActGuide[], state: Pick<GameState, "area_id" | "area_name">): Located | null {
  for (const by of [(g: ActGuide) => stepIndexFor(g, state.area_id), (g: ActGuide) => stepIndexByName(g, state.area_name)]) {
    for (const guide of guides) {
      const index = by(guide);
      const step = guide.steps.at(index);
      if (index >= 0 && step) return { guide, index, step };
    }
  }
  return null;
}

/** Siguiente paso no opcional tras `index`, o null si es el último. */
export function nextStep(guide: ActGuide, index: number): Step | null {
  for (let i = index + 1; i < guide.steps.length; i++) {
    const s = guide.steps.at(i);
    if (s && !s.optional) return s;
  }
  return null;
}
