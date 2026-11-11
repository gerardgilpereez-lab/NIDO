/** Tipos de evento y su color (la guía de colores del calendario sale de esta lista). */
export const EVENT_CATEGORIES = ['family', 'medical', 'school', 'party', 'sport', 'work', 'other'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export const isCategory = (v: unknown): v is EventCategory => (EVENT_CATEGORIES as readonly string[]).includes(String(v));
