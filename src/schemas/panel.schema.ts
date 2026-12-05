import { z } from 'zod';
import { periodoSchema } from './comun.schema.js';

export const panelQuery = z.strictObject({ mes: periodoSchema.optional() });

export type PanelQuery = z.infer<typeof panelQuery>;
