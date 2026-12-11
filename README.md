# Centro de Gestión Documental 

Sistema web de gestión documental, indexamiento y generación de reportes diarios conectado a **MySQL**, con soporte para almacenamiento local mediante **File System Access API**, indexación/respaldo en **IndexedDB**, integración con **Google Drive**, control de acceso por roles, envío de notificaciones por correo y mantenimiento automático de almacenamiento.

## Estructura del Proyecto

```text
GestorDocumental/
├── .github/
├── .vscode/
├── gestordocumental/
│   └── GestorDocumental/
│       ├── frontend_web/
│       │   ├── .vercel/
│       │   ├── backend-node/
│       │   │   ├── node_modules/
│       │   │   ├── package-lock.json
│       │   │   ├── package.json
│       │   │   ├── relay.js
│       │   │   ├── server.js
│       │   │   └── service-account.json
│       │   ├── css/
│       │   │   ├── admin-usuarios.css
│       │   │   ├── base-madre.css
│       │   │   ├── busqueda.css
│       │   │   ├── buttons.css
│       │   │   ├── control-tiempos.css
│       │   │   ├── estilos.css
│       │   │   ├── login.css
│       │   │   └── reportes.css
│       │   ├── js/
│       │   │   ├── admin-usuarios.js
│       │   │   ├── ai-extractor.js
│       │   │   ├── busqueda.js
│       │   │   ├── clase-madre.js
│       │   │   ├── control-tiempos.js
│       │   │   ├── drive-import.js
│       │   │   ├── historial-borrados.js
│       │   │   ├── indexamiento-storage.js
│       │   │   ├── indexamiento.js
│       │   │   ├── limpieza-segura.js
│       │   │   ├── login.js
│       │   │   ├── nav.js
│       │   │   ├── pdf.js
│       │   │   ├── permisos_admin.js
│       │   │   ├── reportes-api.js
│       │   │   ├── reportes-exportacion.js
│       │   │   ├── reportes-modales.js
│       │   │   ├── reportes-respaldos.js
│       │   │   └── reportes-tablas.js
│       │   ├── .gitignore
│       │   ├── busqueda.html
│       │   ├── control-tiempos.html
│       │   ├── index.html
│       │   ├── inicio.html
│       │   ├── login.html
│       │   ├── nav.html
│       │   └── reporte.html
│       ├── src/
│       │   ├── main/
│       │   │   └── java/
│       │   │       └── com/
│       │   │           └── empresa/
│       │   │               ├── cliente/
│       │   │               │   └── Cliente.java
│       │   │               ├── conexion/
│       │   │               │   └── Conexion.java
│       │   │               ├── dao/
│       │   │               │   └── ClienteDao.java
│       │   │               └── servidor/
│       │   │                   └── ServidorWeb.java
│       │   └── test/
│       ├── target/
│       ├── .gitignore
│       └── pom.xml
└── README.md
## Lo Realizado y Módulos del Sistema

* **Login, Solicitud y Aprobación de Clave** (`login.html`, `js/login.js`, `js/admin-usuarios.js`, `js/permisos_admin.js`)
  * Se implementó el control de sesión y el flujo donde el usuario solicita su clave o acceso y el administrador revisa y aprueba la solicitud antes de habilitar el ingreso.
  * Se definieron los perfiles de **Administrador** (control total, edición, exportación, historial y limpieza de registros), **Usuario** (consulta, filtros, edición, historial y exportación a carpeta) y **Lector** (consulta y visualización).

* **Conexión con Google Drive y Almacenamiento Local** (`js/drive-import.js`, `js/indexamiento-storage.js`, `js/reportes-respaldos.js`)
  * Se integró **Google Drive** junto con **File System Access API** para carpetas locales e **IndexedDB** para indexación y respaldo de documentos PDF, evitando duplicados en carpetas y archivos exportados.

* **Estilos de la Interfaz** (`css/*.css` + Tailwind CSS)
  * Se estructuraron hojas de estilo por módulo (`base-madre.css`, `estilos.css`, `buttons.css`, `reportes.css`, `login.css`, `busqueda.css`, `admin-usuarios.css` y `control-tiempos.css`) para mantener coherencia visual en tablas, filtros, botones y ventanas modales.

* **Envío de Correos y Notificaciones** (`backend-node/server.js`, `backend-node/relay.js`)
  * Se configuró el servicio de envío de correos con validación de destinatario, remitente autenticado y mensajes estructurados para asegurar la llegada de notificaciones al destino.

* **Reporte Diario, Exportación y Limpieza Segura** (`reporte.html`, `js/reportes-*.js`, `js/limpieza-segura.js`, `js/historial-borrados.js`)
  * Se conectó la consulta y normalización de registros desde **MySQL**, el filtrado por fecha, rango horario y cortes del día (incluyendo unión de cortes del día 20 a fin de mes), la exportación incremental en Excel (`.xls`), la edición con visor de PDF, el historial de borrados y la limpieza automática periódica con margen de seguridad.

* **Backend en Java y Maven** (`src/main/java/com/empresa/`, `pom.xml`)
  * Se estructuraron los componentes de conexión (`Conexion.java`), modelo (`Cliente.java`), acceso a datos (`ClienteDao.java`) y servidor (`ServidorWeb.java`) sobre el proyecto Maven.

## Estado y Rendimiento

| Indicador | Detalle |
| :--- | :--- |
| **Calificación de rendimiento empresarial** | **7.5 / 10** |
| **Estado verificado** | Módulo de limpieza segura activo y ejecutado en producción |
| **Almacenamiento local medido** | `~9.2 MB` (`9221.1 KB`) en `localStorage` |
| **Oportunidad de mejora** | Continuar trasladando datos pesados a IndexedDB y optimizar la carga de volúmenes grandes |


