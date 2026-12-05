import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearCorreoBrevo, URL_BREVO } from '../../src/integrations/correo/brevo.js';
import { generarCodigoNumerico } from '../../src/utils/codigos.js';
import { erroresConfigCorreo } from '../../src/utils/entorno.js';
import { correoRecuperacion, correoVerificacion, escaparHtml } from '../../src/utils/plantillas-correo.js';

describe('generarCodigoNumerico', () => {
  it('siempre 6 dígitos (también los que empiezan en 0) y variados', () => {
    const codigos = Array.from({ length: 500 }, generarCodigoNumerico);
    expect(codigos.every((c) => /^\d{6}$/.test(c))).toBe(true);
    expect(new Set(codigos).size).toBeGreaterThan(490);
  });
});

describe('plantillas de correo', () => {
  it('verificación: asunto con el código, texto y HTML en español con vigencia de 24 horas', () => {
    const c = correoVerificacion('Ana', '012345');
    expect(c.asunto).toBe('012345 es tu código para verificar tu correo');
    expect(c.texto).toContain('Hola, Ana:');
    expect(c.texto).toContain('012345');
    expect(c.texto).toContain('24 horas');
    expect(c.html).toContain('<html lang="es">');
    expect(c.html).toContain('>012345</p>');
  });

  it('recuperación: vigencia de 15 minutos y aviso de no compartir el código', () => {
    const c = correoRecuperacion('Ana', '999999');
    expect(c.asunto).toBe('999999 es tu código para restablecer tu contraseña');
    expect(c.texto).toContain('15 minutos');
    expect(c.texto).toContain('Nunca compartas este código');
  });

  it('el nombre se escapa en el HTML (lo escribe el usuario), no en el texto simple', () => {
    const c = correoVerificacion('<b>Eva</b> & "Co"', '123456');
    expect(c.html).toContain('Hola, &lt;b&gt;Eva&lt;/b&gt; &amp; &quot;Co&quot;:');
    expect(c.html).not.toContain('<b>Eva</b>');
    expect(c.texto).toContain('Hola, <b>Eva</b> & "Co":');
    expect(escaparHtml("O'Neil")).toBe('O&#39;Neil');
  });
});

describe('erroresConfigCorreo (CORREO_PROVEEDOR)', () => {
  it('consola en desarrollo y pruebas: válido', () => {
    expect(erroresConfigCorreo({ proveedor: 'consola' }, 'development')).toEqual({});
    expect(erroresConfigCorreo({ proveedor: 'consola' }, 'test')).toEqual({});
  });

  it('en producción exige brevo', () => {
    expect(erroresConfigCorreo({ proveedor: 'consola' }, 'production')).toHaveProperty('CORREO_PROVEEDOR');
  });

  it('brevo exige BREVO_API_KEY y CORREO_REMITENTE', () => {
    expect(Object.keys(erroresConfigCorreo({ proveedor: 'brevo' }, 'production')).sort()).toEqual(['BREVO_API_KEY', 'CORREO_REMITENTE']);
    expect(erroresConfigCorreo({ proveedor: 'brevo', brevoApiKey: 'k', remitente: 'a@b.co' }, 'production')).toEqual({});
  });
});

describe('proveedor Brevo (fetch simulado: nunca sale a la red)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const brevo = crearCorreoBrevo({ apiKey: 'clave-falsa', remitente: 'no-responder@casaenorden.co', remitenteNombre: 'Casa en Orden' });
  const mensaje = { para: 'ana@correo.co', nombre: 'Ana', asunto: 'Asunto', texto: 'Texto', html: '<p>HTML</p>' };

  it('POST a la API transaccional con api-key, remitente, destinatario, texto y HTML', async () => {
    const fetchFalso = vi.fn(async () => new Response('{"messageId":"x"}', { status: 201 }));
    vi.stubGlobal('fetch', fetchFalso);
    await brevo.enviar(mensaje);
    expect(fetchFalso).toHaveBeenCalledOnce();
    const [url, opciones] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL_BREVO);
    expect(opciones.method).toBe('POST');
    expect((opciones.headers as Record<string, string>)['api-key']).toBe('clave-falsa');
    expect(JSON.parse(opciones.body as string)).toEqual({
      sender: { email: 'no-responder@casaenorden.co', name: 'Casa en Orden' },
      to: [{ email: 'ana@correo.co', name: 'Ana' }],
      subject: 'Asunto',
      textContent: 'Texto',
      htmlContent: '<p>HTML</p>',
    });
    expect(opciones.signal).toBeInstanceOf(AbortSignal);
  });

  it('una respuesta de error lanza con el estado, sin la clave', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"unauthorized","message":"Key not found"}', { status: 401 })));
    const error = await brevo.enviar(mensaje).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('Brevo respondió 401');
    expect((error as Error).message).not.toContain('clave-falsa');
  });
});
