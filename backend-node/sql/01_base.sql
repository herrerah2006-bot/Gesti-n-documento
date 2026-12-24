-- Tablas de negocio para un esquema nuevo. No sustituye tablas existentes.
CREATE TABLE IF NOT EXISTS usuarios (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, usuario_cedula VARCHAR(80) NOT NULL UNIQUE,
 correo VARCHAR(254) NOT NULL UNIQUE, contrasena VARCHAR(255) NOT NULL,
 rol VARCHAR(24) NOT NULL, activo TINYINT NOT NULL DEFAULT 1, debe_cambiar_clave TINYINT NOT NULL DEFAULT 1,
 contador_si INT NOT NULL DEFAULT 0, fecha_creacion TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS documentos (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,no_folio VARCHAR(180), fecha_proceso VARCHAR(45),
 fecha_contrato VARCHAR(45),distribuidor_id VARCHAR(180),cliente_id VARCHAR(255),observaciones TEXT,
 nombre_empresa VARCHAR(255),codigo_empresa VARCHAR(180),area_empresa VARCHAR(180),archivo TEXT,
 drive_url TEXT, fecha_creacion DATETIME NULL DEFAULT CURRENT_TIMESTAMP, usuario_indexo VARCHAR(80) NOT NULL, INDEX propietario(usuario_indexo,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS control_tiempos (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, fecha_turno VARCHAR(128) NOT NULL UNIQUE,
 cantidad_1 INT, hora_inicio_1 VARCHAR(50),hora_fin_1 VARCHAR(50),cantidad_2 INT,
 hora_inicio_2 VARCHAR(50),hora_fin_2 VARCHAR(50), horas_porcentaje VARCHAR(50),
 horas_por_proceso VARCHAR(50), total_horas VARCHAR(50), fecha_creacion VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
