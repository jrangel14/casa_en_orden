import type { Request, Response } from 'express';
import { panelService } from '../services/panel.service.js';
import type { PanelQuery } from '../schemas/panel.schema.js';
import { hogarActual, usuarioActual } from './comun.js';

export const panelController = {
  async obtener(req: Request, res: Response) {
    // La query validada vive en res.locals.query (en Express 5 no se puede reasignar req.query).
    res.json(await panelService.obtener(hogarActual(req), usuarioActual(req), res.locals.query as PanelQuery));
  },
};
