# Validación técnica y decisiones de la entrega

## Pruebas reproducibles

Los comandos se ejecutan en backend-node. Las pruebas de integración modifican datos ficticios y generan eventos de auditoría. Usa un esquema exclusivo para pruebas locales, con nombre terminado en _test, después de ejecutar la migración. Para nuevas rondas utiliza una base limpia o deja transcurrir la ventana de límites.

| Comando | Objetivo |
| --- | --- |
| npm ci | Instalar las versiones de package-lock.json |
| npm test | Ejecutar las seis pruebas unitarias y de configuración |
| npm run test:db | Ejecutar los ocho escenarios de integración en una base local |
| npm audit | Consultar los avisos de seguridad conocidos para el árbol de paquetes |
| npm run verificar | Revisar la configuración del entorno de destino |

## Qué se comprobó el 23 de diciembre de 2026

Se utilizó Node 24 sobre Linux, MariaDB 11.8 en una instancia local y Chromium sin enviar información a los servicios de la aplicación. Se ejecutó la migración de forma repetida. El resultado de las pruebas fue de seis sobre seis y ocho sobre ocho, respectivamente. La consulta de npm audit indicó cero vulnerabilidades conocidas en las dependencias instaladas en esa ejecución.

- Las pruebas unitarias cubren política de claves y hash, TOTP, separación de tokens CSRF, validación y límites de PDF, autorización de Drive simulado y carga local de scripts.
- Las pruebas de integración cubren vistas y origen, segundo factor de un uso, cambio de clave y revocación, invitaciones con envío simulado, propiedad de documentos, tiempos, permisos de carpetas simulados, aislamiento y caducidad de sesiones y PDF. Se comprobó que el reintento con el mismo identificador devuelve el mismo registro temporal.
- En Chromium se completaron el inicio de sesión, el cambio obligatorio de contraseña, el reingreso, la carga de un PDF ficticio, la indexación, el acceso a las cuatro vistas privadas, la recuperación del PDF desde la sesión y la salida.

En una ejecución adicional se verificó la conexión TLS a la base local con una CA de prueba, nombre DNS localhost y configuración de producción simulada. El verificador marcó como pendientes las credenciales de Mailjet y Drive, que se dejaron sin configurar. Esto no verifica los certificados de los servicios externos.

## Decisiones que debe conocer el equipo

| Área | Comportamiento |
| --- | --- |
| Despliegue | Se entrega la implementación Node.js. Se excluyeron el servidor Java, los compilados, el retransmisor de correo anterior, copias de vistas y dependencias instaladas. La versión original se mantiene separada. |
| Interfaz | Tailwind compilado, scripts locales, política de contenido y saneamiento de HTML dinámico. Se reemplazaron recursos gráficos remotos por texto y estilos locales. Se retiró el botón experimental de IA porque el proyecto no incluía su servicio. |
| Acceso | Claves de al menos 15 caracteres, mínimo cinco caracteres diferentes y máximo de 72 bytes. Hash bcrypt con coste 12 para claves nuevas. Segundo factor TOTP para administradores en producción. |
| Roles | El registro público ofrece usuario y lector. Un administrador gestiona las cuentas. La desactivación conserva la titularidad documental. Los identificadores no se renombran. |
| Documentos | El administrador puede consultar todos los metadatos. El usuario trabaja con registros propios. El lector consulta los que le corresponden. Los cambios y el contador individual se guardan en una transacción. |
| Tiempos | Se conservó un registro común por turno. El operador aporta cantidades al indexar. Los ajustes específicos y eliminaciones corresponden a administración. El lector no accede a tiempos. |
| Sesión | Cookie HttpOnly, Secure en HTTPS, SameSite=Lax. Duración máxima de ocho horas y 30 minutos de inactividad. Cerrar sesión revoca la sesión actual. Cambiar la clave revoca las de la cuenta. |
| PDF | Hasta 80 documentos y 8 MiB totales en la cola por sesión. La vista temporal vinculada a los registros tiene un límite adicional acumulado de 24 MiB y vence en 30 minutos. El cierre de sesión borra la cola y las vistas de esa sesión. |
| Persistencia | MySQL conserva los metadatos. Las vistas temporales en la base no sustituyen un repositorio documental permanente. Los archivos originales deben permanecer en el almacenamiento autorizado. Los respaldos de MySQL pueden conservar datos temporales según su política. |
| Auditoría | Registro de accesos y operaciones relevantes. Se emite FALLO_AUDITORIA si falla la escritura. La aplicación continúa, así que configura alertas y revisa los eventos. |

## Pendientes del entorno real

- Revocar las credenciales anteriores y verificar accesos e historial con los responsables de infraestructura. Retirar despliegues antiguos que ya no deban operar.
- Probar la migración sobre una copia del esquema real, la restauración del respaldo y las operaciones de reportes y exportación con el formato real del negocio.
- Confirmar activación por Mailjet, manejo de invitaciones caducadas, cuentas de Google Drive y acceso efectivo a raíz y subcarpetas. Las pruebas locales usaron sustitutos de estos servicios.
- Verificar el circuito Vercel y Render con HTTPS, IP de cliente, cookies, límites de tamaño, caché y protección del dominio. Confirmar el certificado de MySQL con la CA real.
- La comprobación de formato de los PDF revisa tamaño, encabezado y final. Para documentos externos integra un servicio de análisis antimalware autorizado antes de permitir su uso con datos reales.
- Confirmar el alcance de tiempos compartidos, la conservación de archivos, la segregación por cliente si se requiere y los requisitos internos de aprobación. No se realizó una prueba de intrusión ni una certificación sobre el sitio publicado.

## Referencias técnicas

- [OWASP · Autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP · Protección CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [OWASP · Recepción de archivos](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [MySQL2 · TLS](https://sidorares.github.io/node-mysql2/docs/documentation/ssl)
- [Vercel · Reescrituras](https://vercel.com/docs/routing/rewrites)
<<<<<<< HEAD
=======

## Comprobación de la rama de Git

Sobre la integración de la versión 2.0 con el cambio de reportes de `1cdda81` se revisó la sintaxis de los 56 archivos JS y CJS. Pasaron las 6 pruebas unitarias y las 8 de integración con MariaDB local. En la prueba de propiedad se verificaron también las fechas y horas devueltas por la API. Se ensayó la migración con un documento ficticio en una tabla sin fecha de creación y se confirmó que conservó el valor desconocido después de la actualización. Las comprobaciones de Chromium, TLS y dependencias descritas arriba corresponden a la entrega inicial de la versión 2.0.
>>>>>>> origin/seguridad/gestor-documental-v2
