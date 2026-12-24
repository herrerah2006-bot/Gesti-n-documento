# Gestor documental · versión 2.0

**Entrega del 23 de diciembre de 2026 para validación en un entorno de pruebas.** Se conserva el flujo de indexación, búsqueda, reportes, tiempos, usuarios y lectura de Google Drive. El servidor de Node.js entrega la interfaz y la API. Vercel puede actuar como proxy del mismo origen.

Antes de compartir un enlace con documentos reales, revoca todas las credenciales reales del paquete anterior. Esto incluye la contraseña de aplicación de correo, el secreto del servicio de envío y la cuenta de base de datos del proyecto Java. Revisa también los accesos, el historial del repositorio, los archivos publicados y los respaldos con el responsable de infraestructura. Actualizar el código no revoca esas credenciales.

<<<<<<< HEAD
=======
## Rama de seguridad

Esta versión parte de `main` en `1cdda81`. El código activo de Node y la interfaz conservan sus rutas. Quedan fuera de la rama el proyecto Java anterior, el servicio de reenvío antiguo, las vistas duplicadas, archivos del editor, compilados y dependencias instaladas. Los commits anteriores siguen disponibles en el historial.

La consulta de documentos devuelve la fecha y hora de registro con los nombres que utiliza la interfaz. La hora corresponde a la sesión de la base de datos. Si falta la columna `documentos.fecha_creacion`, la migración requiere permiso ALTER y conserva los registros históricos sin fecha. Verifica la zona horaria de la base antes de ingresar datos.

Despliega juntos el servidor y la interfaz de esta rama. La API de informes devuelve JSON mediante HTTPS en producción y verifica sesión y permisos. Se omitió el formato de respuesta cifrado con una clave compartida con el navegador de la versión anterior. Si otro cliente dependía de ese formato, debe actualizarse antes del cambio.

>>>>>>> origin/seguridad/gestor-documental-v2
## Inicio local en Windows o Linux

Instala Node.js 24 y prepara una base MySQL 8 con InnoDB, o MariaDB 11.8, en un entorno aislado. El esquema debe existir. Para desarrollo puedes crear una base vacía llamada `gestor_test`, con un usuario propio y permisos de creación de tablas en ese esquema. Usa datos ficticios.

Desde la carpeta que contiene este archivo, abre una terminal y ejecuta los siguientes comandos.

```sh
<<<<<<< HEAD
cd backend-node
=======
cd gestordocumental/GestorDocumental/backend-node
>>>>>>> origin/seguridad/gestor-documental-v2
npm ci
npm run local:init
```

Abre el archivo `.env` generado en esa carpeta. Completa `DB_USER`, `DB_PASSWORD` y `ADMIN_EMAIL`. Ajusta puerto y nombre de esquema si corresponde. El inicializador crea un secreto de sesión y una clave de arranque únicos. Conserva la clave en un gestor de contraseñas hasta terminar el primer acceso.

```sh
npm run migrate
npm run bootstrap
npm test
npm start
```

Abre [el inicio de sesión local](http://localhost:3000/login.html). Usa el identificador de `INITIAL_ADMIN` y la clave de `INITIAL_PASSWORD`. En desarrollo local puedes dejar el código de administrador vacío si no has configurado TOTP. Define una contraseña nueva, ingresa otra vez y elimina `INITIAL_PASSWORD` de la configuración. El comando de arranque de administrador solo se utiliza en instalaciones sin administrador previo.

Usa exactamente el origen de `FRONTEND_URL`. Abrir los HTML como archivos locales, servirlos con Live Server o combinar localhost y 127.0.0.1 interrumpe la protección del mismo origen.

## Si ya tienes una base de datos

1. Conserva un respaldo restaurable y prepara una copia de pruebas. Detén las escrituras de versiones anteriores durante el cambio de versión.
<<<<<<< HEAD
2. Compara las tablas de negocio con `backend-node/sql/01_base.sql`. El ZIP original no incluye el esquema del proveedor. Verifica tipos, tamaños, valores de roles en minúsculas, usuario y correo únicos, fecha de turno única y contraseñas de al menos 60 caracteres de capacidad. Los nombres de usuario deben ser estables y compatibles con los propietarios de los documentos.
=======
2. Compara las tablas de negocio con `gestordocumental/GestorDocumental/backend-node/sql/01_base.sql`. El ZIP original no incluye el esquema del proveedor. Verifica tipos, tamaños, valores de roles en minúsculas, usuario y correo únicos, fecha de turno única y contraseñas de al menos 60 caracteres de capacidad. Los nombres de usuario deben ser estables y compatibles con los propietarios de los documentos.
>>>>>>> origin/seguridad/gestor-documental-v2
3. Ejecuta `npm run migrate` contra la copia. Crea las tablas faltantes sin borrar tablas ni reemplazar las existentes. No convierte esquemas distintos. El archivo `02_seguridad.sql` agrega las sesiones, la cola temporal, los límites, las invitaciones, el registro de TOTP usado, la auditoría y las vistas temporales.
4. La aplicación acepta hashes bcrypt 2a y 2b. Si la migración informa cuentas antiguas, exige un restablecimiento seguro. Una cuenta administrativa con hash válido puede asignar una clave inicial nueva desde el panel. Si ningún administrador tiene un hash válido, el responsable de la base debe regularizar el acceso de una cuenta antes del corte. No habilites la comparación con texto plano.
5. Comprueba que los usuarios antiguos puedan acceder a sus propios registros, que los totales coincidan y que el historial de turnos tenga el alcance acordado. Las sesiones e invitaciones del sistema anterior no se trasladan.
6. Reserva los permisos de creación para la migración. La aplicación en ejecución necesita los permisos de lectura y modificación correspondientes a sus tablas y de inserción en la auditoría. Restringe la cuenta de auditoría y su retención. Comprueba que las copias y discos de la base estén cifrados.

Si la validación falla, detén el despliegue y conserva los registros nuevos para conciliarlos. Practica la restauración en una copia aislada. Evita reactivar versiones con credenciales expuestas.

## Render con Vercel

### Servidor Node

<<<<<<< HEAD
Conserva juntas las carpetas `backend-node` y `frontend_web`. El directorio raíz del servicio debe ser el que contiene ambas carpetas. Si agregas la carpeta completa al repositorio, corresponde a `GestorDocumental`. Si subes su contenido, corresponde a la raíz del repositorio.
=======
Conserva juntas las carpetas `backend-node` y `frontend_web`. El directorio raíz del servicio debe ser el que contiene ambas carpetas. En esta rama usa `gestordocumental/GestorDocumental` como directorio raíz de Render.
>>>>>>> origin/seguridad/gestor-documental-v2

| Ajuste | Valor |
| --- | --- |
| Comando de construcción | `cd backend-node && npm ci --omit=dev` |
| Comando de inicio | `cd backend-node && npm start` |
| Salud | `/api/health` |
| Variable NODE_ENV | `production` |
| Variable FRONTEND_URL | `https://gestor-documental-teal.vercel.app` si ese es tu dominio definitivo |
| Variable DB_SSL | `true` |
| Variable DB_HOST | Nombre DNS que coincide con el certificado del servidor MySQL |
| Certificado del proveedor | `DB_CA_FILE` como ruta de archivo secreto o `DB_CA_PEM` con el contenido de la CA si no es pública |
| Variable TRUST_PROXY_HOPS | Número real de proxies confiables. El valor inicial es 0. Validar antes de aumentarlo. |

Configura el resto de variables mediante el almacenamiento de secretos del proveedor. Nunca subas un archivo .env al repositorio. El proveedor asigna PORT. Para crear un secreto nuevo desde una terminal privada puedes ejecutar el siguiente comando.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Guarda el resultado en `SESSION_SECRET`. Usa valores diferentes para cada entorno. Ejecuta la migración desde una terminal autorizada con conectividad a la base. La hoja de estilos ya está compilada. Después de un cambio visual ejecuta `npm ci` y `npm run css` desde backend-node y conserva el CSS generado.

### Segundo factor de administradores

Configura una semilla diferente de 20 bytes para cada administrador. Usa una terminal privada dentro de backend-node después de instalar las dependencias.

```sh
node -e "console.log(new (require('otpauth').Secret)({size:20}).base32)"
```

Introduce la semilla en la aplicación de autenticación del titular mediante un canal privado. Selecciona TOTP con SHA-1, 6 dígitos y un período de 30 segundos. Almacena el mapa JSON en `ADMIN_TOTP_JSON`. La clave del mapa coincide exactamente con el identificador de la cuenta, incluidas mayúsculas. Ejemplo de estructura con un marcador que debes sustituir.

```json
{"admin":"REEMPLAZAR_CON_32_CARACTERES_BASE32"}
```

Verifica la hora del servidor y del dispositivo. Cada código puede usarse una vez. Tras cambiar la contraseña espera el código del siguiente período si ya utilizaste el actual. Define un procedimiento de recuperación con el administrador del servicio. Al sustituir una semilla revoca las sesiones vigentes de esa cuenta. En producción el inicio de sesión administrativo exige segundo factor.

### Interfaz de Vercel

<<<<<<< HEAD
Configura como raíz de Vercel `frontend_web`, usa la configuración del archivo `vercel.json` y evita reemplazar el directorio de salida desde el panel. El comando `node preparar-proxy.cjs` crea `proxy-dist` con robots.txt. Las solicitudes de páginas, archivos y API pasan al servidor Node, donde se valida la sesión. No publiques el directorio completo como sitio estático.
=======
Configura como raíz de Vercel `gestordocumental/GestorDocumental/frontend_web`, usa la configuración del archivo `vercel.json` y evita reemplazar el directorio de salida desde el panel. El comando `node preparar-proxy.cjs` crea `proxy-dist` con robots.txt. Las solicitudes de páginas, archivos y API pasan al servidor Node, donde se valida la sesión. No publiques el directorio completo como sitio estático.
>>>>>>> origin/seguridad/gestor-documental-v2

**Verifica la dirección de destino de vercel.json antes del despliegue.** Se conservó el servicio de Render indicado en el proyecto original. Debe corresponder al backend autorizado que acabas de actualizar. Si el servicio cambia, modifica el destino. Configura la protección del dominio de pruebas y comprueba que las respuestas privadas no se almacenen en caché. Para despliegues previos utiliza un backend independiente que tenga configurada la URL exacta del entorno de pruebas.

### Correo y Google Drive

- El registro requiere `ADMIN_EMAIL`, `MAILJET_API_KEY`, `MAILJET_SECRET_KEY` y un remitente verificado en `MAILJET_FROM_EMAIL`. Desactiva el seguimiento de enlaces para que el proveedor no reescriba las invitaciones. El administrador dispone de 24 horas para revisar la solicitud. Tras la aprobación, el titular dispone de 30 minutos para elegir su clave.
- Para Drive define `DRIVE_FOLDER_ID` y una cuenta de servicio de lectura mediante `GOOGLE_CREDENTIALS_JSON` o un archivo secreto externo al repositorio en `GOOGLE_APPLICATION_CREDENTIALS`. Comparte únicamente la raíz autorizada con esa cuenta. El alcance de las carpetas es la raíz y un nivel de subcarpetas. También se comprueba la ubicación de los destinos de accesos directos.
- Sin esas integraciones puedes validar la aplicación local con usuarios creados desde el panel y archivos de prueba.

## Comprobaciones antes de publicar

Desde backend-node ejecuta `npm run verificar` con la configuración del entorno final. El comando lee la configuración y la base, comprueba TLS, tablas, índices, segundo factor y capacidad de MySQL. Muestra si existen parámetros de correo y Drive, sin enviar mensajes ni descargar archivos. Su salida en desarrollo marcará como pendientes las condiciones exclusivas de producción.

Consulta `VALIDACION.md` para ver la cobertura, los límites y las pruebas pendientes. La aprobación de seguridad depende del entorno desplegado y de los requisitos de tu organización.
