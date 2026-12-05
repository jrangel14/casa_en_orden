# Casa en Orden — Contexto del producto

> Fuente: documento "Casa en Orden — App de finanzas del hogar compartido" (claude.ai, Project FAMILIAR).
> Este archivo es la copia de referencia dentro del repo. Si cambia algo del producto, se actualiza aquí.

## Problema

El hogar de los fundadores lleva gastos en un Excel (`Control_Servicios_Hogar.xlsx`) con dos hojas
(Servicios y Mercado). Reparte 50/50 y calcula "quién debe a quién" mes a mes, pero:
- quién pagó cada concepto se cambia a mano en las fórmulas y se marca con colores;
- el saldo se calcula por mes aislado, sin acumulado;
- no hay soportes de factura ni alertas de vencimiento.

Datos 2026: servicios subieron 33 % (≈ $531.000 en enero → ≈ $708.000 en noviembre). Luz +22 %, agua +34 %.
Mercado sep–nov ≈ $690.000/mes. Saldo neto acumulado ≈ $556.000 (Camilo debe a Brianis).

## Producto

App móvil (Android e iOS) para registrar gastos del hogar, ver el saldo entre miembros en tiempo
real y recibir recomendaciones financieras con los datos propios del hogar.

| Módulo | Funcionalidad |
|---|---|
| Hogar y miembros | Crear hogar, invitar con código, regla de reparto (igual o porcentajes) |
| Servicios recurrentes | Luz, agua, gas, administración, internet; vencimiento y recordatorio; foto de factura (V2) |
| Mercado y gastos variables | Registro rápido de tienda, monto y pagador |
| Balance | Saldo mensual y acumulado, liquidaciones, historial |
| Panel | Tendencias por servicio, gasto por categoría, comparación con el promedio |

Asesoría financiera (diferencial): alertas de anomalías, presupuesto 50/30/20, hábitos de compra,
metas (fondo de emergencia), asistente con IA, estimación de ahorro con paneles solares.
Se presenta como "sugerencias educativas", no asesoría profesional. Cumplir Ley 1581 de 2012 (Habeas Data).

## Hoja de ruta

| Fase | Alcance |
|---|---|
| MVP | Hogares, gastos, reparto, balance, liquidaciones, importación del Excel, push de vencimientos, panel básico; distribución interna (TestFlight / Google Play interno) |
| V2 | Foto de la factura (Supabase Storage), lectura de facturas con IA, login con Google y Apple, E2E con Maestro, publicación en tiendas |
| V3 | Motor de recomendaciones, metas, asistente IA, apertura a otros hogares, panel web opcional |

Modelo de negocio: freemium. Gratis un hogar básico; premium con IA y metas ≈ $10.000–15.000 COP/mes.

## Plan del MVP (sprints de 2 semanas)

0. Preparación: repos, Expo + Paper, API Express, Supabase, cuentas de tiendas, EAS, pipeline.
1. Cuentas y hogar: registro/login, crear hogar, invitar, reparto.
2. Gastos: servicios y mercado, editar e inactivar (la foto de factura pasa a V2, D-46).
3. Balance y recordatorios: saldos, liquidaciones, importar Excel, push de vencimientos.
4. Panel y publicación: gráficas, API en el hosting (pendiente: Railway o Render), TestFlight y Google Play interno.

Criterio de éxito: reemplazar por completo el Excel en el hogar de los fundadores.
