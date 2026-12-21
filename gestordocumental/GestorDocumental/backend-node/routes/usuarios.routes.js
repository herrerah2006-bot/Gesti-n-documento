const crypto = require('crypto');
const express = require('express');
const { pool, conTimeout } = require('../config/db');
const {
  FRONTEND_URL,
  CORREO_ADMIN_DESTINO,
  MAX_ADMINISTRADORES,
  TTL_SOLICITUD_MS,
  ROLES_VALIDOS,
  censurarValor,
  normalizarEntero,
} = require('../config/env');
const { esHashBcrypt, hashearClaveParaBase } = require('../services/tokens');
const { verificarCorreoExistente, enviarCorreo } = require('../services/correo');
const { registrarAuditoria } = require('../services/auditoria');
const {
  SOLICITUDES_PENDIENTES,
  INTENTOS_ACTIVACION,
  limpiarSolicitudesVencidas,
  invalidarCacheSesionUsuario,
  exigirSesionEnBase,
  exigirRol,
  controlarRateLimitRegistro,
  controlarRateLimitActivacion,
  registrarFalloActivacion,
} = require('../middleware/seguridad');

function generarContrasenaSistema() {
  return 'Sys#' + crypto.randomBytes(4).toString('hex');
}

function generarUsuarioDesdeCorreo(correo) {
  const parteLocal = String(correo || '').split('@')[0] || 'usuario';
  const limpio = parteLocal.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
  return limpio || `user_${crypto.randomBytes(2).toString('hex')}`;
}

async function resolverUsuarioUnico(correo) {
  const base = generarUsuarioDesdeCorreo(correo);
  let candidato = base;
  for (let i = 0; i < 20; i++) {
    const [rows] = await conTimeout(
      pool.query('SELECT 1 FROM usuarios WHERE LOWER(usuario_cedula) = LOWER(?) LIMIT 1', [candidato]),
      10000,
      'Timeout al verificar disponibilidad de usuario.'
    );
    if (!rows.length) return candidato;
    candidato = `${base.slice(0, 25)}${Math.floor(10 + Math.random() * 89)}`;
  }
  return `${base.slice(0, 22)}_${crypto.randomBytes(2).toString('hex')}`;
}

function crearUsuariosRouter() {
  const router = express.Router();

  router.get('/usuarios/contador-si', exigirSesionEnBase, async (req, res) => {
    const solicitado = String(req.query?.usuario || '').trim();
    const esAdmin = String(req.sesion?.rol || '').toLowerCase() === 'administrador';
    const objetivo = esAdmin && solicitado ? solicitado : String(req.sesion?.usuario || '').trim();
    if (!objetivo) return res.status(400).json({ status: 'error', mensaje: 'Usuario no especificado.' });

    try {
      const [rows] = await conTimeout(
        pool.query('SELECT usuario_cedula, COALESCE(contador_si, 0) AS contador_si FROM usuarios WHERE usuario_cedula = ? LIMIT 1', [objetivo]),
        10000,
        'Timeout al consultar contador_si en MySQL.'
      );
      if (!rows.length) return res.status(404).json({ status: 'error', mensaje: 'Usuario no encontrado.' });
      const valor = Math.max(0, normalizarEntero(rows[0].contador_si, 0));
      return res.status(200).json({ status: 'success', usuario_cedula: String(rows[0].usuario_cedula || '').trim(), contador_si: valor, contadorSi: valor });
    } catch (err) {
      console.error('❌ [GET /api/usuarios/contador-si] Error:', err);
      return res.status(500).json({ status: 'error', mensaje: 'Error al consultar contador_si en MySQL.' });
    }
  });

  router.get('/usuarios', exigirSesionEnBase, async (req, res) => {
    const esAdmin = String(req.sesion.rol || '').toLowerCase() === 'administrador';
    try {
      const sql = esAdmin
        ? 'SELECT id, usuario_cedula, rol, activo, debe_cambiar_clave, COALESCE(contador_si, 0) AS contador_si, fecha_creacion FROM usuarios ORDER BY id ASC LIMIT 200'
        : 'SELECT id, usuario_cedula, rol, activo, debe_cambiar_clave, COALESCE(contador_si, 0) AS contador_si, fecha_creacion FROM usuarios WHERE usuario_cedula = ? LIMIT 1';
      const params = esAdmin ? [] : [req.sesion.usuario];
      const [rows] = await conTimeout(pool.query(sql, params), 12000, 'Timeout al consultar usuarios en MySQL.');

      return res.status(200).json(
        rows.map((fila) => ({
          id: Number(fila.id),
          usuario_cedula: String(fila.usuario_cedula || '').trim(),
          correo: censurarValor(),
          contrasena: censurarValor(),
          rol: String(fila.rol || '').trim().toLowerCase(),
          activo: Number(fila.activo),
          debe_cambiar_clave: Number(fila.debe_cambiar_clave),
          contador_si: Math.max(0, normalizarEntero(fila.contador_si, 0)),
          fecha_creacion: fila.fecha_creacion,
        }))
      );
    } catch (err) {
      console.error('❌ [GET /api/usuarios] Error:', err);
      return res.status(500).json({ status: 'error', mensaje: 'Error o lentitud al consultar usuario en MySQL.' });
    }
  });

  router.post('/usuarios', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
    const usuarioCedula = String(req.body?.usuario_cedula || req.body?.usuario || '').trim();
    const correo = String(req.body?.correo || '').trim().toLowerCase();
    const contrasena = String(req.body?.contrasena || req.body?.clave || '').trim();
    const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
    const activo = req.body?.activo !== undefined ? normalizarEntero(req.body.activo, 1) : 1;

    if (!usuarioCedula || !contrasena || !ROLES_VALIDOS.has(rol)) {
      return res.status(400).json({ status: 'error', mensaje: 'Faltan usuario_cedula, contrasena o rol válido.' });
    }

    try {
      const correoFinal = correo || `${usuarioCedula.toLowerCase().replace(/\s+/g, '')}@gestor.local`;
      const hashClave = await hashearClaveParaBase(contrasena);
      const [result] = await conTimeout(
        pool.query(
          'INSERT INTO usuarios (usuario_cedula, correo, contrasena, rol, activo, debe_cambiar_clave, contador_si) VALUES (?, ?, ?, ?, ?, 0, 0)',
          [usuarioCedula, correoFinal, hashClave, rol, activo]
        ),
        12000,
        'Timeout al crear usuario en MySQL.'
      );
      invalidarCacheSesionUsuario(usuarioCedula);
      await registrarAuditoria(req, 'USUARIO_CREAR', usuarioCedula, `rol=${rol}`);
      return res.status(201).json({ status: 'success', id: result.insertId, usuario_cedula: usuarioCedula, correo: censurarValor(), contrasena: censurarValor(), rol, activo, contador_si: 0 });
    } catch (err) {
      console.error('❌ [POST /api/usuarios] Error:', err);
      return res.status(500).json({ status: 'error', mensaje: 'Error o lentitud al crear usuario en MySQL.' });
    }
  });

  router.put('/usuarios/:id', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
    const id = Number(req.params?.id);
    const usuarioCedula = String(req.body?.usuario_cedula || req.body?.usuario || '').trim();
    const correo = String(req.body?.correo || '').trim().toLowerCase();
    const contrasena = String(req.body?.contrasena || req.body?.clave || '').trim();
    const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
    const activo = req.body?.activo !== undefined ? normalizarEntero(req.body.activo, 1) : 1;

    if (!id || !usuarioCedula || !ROLES_VALIDOS.has(rol)) {
      return res.status(400).json({ status: 'error', mensaje: 'ID, nombre de usuario o rol inválido.' });
    }

    try {
      const [actualRows] = await conTimeout(pool.query('SELECT usuario_cedula, correo, contrasena FROM usuarios WHERE id = ? LIMIT 1', [id]), 12000);
      if (!actualRows.length) return res.status(404).json({ status: 'error', mensaje: `No se encontró el usuario con ID ${id} en MySQL.` });

      const correoFinal = correo || actualRows[0].correo || `${usuarioCedula.toLowerCase().replace(/\s+/g, '')}@gestor.local`;
      const claveParaGuardar = contrasena
        ? (esHashBcrypt(contrasena) ? contrasena : await hashearClaveParaBase(contrasena))
        : actualRows[0].contrasena;

      const [result] = await conTimeout(
        pool.query('UPDATE usuarios SET usuario_cedula = ?, correo = ?, contrasena = ?, rol = ?, activo = ? WHERE id = ?', [usuarioCedula, correoFinal, claveParaGuardar, rol, activo, id]),
        12000
      );
      if (!result || result.affectedRows === 0) return res.status(404).json({ status: 'error', mensaje: `No se encontró el usuario con ID ${id} en MySQL.` });

      invalidarCacheSesionUsuario(actualRows[0].usuario_cedula);
      invalidarCacheSesionUsuario(usuarioCedula);
      await registrarAuditoria(req, 'USUARIO_ACTUALIZAR', usuarioCedula, `id=${id}, rol=${rol}, activo=${activo}`);
      return res.status(200).json({ status: 'success', mensaje: 'Usuario y contraseña actualizados en MySQL correctamente.' });
    } catch (err) {
      console.error(`❌ [PUT /api/usuarios/${id}] Error:`, err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Falló la conexión o actualización en MySQL.' });
    }
  });

  router.delete('/usuarios/:id', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
    const id = Number(req.params?.id);
    if (!id) return res.status(400).json({ status: 'error', mensaje: 'ID inválido.' });

    try {
      const [targetRows] = await conTimeout(pool.query('SELECT usuario_cedula FROM usuarios WHERE id = ? LIMIT 1', [id]), 12000);
      const [result] = await conTimeout(pool.query('DELETE FROM usuarios WHERE id = ?', [id]), 12000);
      if (!result || result.affectedRows === 0) return res.status(404).json({ status: 'error', mensaje: 'Usuario no encontrado.' });
      const eliminado = targetRows[0]?.usuario_cedula || '';
      if (eliminado) invalidarCacheSesionUsuario(eliminado);
      await registrarAuditoria(req, 'USUARIO_ELIMINAR', eliminado || String(id), `id=${id}`);
      return res.status(200).json({ status: 'success', mensaje: 'Usuario eliminado correctamente.' });
    } catch (err) {
      console.error(`❌ [DELETE /api/usuarios/${id}] Error:`, err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al eliminar usuario en MySQL.' });
    }
  });

  router.post('/usuarios/registro', controlarRateLimitRegistro, async (req, res) => {
    limpiarSolicitudesVencidas();
    const correo = String(req.body?.correo || '').trim().toLowerCase();
    const rol = String(req.body?.rol || 'usuario').trim().toLowerCase();
    if (!correo || !['administrador', 'usuario', 'lector'].includes(rol)) {
      return res.status(400).json({ status: 'error', mensaje: 'Datos de solicitud inválidos.' });
    }

    try {
      const verificacion = await verificarCorreoExistente(correo);
      if (!verificacion.existe) {
        return res.status(400).json({ status: 'error', mensaje: `Correo no válido (${verificacion.motivo}). Corrígelo antes de solicitar acceso.` });
      }
      const [existeRows] = await conTimeout(pool.query('SELECT 1 FROM usuarios WHERE LOWER(correo) = LOWER(?) LIMIT 1', [correo]), 12000);
      if (existeRows.length > 0) return res.status(409).json({ status: 'error', mensaje: 'Ya existe un usuario registrado con ese correo.' });

      if (rol === 'administrador') {
        const [adminRows] = await conTimeout(pool.query("SELECT 1 FROM usuarios WHERE rol = 'administrador' LIMIT ?", [MAX_ADMINISTRADORES]), 12000);
        if (adminRows.length >= MAX_ADMINISTRADORES) return res.status(400).json({ status: 'error', mensaje: 'Ya se alcanzó el límite máximo de administradores.' });
      }

      const token = crypto.randomUUID();
      const usuarioGenerado = await resolverUsuarioUnico(correo);
      const contrasenaTemporal = generarContrasenaSistema();
      const enlaceAprobacion = `${FRONTEND_URL}/login.html?aprobarToken=${encodeURIComponent(token)}`;
      const ahora = Date.now();

      SOLICITUDES_PENDIENTES.set(token, {
        token, correo, rol, usuarioAsignado: usuarioGenerado, contrasenaTemporal, enlaceAprobacion,
        estado: 'pendiente_aprobacion', creadoEn: ahora, expiraEn: ahora + TTL_SOLICITUD_MS,
      });

      const cuerpoAdmin =
        `Nueva solicitud de acceso al Centro de Gestión Documental:\n\n` +
        `Correo solicitante: ${correo}\nRol solicitado: ${rol}\nUsuario sugerido: ${usuarioGenerado}\n` +
        `Contraseña temporal asignada: ${contrasenaTemporal}\n\nAprobar solicitud aquí:\n${enlaceAprobacion}\n`;

      setImmediate(() => {
        enviarCorreo(CORREO_ADMIN_DESTINO, `Nueva solicitud de acceso - ${rol}`, cuerpoAdmin).catch((err) => {
          console.error('❌ [REGISTRO] Error enviando correo al admin:', err.message);
        });
      });

      return res.status(200).json({
        status: 'pending', token, usuarioAsignado: usuarioGenerado, contrasenaTemporal: censurarValor(),
        rol, correo: censurarValor(), enlaceAprobacion, correoAdminEnviado: true, mensaje: 'Solicitud registrada para aprobación.',
      });
    } catch (err) {
      console.error('❌ [REGISTRO] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al procesar la solicitud.' });
    }
  });

  router.get('/usuarios/solicitud', exigirSesionEnBase, exigirRol(['administrador']), (req, res) => {
    limpiarSolicitudesVencidas();
    const token = String(req.query?.token || '').trim();
    const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
    if (!solicitud) return res.status(404).json({ status: 'error', mensaje: 'Solicitud no encontrada o ya aprobada.' });
    return res.status(200).json({
      status: 'success', estado: solicitud.estado || 'pendiente_aprobacion', correo: censurarValor(),
      rol: solicitud.rol, usuarioAsignado: solicitud.usuarioAsignado || generarUsuarioDesdeCorreo(solicitud.correo),
      contrasenaTemporal: censurarValor(), enlaceActivacion: solicitud.enlaceActivacion || '',
    });
  });

  router.post('/usuarios/aprobar', exigirSesionEnBase, exigirRol(['administrador']), async (req, res) => {
    limpiarSolicitudesVencidas();
    const token = String(req.body?.token || '').trim();
    const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
    const usuarioAsignado = String(req.body?.usuario || solicitud?.usuarioAsignado || (solicitud ? generarUsuarioDesdeCorreo(solicitud.correo) : '')).trim();
    if (!solicitud) return res.status(404).json({ status: 'error', mensaje: 'Solicitud no encontrada o ya procesada.' });
    if (!usuarioAsignado) return res.status(400).json({ status: 'error', mensaje: 'Debe ingresar un nombre de usuario.' });

    try {
      const [correoRows] = await conTimeout(pool.query('SELECT 1 FROM usuarios WHERE LOWER(correo) = LOWER(?) LIMIT 1', [solicitud.correo]), 12000);
      if (correoRows.length > 0) {
        SOLICITUDES_PENDIENTES.delete(token);
        return res.status(409).json({ status: 'error', mensaje: 'Ese correo ya fue registrado en MySQL.' });
      }
      const [userRows] = await conTimeout(pool.query('SELECT 1 FROM usuarios WHERE LOWER(usuario_cedula) = LOWER(?) LIMIT 1', [usuarioAsignado]), 12000);
      if (userRows.length > 0) return res.status(409).json({ status: 'error', mensaje: 'Ese nombre de usuario ya está en uso.' });

      const tokenActivacion = crypto.randomUUID();
      const enlaceActivacion = `${FRONTEND_URL}/login.html?activarToken=${encodeURIComponent(tokenActivacion)}`;
      const ahora = Date.now();
      SOLICITUDES_PENDIENTES.delete(token);
      SOLICITUDES_PENDIENTES.set(tokenActivacion, {
        ...solicitud, token: tokenActivacion, usuarioAsignado, enlaceActivacion,
        estado: 'esperando_activacion', aprobadoEn: ahora, expiraEn: ahora + TTL_SOLICITUD_MS,
      });

      const cuerpoUsuario =
        `Tu solicitud de acceso al Centro de Gestión Documental ha sido aprobada.\n\n` +
        `Usuario: ${usuarioAsignado}\nContraseña temporal: ${solicitud.contrasenaTemporal}\nRol asignado: ${solicitud.rol}\n\n` +
        `Activa tu cuenta e ingresa desde este enlace:\n${enlaceActivacion}\n`;

      setImmediate(() => {
        enviarCorreo(solicitud.correo, 'Acceso aprobado - Centro de Gestión Documental', cuerpoUsuario).catch((err) => {
          console.error('❌ [APROBAR] Error enviando correo al usuario:', err.message);
        });
      });

      await registrarAuditoria(req, 'SOLICITUD_APROBAR', usuarioAsignado, `rol=${solicitud.rol}`);
      return res.status(200).json({
        status: 'success', usuario: usuarioAsignado, contrasenaTemporal: censurarValor(),
        correo: censurarValor(), rol: solicitud.rol, tokenActivacion, enlaceActivacion, mensaje: 'Solicitud aprobada.',
      });
    } catch (err) {
      console.error('❌ [APROBAR] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al aprobar la solicitud.' });
    }
  });

  router.post('/usuarios/activar', controlarRateLimitActivacion, async (req, res) => {
    limpiarSolicitudesVencidas();
    const token = String(req.body?.token || '').trim();
    const solicitud = token ? SOLICITUDES_PENDIENTES.get(token) : null;
    if (!solicitud || solicitud.estado !== 'esperando_activacion') {
      registrarFalloActivacion(req.claveRateLimitActivacion);
      return res.status(404).json({ status: 'error', mensaje: 'El enlace de activación no es válido o ya fue utilizado.' });
    }

    try {
      const [correoRows] = await conTimeout(pool.query('SELECT 1 FROM usuarios WHERE LOWER(correo) = LOWER(?) LIMIT 1', [solicitud.correo]), 12000);
      if (correoRows.length > 0) {
        SOLICITUDES_PENDIENTES.delete(token);
        return res.status(200).json({ status: 'success', usuario: solicitud.usuarioAsignado, correo: censurarValor(), rol: solicitud.rol, debeCambiarClave: true, mensaje: 'Cuenta ya activa en MySQL.' });
      }
      const hashTemporal = await hashearClaveParaBase(solicitud.contrasenaTemporal);
      await conTimeout(
        pool.query('INSERT INTO usuarios (usuario_cedula, correo, contrasena, rol, activo, debe_cambiar_clave, contador_si) VALUES (?, ?, ?, ?, 1, 1, 0)', [solicitud.usuarioAsignado, solicitud.correo, hashTemporal, solicitud.rol]),
        12000
      );
      invalidarCacheSesionUsuario(solicitud.usuarioAsignado);
      SOLICITUDES_PENDIENTES.delete(token);
      INTENTOS_ACTIVACION.delete(req.claveRateLimitActivacion);
      return res.status(200).json({ status: 'success', usuario: solicitud.usuarioAsignado, correo: censurarValor(), rol: solicitud.rol, debeCambiarClave: true, mensaje: 'Cuenta activada y guardada en MySQL correctamente.' });
    } catch (err) {
      console.error('❌ [ACTIVAR] Error:', err.message);
      return res.status(500).json({ status: 'error', mensaje: 'Error al activar la cuenta.' });
    }
  });

  return router;
}

module.exports = crearUsuariosRouter;