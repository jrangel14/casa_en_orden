import { z } from 'zod';

// Mensajes de validación de Zod en español para toda la API. Se importa una sola vez al arrancar (app.ts).
z.config(z.locales.es());
