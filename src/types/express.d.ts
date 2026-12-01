// Amplía el Request de Express con lo que dejan los middlewares de seguridad.
export {};

declare global {
  namespace Express {
    interface Request {
      /** Lo pone `autenticar` tras verificar el access token. */
      usuario?: { id: string };
      /** Lo pone `autorizar` tras validar el permiso del usuario en ese hogar. */
      hogarId?: string;
    }
  }
}
