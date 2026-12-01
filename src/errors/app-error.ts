/** Error de negocio con código HTTP. Lo lanzan los services; lo responde el errorHandler. */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
    public readonly codigo = 'ERROR_NEGOCIO',
    /** Datos extra para el cliente (se responden en `detalles`). */
    public readonly detalles?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class NoEncontradoError extends AppError {
  /** `femenino`: "Categoría no encontrada" en lugar de "no encontrado". */
  constructor(recurso: string, femenino = false) {
    super(`${recurso} no ${femenino ? 'encontrada' : 'encontrado'}`, 404, 'NO_ENCONTRADO');
  }
}

export class NoAutorizadoError extends AppError {
  constructor(message = 'Debes iniciar sesión') {
    super(message, 401, 'NO_AUTORIZADO');
  }
}

export class ProhibidoError extends AppError {
  constructor(message = 'No tienes permiso para esta acción') {
    super(message, 403, 'PROHIBIDO');
  }
}
