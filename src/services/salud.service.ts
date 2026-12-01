import { env } from '../config/env.js';
import { saludRepository } from '../repositories/salud.repository.js';

export const saludService = {
  async obtenerEstado() {
    const bd = await saludRepository.verificarBaseDatos();
    // En producción el endpoint es público: solo se informa que la API y la base responden.
    if (env.NODE_ENV === 'production') return { estado: 'ok', baseDatos: 'conectada' };
    return { estado: 'ok', baseDatos: 'conectada', hora: bd.ahora, rolesConfigurados: bd.roles };
  },
};
