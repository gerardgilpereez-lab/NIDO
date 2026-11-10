// Genera las filas SQL del seed de role_permissions a partir de src/lib/permissions.ts
// Uso: npm run gen:permissions
import { matrixRows } from '../src/lib/permissions.ts';

const rows = matrixRows().map(([r, m, a]) => `  ('${r}', '${m}', '${a}')`).join(',\n');
console.log(`insert into public.role_permissions (role, module, action) values\n${rows};`);
