/** Plantillas de correo en español: asunto, texto simple y HTML sencillo (funciones puras). */

export type Correo = { asunto: string; texto: string; html: string };

/** Escapa texto para HTML (el nombre lo escribe el usuario). */
export function escaparHtml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function html(nombre: string, intro: string, codigo: string, vigencia: string, cierre: string): string {
  return `<!doctype html>
<html lang="es">
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">
    <h1 style="font-size:20px;margin:0 0 16px">Casa en Orden</h1>
    <p style="margin:0 0 12px">Hola, ${escaparHtml(nombre)}:</p>
    <p style="margin:0 0 16px">${intro}</p>
    <p style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;margin:0 0 16px">${codigo}</p>
    <p style="margin:0 0 12px">El código vence en ${vigencia} y solo se puede usar una vez.</p>
    <p style="margin:0;color:#71717a;font-size:13px">${cierre}</p>
  </div>
</body>
</html>`;
}

/** Código para verificar el correo (vence en 24 horas). */
export function correoVerificacion(nombre: string, codigo: string): Correo {
  const intro = 'Escribe este código en la app para verificar tu correo:';
  const cierre = 'Si no creaste una cuenta en Casa en Orden, ignora este mensaje.';
  return {
    asunto: `${codigo} es tu código para verificar tu correo`,
    texto: `Hola, ${nombre}:\n\n${intro}\n\n${codigo}\n\nEl código vence en 24 horas y solo se puede usar una vez.\n\n${cierre}\n`,
    html: html(nombre, intro, codigo, '24 horas', cierre),
  };
}

/** Código para restablecer la contraseña (vence en 15 minutos). */
export function correoRecuperacion(nombre: string, codigo: string): Correo {
  const intro = 'Recibimos una solicitud para restablecer tu contraseña. Escribe este código en la app:';
  const cierre = 'Si no lo pediste, ignora este mensaje: tu contraseña no cambia. Nunca compartas este código.';
  return {
    asunto: `${codigo} es tu código para restablecer tu contraseña`,
    texto: `Hola, ${nombre}:\n\n${intro}\n\n${codigo}\n\nEl código vence en 15 minutos y solo se puede usar una vez.\n\n${cierre}\n`,
    html: html(nombre, intro, codigo, '15 minutos', cierre),
  };
}
