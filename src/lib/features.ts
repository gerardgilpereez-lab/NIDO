/** Módulos ocultos por ahora (el código y los datos se conservan). */
export const FEATURES = {
  documents: false,
  // Conexión bancaria (Enable Banking): oculta hasta decidir cómo abrirla a más usuarios
  // (en modo restringido solo permite leer las cuentas vinculadas por el titular de la app).
  banking: false,
} as const;
