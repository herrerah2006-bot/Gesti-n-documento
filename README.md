# Centro de Gestión Documental

Sistema web de gestión documental, indexamiento y generación de reportes diarios conectado a MySQL, con soporte para almacenamiento local mediante File System Access API, indexación y respaldo en IndexedDB, integración con Google Drive, control de acceso por roles, envío de notificaciones por correo y mantenimiento automático de almacenamiento.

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



