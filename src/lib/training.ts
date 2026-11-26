/** Rutinas genéricas de gimnasio. Contenido fijo, sin datos personales. Textos en orden [es, ca, en]. */
type Text = readonly [string, string, string];

const EX = {
  squat: ['Sentadilla', 'Esquat', 'Squat'],
  legPress: ['Prensa de piernas', 'Premsa de cames', 'Leg press'],
  rdl: ['Peso muerto rumano', 'Pes mort romanès', 'Romanian deadlift'],
  lunge: ['Zancadas', 'Gambades', 'Lunges'],
  legCurl: ['Curl femoral', 'Curl femoral', 'Leg curl'],
  calf: ['Elevación de gemelos', 'Elevació de bessons', 'Calf raise'],
  bench: ['Press de banca', 'Press de banca', 'Bench press'],
  incline: ['Press inclinado con mancuernas', 'Press inclinat amb manuelles', 'Incline dumbbell press'],
  shoulder: ['Press de hombros', 'Press d’espatlles', 'Shoulder press'],
  lateral: ['Elevaciones laterales', 'Elevacions laterals', 'Lateral raise'],
  triceps: ['Extensión de tríceps en polea', 'Extensió de tríceps a la politja', 'Triceps pushdown'],
  pulldown: ['Jalón al pecho', 'Estirada al pit', 'Lat pulldown'],
  row: ['Remo en polea', 'Rem a la politja', 'Cable row'],
  facePull: ['Face pull', 'Face pull', 'Face pull'],
  biceps: ['Curl de bíceps', 'Curl de bíceps', 'Biceps curl'],
  plank: ['Plancha', 'Planxa', 'Plank'],
  crunch: ['Abdominales', 'Abdominals', 'Crunches'],
} satisfies Record<string, Text>;

type Item = readonly [keyof typeof EX, string];
export type Session = { name: Text; items: readonly Item[] };

const fullA: Session = { name: ['Cuerpo completo A', 'Cos sencer A', 'Full body A'], items: [['squat', '3 × 8-10'], ['bench', '3 × 8-10'], ['row', '3 × 10-12'], ['lateral', '2 × 12-15'], ['plank', '3 × 30 s']] };
const fullB: Session = { name: ['Cuerpo completo B', 'Cos sencer B', 'Full body B'], items: [['rdl', '3 × 8-10'], ['shoulder', '3 × 8-10'], ['pulldown', '3 × 10-12'], ['lunge', '2 × 10'], ['crunch', '3 × 15']] };
const fullC: Session = { name: ['Cuerpo completo C', 'Cos sencer C', 'Full body C'], items: [['legPress', '3 × 10-12'], ['incline', '3 × 8-10'], ['row', '3 × 10-12'], ['biceps', '2 × 12'], ['triceps', '2 × 12']] };
const upper: Session = { name: ['Tren superior', 'Tren superior', 'Upper body'], items: [['bench', '4 × 6-10'], ['row', '4 × 8-10'], ['shoulder', '3 × 8-10'], ['pulldown', '3 × 10-12'], ['biceps', '3 × 10-12'], ['triceps', '3 × 10-12']] };
const lower: Session = { name: ['Tren inferior', 'Tren inferior', 'Lower body'], items: [['squat', '4 × 6-10'], ['rdl', '3 × 8-10'], ['legPress', '3 × 10-12'], ['legCurl', '3 × 10-12'], ['calf', '4 × 12-15'], ['plank', '3 × 40 s']] };
const push: Session = { name: ['Empuje', 'Empenta', 'Push'], items: [['bench', '4 × 6-10'], ['incline', '3 × 8-12'], ['shoulder', '3 × 8-10'], ['lateral', '3 × 12-15'], ['triceps', '3 × 10-15']] };
const pull: Session = { name: ['Tirón', 'Tracció', 'Pull'], items: [['pulldown', '4 × 8-10'], ['row', '4 × 8-12'], ['facePull', '3 × 12-15'], ['biceps', '3 × 10-12'], ['crunch', '3 × 15']] };

/** Siete posiciones, de lunes a domingo; null = descanso. */
export const PLANS = {
  full3: [fullA, null, fullB, null, fullC, null, null],
  split4: [upper, lower, null, upper, lower, null, null],
  ppl6: [push, pull, lower, push, pull, lower, null],
} satisfies Record<string, ReadonlyArray<Session | null>>;
export type PlanKey = keyof typeof PLANS;

export const planKey = (v: string | undefined): PlanKey => (v && Object.hasOwn(PLANS, v) ? (v as PlanKey) : 'full3');
export const text = (v: Text, locale: string) => v[locale === 'ca' ? 1 : locale === 'en' ? 2 : 0];
export const exerciseName = (k: keyof typeof EX, locale: string) => text(EX[k], locale);
