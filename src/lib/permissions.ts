/**
 * Matriz de permisos por rol (valores por defecto).
 * Es la fuente de verdad: el seed SQL se genera con `npm run gen:permissions`
 * y una prueba comprueba que ambos coinciden. La seguridad real se aplica en la
 * base de datos (RLS + funciones); esto sirve también para decidir qué botones mostrar.
 */
export const ROLES = ['owner', 'administrator', 'adult', 'teen', 'viewer', 'caregiver_guest'] as const;
export type Role = (typeof ROLES)[number];

export const MODULES = [
  'calendar', 'tasks', 'shopping', 'expenses', 'income', 'contracts', 'health', 'documents', 'chat', 'members', 'settings',
] as const;
export type Module = (typeof MODULES)[number];

export const ACTIONS = ['view', 'create', 'edit', 'confirm', 'share', 'download', 'admin'] as const;
export type Action = (typeof ACTIONS)[number];

/** Módulos que un cuidador invitado nunca puede ver ni recibir por permiso extra. */
export const CAREGIVER_HARD_DENY: readonly Module[] = ['expenses', 'income', 'contracts', 'members', 'settings'];

/** Permisos de administración que no se pueden delegar a nadie que no sea owner/administrator. */
export const NON_DELEGABLE: ReadonlyArray<readonly [Module, Action]> = [
  ['members', 'admin'],
  ['settings', 'admin'],
];

const NO_ADMIN = ACTIONS.filter((a) => a !== 'admin');

type Defaults = Partial<Record<Module, readonly Action[]>>;

const ALL: Defaults = Object.fromEntries(MODULES.map((m) => [m, ACTIONS])) as Defaults;

export const ROLE_DEFAULTS: Record<Role, Defaults> = {
  owner: ALL,
  administrator: ALL,
  adult: {
    calendar: NO_ADMIN, tasks: NO_ADMIN, shopping: NO_ADMIN, expenses: NO_ADMIN, income: NO_ADMIN, contracts: NO_ADMIN,
    documents: NO_ADMIN, chat: NO_ADMIN,
    members: ['view', 'create', 'edit'],
    // health: sin permiso por defecto (dato sensible, se concede de forma explícita).
  },
  teen: {
    calendar: ['view', 'create', 'edit', 'confirm'],
    tasks: ['view', 'create', 'edit', 'confirm'],
    shopping: ['view', 'create', 'edit', 'confirm'],
    chat: ['view', 'create'],
    members: ['view'],
  },
  viewer: {
    calendar: ['view'], tasks: ['view'], shopping: ['view'], members: ['view'],
  },
  caregiver_guest: {}, // todo se concede explícitamente (y nunca gastos/miembros/ajustes)
};

export type Override = { module: Module; action: Action; allowed: boolean };

/** Réplica en TypeScript de `public.has_permission` (solo para la interfaz). */
export function can(role: Role | null, module: Module, action: Action, overrides: Override[] = []): boolean {
  if (!role) return false;
  if (role === 'caregiver_guest' && CAREGIVER_HARD_DENY.includes(module)) return false;
  if (NON_DELEGABLE.some(([m, a]) => m === module && a === action) && role !== 'owner' && role !== 'administrator') {
    return false;
  }
  const o = overrides.find((x) => x.module === module && x.action === action);
  if (o && role !== 'owner') return o.allowed;
  return ROLE_DEFAULTS[role][module]?.includes(action) ?? false;
}

export function matrixRows(): Array<[Role, Module, Action]> {
  const rows: Array<[Role, Module, Action]> = [];
  for (const role of ROLES) {
    for (const mod of MODULES) {
      for (const action of ROLE_DEFAULTS[role][mod] ?? []) rows.push([role, mod, action]);
    }
  }
  return rows;
}
