import { CATEGORY_VALUE, CUSTOM_COLORS } from './event-categories';
import { z } from 'zod';

export const signUpSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(72),
});

export const passwordsMatch = (a: unknown, b: unknown): boolean =>
  typeof a === 'string' && typeof b === 'string' && a === b;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(72),
});

export const resetRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

export const newPasswordSchema = z.object({
  password: z.string().min(10).max(72),
});

export const householdSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const HOUSEHOLD_ROLES = [
  'owner',
  'administrator',
  'adult',
  'teen',
  'viewer',
  'caregiver_guest',
] as const;
export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];

const uuid = z.string().uuid();
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optionalDate = z.preprocess((v) => (v === '' || v == null ? undefined : v), dateOnly.optional());

export const MODULE_VALUES = [
  'calendar', 'tasks', 'shopping', 'expenses', 'income', 'contracts', 'health', 'documents', 'chat', 'members', 'settings',
] as const;
export const ACTION_VALUES = ['view', 'create', 'edit', 'confirm', 'share', 'download', 'admin'] as const;

export const invitationSchema = z.object({
  household: uuid,
  role: z.enum(['administrator', 'adult', 'teen', 'viewer', 'caregiver_guest']),
  hours: z.coerce.number().int().min(1).max(720).default(72),
  expiresOn: optionalDate,
});
export const joinSchema = z.object({ code: z.string().trim().min(4).max(30) });
export const memberRefSchema = z.object({ household: uuid, user: uuid });
export const roleChangeSchema = memberRefSchema.extend({
  role: z.enum(['administrator', 'adult', 'teen', 'viewer', 'caregiver_guest']),
});
export const expirySchema = memberRefSchema.extend({ expiresOn: optionalDate });
export const overrideSchema = memberRefSchema.extend({
  module: z.enum(MODULE_VALUES),
  action: z.enum(ACTION_VALUES),
  mode: z.enum(['grant', 'deny', 'clear']),
});
export const managedProfileSchema = z.object({
  household: uuid,
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['child', 'dependent']),
  birthDate: optionalDate,
});
export const idSchema = z.object({ household: uuid, id: uuid });
export const occurrenceSchema = idSchema.extend({ index: z.coerce.number().int().min(0).max(19999) });
export const householdIdSchema = uuid;

// ---- Fase 2: calendario, tareas y responsabilidades ----
const optText = (max: number) =>
  z.preprocess((v) => (v == null || v === '' ? undefined : v), z.string().trim().max(max).optional());
const optUuid = z.preprocess((v) => (v == null || v === '' ? undefined : v), uuid.optional());
const dtLocal = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const optDt = z.preprocess((v) => (v == null || v === '' ? undefined : v), dtLocal.optional());
const checkbox = z.preprocess((v) => v === 'on' || v === 'true', z.boolean());
const freq = z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']).default('none');
const interval = z.coerce.number().int().min(1).max(52).default(1);

export const SECTIONS = ['hoy', 'calendario', 'tareas', 'responsabilidades', 'compra', 'gastos', 'salud', 'documentos', 'chat'] as const;
export const eventSchema = z.object({
  household: uuid, title: z.string().trim().min(1).max(120), description: optText(2000), location: optText(200),
  start: dtLocal, end: optDt, allDay: checkbox, notify: checkbox, category: z.string().regex(CATEGORY_VALUE).default('other'), visibility: z.enum(['household', 'private']).default('household'),
  freq, interval, until: optionalDate,
});
export const householdOnlySchema = z.object({ household: uuid });
export const eventCategorySchema = z.object({ household: uuid, name: z.string().trim().min(1).max(30), color: z.enum(CUSTOM_COLORS) });
export const eventCategoryDeleteSchema = z.object({ household: uuid, id: uuid });
export const eventUpdateSchema = eventSchema.pick({
  household: true, title: true, description: true, location: true, start: true, end: true, allDay: true, category: true,
}).extend({ id: uuid });
export const eventRespondSchema = z.object({ household: uuid, id: uuid, response: z.enum(['accepted', 'declined']) });

export const taskSchema = z.object({
  household: uuid, title: z.string().trim().min(1).max(120), notes: optText(2000),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  due: optDt, assignee: optUuid, freq, interval, until: optionalDate,
});
export const taskUpdateSchema = taskSchema.pick({
  household: true, title: true, notes: true, priority: true, due: true,
}).extend({ id: uuid });
export const taskRespondSchema = z.object({ household: uuid, id: uuid, accept: z.enum(['yes', 'no']) });
export const taskStatusSchema = z.object({ household: uuid, id: uuid, status: z.enum(['in_progress', 'done']) });
export const taskReassignSchema = z.object({ household: uuid, id: uuid, assignee: optUuid });

export const responsibilitySchema = z.object({
  household: uuid, title: z.string().trim().min(1).max(120), notes: optText(2000),
  owner: uuid, backup: optUuid,
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly', 'ongoing']).default('ongoing'),
  nextReview: optionalDate,
});
export const responsibilityUpdateSchema = z.object({
  household: uuid, id: uuid, owner: uuid, backup: optUuid, nextReview: optionalDate, archived: checkbox,
});

export const shoppingListSchema = z.object({ household: uuid, name: z.string().trim().min(1).max(80) });
export const shoppingItemSchema = z.object({
  household: uuid, list: uuid, name: z.string().trim().min(1).max(120), quantity: optText(40),
});
export const shoppingCheckSchema = z.object({ household: uuid, id: uuid, checked: z.enum(['yes', 'no']) });
export const shoppingListArchiveSchema = z.object({ household: uuid, id: uuid, archived: z.enum(['yes', 'no']) });
export const shoppingListRefSchema = z.object({ household: uuid, id: uuid });

export const EXPENSE_CATEGORIES = ['food', 'home', 'bills', 'rent', 'health', 'leisure', 'transport', 'kids', 'other'] as const;
export const EXPENSE_SCOPES = ['shared', 'personal'] as const;
export const EXPENSE_KINDS = ['one_off', 'fixed'] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const EXPENSE_SPLIT_MODES = ['equal', 'custom'] as const;
export const expenseSchema = z.object({
  household: uuid, description: z.string().trim().min(1).max(120), amount: z.string().max(20),
  // paidBy = 'pot' → pagado desde la cuenta común del hogar (no genera deudas entre miembros).
  category: z.enum(EXPENSE_CATEGORIES), date: isoDate, paidBy: uuid.or(z.literal('pot')),
  scope: z.enum(EXPENSE_SCOPES).default('shared'), kind: z.enum(EXPENSE_KINDS).default('one_off'),
  splitMode: z.enum(EXPENSE_SPLIT_MODES).default('equal'),
});
export const expenseUpdateSchema = expenseSchema.extend({ id: uuid });
export const settlementSchema = z.object({ household: uuid, from: uuid, to: uuid, amount: z.string().max(20) });

// Economía · cuenta común: aportación fija mensual por miembro y movimientos (extra / no hecha).
export const POT_MOVEMENT_KINDS = ['extra', 'missed'] as const;
export const potPlanSchema = z.object({ household: uuid, member: uuid, amount: z.string().max(20), start: isoDate });
export const potMovementSchema = z.object({
  household: uuid, member: uuid, amount: z.string().max(20), kind: z.enum(POT_MOVEMENT_KINDS), date: isoDate,
  note: z.string().trim().max(120).optional(),
});

// Economía · ingresos (Fase 1).
export const INCOME_FREQUENCIES = ['one_off', 'weekly', 'biweekly', 'monthly', 'yearly'] as const;
export const INCOME_STATUSES = ['previsto', 'recibido', 'cancelado'] as const;
export const incomeSchema = z.object({
  household: uuid, name: z.string().trim().min(1).max(120), amount: z.string().max(20),
  owner: uuid, scope: z.enum(EXPENSE_SCOPES).default('personal'),
  frequency: z.enum(INCOME_FREQUENCIES).default('monthly'), date: isoDate,
});
export const incomeUpdateSchema = incomeSchema.extend({ id: uuid });
export const incomeStatusSchema = z.object({ household: uuid, id: uuid, status: z.enum(INCOME_STATUSES) });

const subject = z.string().regex(/^[um]:[0-9a-f-]{36}$/i);
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
export const HEALTH_KINDS = ['medication', 'allergy', 'condition', 'note'] as const;
export const healthItemSchema = z.object({
  household: uuid, subject, kind: z.enum(HEALTH_KINDS), title: z.string().trim().min(1).max(120),
  detail: optText(1000), dose: optText(80), times: z.string().max(80).default(''),
  start: optionalDate, end: optionalDate,
}).transform((v) => ({ ...v, timesList: v.times.split(/[\s,;]+/).filter(Boolean) }))
  .refine((v) => v.timesList.every((t) => hhmm.test(t)) && v.timesList.length <= 8);
export const healthGrantSchema = z.object({ household: uuid, grantee: uuid, subject, level: z.enum(['view', 'log', 'manage']) });
export const healthItemUpdateSchema = z.object({
  household: uuid, id: uuid, title: z.string().trim().min(1).max(120),
  detail: optText(1000), dose: optText(80), times: z.string().max(80).default(''),
  start: optionalDate, end: optionalDate,
}).transform((v) => ({ ...v, timesList: v.times.split(/[\s,;]+/).filter(Boolean) }))
  .refine((v) => v.timesList.every((t) => hhmm.test(t)) && v.timesList.length <= 8);

export const stockSchema = z.object({ household: uuid, id: uuid, units: z.string().trim().max(6).default('') })
  .transform((v) => ({ ...v, unitsNum: v.units === '' ? null : Number(v.units) }))
  .refine((v) => v.unitsNum === null || (Number.isInteger(v.unitsNum) && v.unitsNum >= 0 && v.unitsNum <= 10000));
export const personCardSchema = z.object({
  household: uuid, subject, contacts: optText(1000), doctor: optText(300), insurance: optText(300), emergency: optText(1000),
});
export const checkinSchema = z.object({ household: uuid, subject, note: optText(200) });

export const healthDoseSchema = z.object({
  household: uuid, id: uuid, slot: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|prn)$/), status: z.enum(['given', 'skipped']), date: isoDate,
});

export const DOC_CATEGORIES = ['identity', 'medical', 'school', 'insurance', 'home', 'finance', 'other'] as const;
export const ECON_DOC_CATEGORIES = ['insurance', 'finance', 'home'] as const;
export const documentSchema = z.object({
  household: uuid, title: z.string().trim().min(1).max(120), category: z.enum(DOC_CATEGORIES),
  visibility: z.enum(['household', 'private']).default('household'), expires: optionalDate,
});

// Economía · contratos y seguros (Fase 2). Vencimiento + preaviso + documento opcional vinculado;
// reutiliza la frecuencia de ingresos (misma idea: periodicidad de un cargo).
export const CONTRACT_CATEGORIES = ['insurance', 'rent', 'mortgage', 'utility', 'subscription', 'other'] as const;
export const contractSchema = z.object({
  household: uuid, name: z.string().trim().min(1).max(120), category: z.enum(CONTRACT_CATEGORIES),
  provider: z.string().trim().max(120).optional().or(z.literal('')),
  amount: z.string().max(20), frequency: z.enum(INCOME_FREQUENCIES).default('monthly'),
  renewsOn: isoDate, noticeDays: z.coerce.number().int().min(0).max(365).optional(),
  document: uuid.optional().or(z.literal('')),
});
export const contractUpdateSchema = contractSchema.extend({ id: uuid });
export const payContractSchema = z.object({ household: uuid, id: uuid, recordExpense: z.enum(['yes', 'no']).default('yes') });

export const chatSchema = z.object({ household: uuid, body: z.string().trim().min(1).max(2000) });

export const linkCodeSchema = z.object({ household: uuid, code: z.string().trim().min(8).max(20) });
export const linkStatusSchema = z.object({ household: uuid, id: uuid, status: z.enum(['active', 'paused', 'ended']) });
export const eventShareSchema = z.object({ household: uuid, id: uuid, shared: z.enum(['true', 'false']) });

export const PUSH_GROUPS = ['health', 'reminders', 'tasks', 'invites', 'chat', 'other'] as const;
export const eventInviteSchema = z.object({ household: uuid, id: uuid });
export const linkedRsvpSchema = z.object({
  household: uuid, id: uuid, response: z.enum(['accepted', 'declined']), guests: z.coerce.number().int().min(0).max(20).default(1),
});

export const listShareSchema = z.object({ household: uuid, id: uuid, shared: z.enum(['true', 'false']) });
