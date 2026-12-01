import type { Request, Response } from 'express';
import { saludService } from '../services/salud.service.js';

export const saludController = {
  async obtener(_req: Request, res: Response) {
    res.json(await saludService.obtenerEstado());
  },
};
