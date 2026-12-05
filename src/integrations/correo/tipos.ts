/** Interfaz de los proveedores de correo (D-53): el resto de la API no sabe cuál se usa. */
export type MensajeCorreo = {
  para: string;
  nombre?: string;
  asunto: string;
  texto: string;
  html: string;
};

export interface ProveedorCorreo {
  readonly nombre: string;
  /** Envía el mensaje o lanza un Error (sin datos sensibles en el mensaje). */
  enviar(mensaje: MensajeCorreo): Promise<void>;
}
