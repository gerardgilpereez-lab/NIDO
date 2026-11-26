/**
 * Entrenamiento: rutinas genéricas de gimnasio. Contenido fijo, sin datos personales ni tablas.
 * Textos en orden [es, ca, en].
 */
type Text = readonly [string, string, string];
export type Muscle = 'legs' | 'chest' | 'back' | 'shoulders' | 'arms' | 'core';
type Exercise = { name: Text; muscle: Muscle; cue: Text };

const EX = {
  squat: { name: ['Sentadilla', 'Esquat', 'Squat'], muscle: 'legs', cue: ['Pies a la anchura de los hombros, espalda recta y baja como si te sentaras.', 'Peus a l’amplada de les espatlles, esquena recta i baixa com si t’asseguessis.', 'Feet shoulder-width apart, back straight, sit down and back.'] },
  legPress: { name: ['Prensa de piernas', 'Premsa de cames', 'Leg press'], muscle: 'legs', cue: ['Baja hasta 90° sin despegar la zona lumbar del respaldo.', 'Baixa fins a 90° sense separar la zona lumbar del respatller.', 'Lower to 90° without lifting your lower back off the pad.'] },
  rdl: { name: ['Peso muerto rumano', 'Pes mort romanès', 'Romanian deadlift'], muscle: 'legs', cue: ['Rodillas algo flexionadas; lleva la cadera atrás con la barra pegada a las piernas.', 'Genolls una mica flexionats; porta el maluc enrere amb la barra a prop de les cames.', 'Soft knees; push your hips back and keep the bar close to your legs.'] },
  lunge: { name: ['Zancadas', 'Gambades', 'Lunges'], muscle: 'legs', cue: ['Paso largo y tronco erguido; la rodilla de atrás casi toca el suelo.', 'Passa llarga i tronc dret; el genoll de darrere gairebé toca a terra.', 'Long step, upright torso; back knee nearly touches the floor.'] },
  legCurl: { name: ['Curl femoral', 'Curl femoral', 'Leg curl'], muscle: 'legs', cue: ['Sube controlando y baja despacio, sin balancear.', 'Puja controlant i baixa a poc a poc, sense balancejar.', 'Curl with control and lower slowly, no swinging.'] },
  calf: { name: ['Elevación de gemelos', 'Elevació de bessons', 'Calf raise'], muscle: 'legs', cue: ['Sube del todo, aguanta un segundo y baja despacio.', 'Puja del tot, aguanta un segon i baixa a poc a poc.', 'Rise all the way, hold a second, lower slowly.'] },
  bench: { name: ['Press de banca', 'Press de banca', 'Bench press'], muscle: 'chest', cue: ['Escápulas juntas y pies firmes; baja la barra a la mitad del pecho.', 'Omòplats junts i peus ferms; baixa la barra a la meitat del pit.', 'Shoulder blades back, feet planted; lower to mid-chest.'] },
  incline: { name: ['Press inclinado con mancuernas', 'Press inclinat amb manuelles', 'Incline dumbbell press'], muscle: 'chest', cue: ['Banco a unos 30°; codos ligeramente cerrados.', 'Banc a uns 30°; colzes lleugerament tancats.', 'Bench at about 30°; elbows slightly tucked.'] },
  shoulder: { name: ['Press de hombros', 'Press d’espatlles', 'Shoulder press'], muscle: 'shoulders', cue: ['Abdomen firme; empuja hacia arriba sin arquear la espalda.', 'Abdomen ferm; empeny amunt sense arquejar l’esquena.', 'Brace your core; press up without arching your back.'] },
  lateral: { name: ['Elevaciones laterales', 'Elevacions laterals', 'Lateral raise'], muscle: 'shoulders', cue: ['Peso ligero; sube hasta la altura de los hombros.', 'Pes lleuger; puja fins a l’alçada de les espatlles.', 'Light weight; raise to shoulder height.'] },
  triceps: { name: ['Extensión de tríceps en polea', 'Extensió de tríceps a la politja', 'Triceps pushdown'], muscle: 'arms', cue: ['Codos pegados al cuerpo; solo se mueve el antebrazo.', 'Colzes enganxats al cos; només es mou l’avantbraç.', 'Elbows pinned to your sides; only your forearms move.'] },
  pulldown: { name: ['Jalón al pecho', 'Estirada al pit', 'Lat pulldown'], muscle: 'back', cue: ['Lleva la barra a la parte alta del pecho juntando las escápulas.', 'Porta la barra a la part alta del pit ajuntant els omòplats.', 'Pull the bar to your upper chest, squeezing your shoulder blades.'] },
  row: { name: ['Remo en polea', 'Rem a la politja', 'Cable row'], muscle: 'back', cue: ['Pecho alto; tira con los codos hacia atrás.', 'Pit amunt; estira amb els colzes cap enrere.', 'Chest up; drive your elbows back.'] },
  facePull: { name: ['Face pull', 'Face pull', 'Face pull'], muscle: 'shoulders', cue: ['Tira de la cuerda hacia la cara abriendo los codos.', 'Estira la corda cap a la cara obrint els colzes.', 'Pull the rope towards your face, elbows high.'] },
  biceps: { name: ['Curl de bíceps', 'Curl de bíceps', 'Biceps curl'], muscle: 'arms', cue: ['Sin balanceo; baja del todo en cada repetición.', 'Sense balanceig; baixa del tot a cada repetició.', 'No swinging; lower all the way each rep.'] },
  plank: { name: ['Plancha', 'Planxa', 'Plank'], muscle: 'core', cue: ['Cuerpo en línea recta; aprieta abdomen y glúteos.', 'Cos en línia recta; estreny abdomen i glutis.', 'Body in a straight line; squeeze abs and glutes.'] },
  crunch: { name: ['Abdominales', 'Abdominals', 'Crunches'], muscle: 'core', cue: ['Sube despacio sin tirar del cuello.', 'Puja a poc a poc sense estirar el coll.', 'Curl up slowly without pulling on your neck.'] },
} satisfies Record<string, Exercise>;

export type ExerciseKey = keyof typeof EX;
type Item = readonly [ExerciseKey, number, string]; // ejercicio, series, repeticiones
export type Session = { name: Text; items: readonly Item[] };

const fullA: Session = { name: ['Cuerpo completo A', 'Cos sencer A', 'Full body A'], items: [['squat', 3, '8-10'], ['bench', 3, '8-10'], ['row', 3, '10-12'], ['lateral', 2, '12-15'], ['plank', 3, '30 s']] };
const fullB: Session = { name: ['Cuerpo completo B', 'Cos sencer B', 'Full body B'], items: [['rdl', 3, '8-10'], ['shoulder', 3, '8-10'], ['pulldown', 3, '10-12'], ['lunge', 2, '10'], ['crunch', 3, '15']] };
const fullC: Session = { name: ['Cuerpo completo C', 'Cos sencer C', 'Full body C'], items: [['legPress', 3, '10-12'], ['incline', 3, '8-10'], ['row', 3, '10-12'], ['biceps', 2, '12'], ['triceps', 2, '12']] };
const upper: Session = { name: ['Tren superior', 'Tren superior', 'Upper body'], items: [['bench', 4, '6-10'], ['row', 4, '8-10'], ['shoulder', 3, '8-10'], ['pulldown', 3, '10-12'], ['biceps', 3, '10-12'], ['triceps', 3, '10-12']] };
const lower: Session = { name: ['Tren inferior', 'Tren inferior', 'Lower body'], items: [['squat', 4, '6-10'], ['rdl', 3, '8-10'], ['legPress', 3, '10-12'], ['legCurl', 3, '10-12'], ['calf', 4, '12-15'], ['plank', 3, '40 s']] };
const push: Session = { name: ['Empuje', 'Empenta', 'Push'], items: [['bench', 4, '6-10'], ['incline', 3, '8-12'], ['shoulder', 3, '8-10'], ['lateral', 3, '12-15'], ['triceps', 3, '10-15']] };
const pull: Session = { name: ['Tirón', 'Tracció', 'Pull'], items: [['pulldown', 4, '8-10'], ['row', 4, '8-12'], ['facePull', 3, '12-15'], ['biceps', 3, '10-12'], ['crunch', 3, '15']] };

/** Sesiones de cada plan, en orden, y los días en que caen por defecto (0 = lunes … 6 = domingo). */
export const PLANS = {
  full3: { sessions: [fullA, fullB, fullC], days: [0, 2, 4] },
  split4: { sessions: [upper, lower, upper, lower], days: [0, 1, 3, 4] },
  ppl6: { sessions: [push, pull, lower, push, pull, lower], days: [0, 1, 2, 3, 4, 5] },
} satisfies Record<string, { sessions: readonly Session[]; days: readonly number[] }>;
export type PlanKey = keyof typeof PLANS;
export const PLAN_KEYS = Object.keys(PLANS) as PlanKey[];
export const PLAN_COOKIE = 'nido_gym';
export const DAYS_COOKIE = 'nido_gym_days';
export const GYM_HIDE_COOKIE = 'nido_gym_hide';
export const REST_SECONDS = [60, 90, 120] as const;

/** Días elegidos («1,3,5»). Si no encajan con el plan (número o valores), se usan los de por defecto. */
export function parseDays(value: string | undefined, plan: PlanKey): number[] {
  const need = PLANS[plan].sessions.length;
  const list = (value ?? '').split(',').filter(Boolean).map(Number);
  const ok = list.length === need && new Set(list).size === need && list.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  return ok ? [...list].sort((x, y) => x - y) : [...PLANS[plan].days];
}

/** Semana de lunes a domingo: la sesión de cada día o null si es descanso. */
export function weekFor(plan: PlanKey, days: number[]): Array<Session | null> {
  const week: Array<Session | null> = Array(7).fill(null);
  days.forEach((d, i) => { week[d] = PLANS[plan].sessions[i]; });
  return week;
}

export const planKey = (v: string | undefined): PlanKey => (v && Object.hasOwn(PLANS, v) ? (v as PlanKey) : 'full3');
export const text = (v: Text, locale: string) => v[locale === 'ca' ? 1 : locale === 'en' ? 2 : 0];
export const exercise = (k: ExerciseKey) => EX[k];

/** Minutos aproximados: 10 de calentamiento y unos 2,5 por serie (con su descanso), redondeado a 5. */
export const minutes = (s: Session) => Math.round((10 + s.items.reduce((n, [, sets]) => n + sets, 0) * 2.5) / 5) * 5;
/** Grupos musculares de la sesión, sin repetir y en el orden en que aparecen. */
export const muscles = (s: Session): Muscle[] => [...new Set(s.items.map(([k]) => EX[k].muscle as Muscle))];
