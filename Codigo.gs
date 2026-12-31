/**
 * CONTROL DE CORTE DE CAFÉ — Finca Salto la Misericordia
 * Fase 1: hojas, usuarios con permisos, recepción de pesadas sin duplicados.
 *
 * Instalación (resumen):
 *  1. En la hoja: Extensiones → Apps Script. Borrar lo que haya y pegar este archivo.
 *  2. Guardar. Volver a la hoja y recargarla. Aparece el menú "☕ Corte de Café".
 *  3. ☕ Corte de Café → Configurar sistema (crea las hojas y el administrador).
 *  4. En Apps Script: Implementar → Nueva implementación → Aplicación web
 *     Ejecutar como: Yo · Quién tiene acceso: Cualquier persona. Copiar el enlace.
 */

// ───────────────────────── Constantes ─────────────────────────
var VERSION = '1.9.1';
var ESQUEMA = '1.9.1';   // cambiar solo cuando se agreguen hojas o columnas
var TZ = 'America/El_Salvador';
var SESION_DIAS = 30;
var MAX_INTENTOS = 5;          // intentos fallidos antes de bloquear
var BLOQUEO_MIN = 15;          // minutos de bloqueo
var ITER_HASH = 300;

var PERMISOS = {
  registrar:  'Registrar pesadas',
  reportes:   'Ver reportes',
  costos:     'Ver costos en reportes',
  cortadores: 'Cortadores',
  zonas:      'Zonas',
  periodos:   'Periodos y planilla',
  pagos:      'Pagos',
  config:     'Configuración',
  usuarios:   'Usuarios y permisos'
};

var HOJAS = {
  Config:     ['Clave', 'Valor', 'Descripción'],
  Tarifas:    ['Vigente desde', 'Tarifa por libra (US$)', 'Registrado por', 'Fecha de registro'],
  Zonas:      ['ID', 'Nombre', 'Encargado', 'Activa', 'Principal', 'Municipio', 'Eliminada', 'Manzanas'],
  Cortadores: ['ID', 'Nombre', 'Teléfono', 'Zona habitual', 'Activo', 'Notas', 'Creado', 'DUI', 'Estado', 'Creado por'],
  Despachos:  ['ID despacho', 'Fecha', 'Peso real (lb)', 'Tara', 'Tara (lb)', 'Peso enviado (lb)', 'Transporte N°', 'Placa',
               'Licencia', 'Destino', 'Libras transporte', 'Tipo', 'Estado', 'Registrado por', 'Fecha de registro', 'Observación', 'Firma'],
  Pesajes:    ['ID', 'Fecha', 'Zona ID', 'Zona', 'Pesador', 'Dispositivo', 'Abierto', 'Cerrado', 'Estado', 'Es adicional'],
  Destinos:   ['ID', 'Nombre', 'Tipo', 'Contacto', 'Activo'],
  Transportes:['Placa', 'Licencia', 'Último uso'],
  Reportes:   ['ID', 'Fecha', 'Pesaje', 'Zona', 'Pesador', 'Dispositivo', 'Peso real (lb)', 'Entregas', 'Cortadores', 'Tara', 'Tara (lb)',
               'Peso enviado (lb)', 'Foto', 'Lectura IA', 'Estado', 'Recibido', 'Observación', 'Destinos', 'Viajes'],
  Viajes:     ['ID', 'Reporte ID', 'Fecha', 'Zona', 'Viaje', 'Foto', 'Lectura IA', 'Agregado por', 'Agregado', 'Estado'],
  Usuarios:   ['ID', 'Nombre', 'Usuario', 'Permisos', 'Activo', 'Recibe reportes', 'Correo',
               'Telegram chat ID', 'Creado', 'Último acceso', 'Clave (cifrada)', 'Sal'],
  Registros:  ['ID', 'Fecha', 'Hora', 'Tipo', 'Cortador ID', 'Cortador', 'Zona ID', 'Zona', 'Libras',
               'Anula a', 'Motivo', 'Usuario ID', 'Usuario', 'Dispositivo', 'Registrado en (teléfono)',
               'Sincronizado', 'Pesaje', 'Periodo'],
  Talonarios: ['Reporte ID', 'Fecha reporte', 'Zona', 'N° talonario', 'Fecha talonario', 'Envío N°', 'Remitente', 'Código cooperativa',
               'Sacos', 'Tipo de café', 'Calidad', 'Motorista', 'Placa', 'Licencia', 'Peso bruto (lb)', 'Tara (lb)', 'Peso neto (lb)',
               'Hora de salida', 'Observaciones', 'Destino', 'Peso enviado app (lb)', 'Diferencia (lb)', 'Estado', 'Leído', 'Foto'],
  Recibos:    ['Reporte ID', 'Fecha del envío', 'Zona', 'N° recibo', 'Libras recibidas', 'Libras enviadas', 'Diferencia (lb)', 'Estado', 'Foto',
               'Subido por', 'Subido', 'Observación',
               'Lectura IA', 'Envío N°', 'Fecha del recibo', 'Peso bruto (lb)', 'Tara camión (lb)', 'Neto leído (lb)', 'Sacos', 'Recibo analizado', 'Fecha analizada',
               'Broca %', 'Verde %', 'Secos %', 'Diferencia %', 'Autorizado por', 'Avisado', 'Notas', 'Tipo de café', 'Vendido a', 'Precio por quintal (US$)', 'Destino registrado por'],
  Periodos:   ['ID', 'Inicio', 'Cierre', 'Estado', 'Cerrado por', 'Total libras', 'Total US$', 'PDF'],
  Planilla:   ['Periodo', 'N°', 'Cortador ID', 'Cortador', 'Libras', 'Monto US$', 'Pagado', 'Saldo'],
  Pagos:      ['ID', 'Periodo', 'Cortador ID', 'Cortador', 'Monto US$', 'Fecha de pago', 'Pagado por', 'Notas'],
  'Bitácora': ['Fecha y hora', 'Usuario', 'Acción', 'Detalle']
};

var CONFIG_INICIAL = [
  ['finca_nombre', 'Finca Salto la Misericordia', 'Nombre que aparece en planillas y reportes'],
  ['temporada', '2026-2027', 'Temporada actual'],
  ['hora_reporte', '16:00', 'Hora del reporte diario (formato 24 h, ej. 16:00)'],
  ['libras_max', '300', 'Máximo de libras aceptadas en una sola pesada (control de errores)'],
  ['moneda', 'US$', 'Símbolo de moneda']
];

// ───────────────────────── Menú en la hoja ─────────────────────────
function onOpen() {
  SpreadsheetApp.getUi().createMenu('☕ Corte de Café')
    .addItem('Configurar sistema', 'configurarSistema')
    .addItem('Restablecer clave de un usuario', 'restablecerClaveMenu')
    .addItem('Vincular grupo de Telegram', 'vincularTelegram')
    .addSeparator()
    .addItem('Acerca de', 'acercaDe')
    .addToUi();
}

function acercaDe() {
  SpreadsheetApp.getUi().alert('Control de Corte de Café · versión ' + VERSION);
}

function configurarSistema() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);

  Object.keys(HOJAS).forEach(function (nombre) {
    var sh = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
    var enc = HOJAS[nombre];
    if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, enc.length).setValues([enc]);
    sh.getRange(1, 1, 1, enc.length)
      .setFontWeight('bold').setBackground('#3b2a20').setFontColor('#ffffff').setWrap(true);
    sh.setFrozenRows(1);
  });

  // Borra la hoja vacía por defecto
  ['Hoja 1', 'Hoja1', 'Sheet1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });

  var cfg = ss.getSheetByName('Config');
  if (cfg.getLastRow() < 2) cfg.getRange(2, 1, CONFIG_INICIAL.length, 3).setValues(CONFIG_INICIAL);

  var zonas = ss.getSheetByName('Zonas');
  if (zonas.getLastRow() < 2) zonas.appendRow(['Z01', 'El Naranjito', '', 'Sí', 'Sí']);

  var tar = ss.getSheetByName('Tarifas');
  if (tar.getLastRow() < 2) tar.appendRow([soloFecha(new Date()), 0.10, 'Configuración inicial', new Date()]);
  tar.getRange('B:B').setNumberFormat('$0.00');

  var per = ss.getSheetByName('Periodos');
  if (per.getLastRow() < 2) per.appendRow(['P001', soloFecha(new Date()), '', 'Abierto', '', '', '', '']);

  // Formatos
  ss.getSheetByName('Registros').getRange('B:B').setNumberFormat('yyyy-mm-dd');
  ss.getSheetByName('Registros').getRange('I:I').setNumberFormat('0.0');
  ss.getSheetByName('Periodos').getRange('B:C').setNumberFormat('yyyy-mm-dd');

  // Oculta columnas de claves y protege hojas sensibles (aviso al editar a mano)
  var us = ss.getSheetByName('Usuarios');
  us.hideColumns(11, 2);
  ['Usuarios', 'Registros', 'Bitácora'].forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length === 0) {
      sh.protect().setDescription('Gestionado por la app').setWarningOnly(true);
    }
  });

  // Administrador inicial
  if (us.getLastRow() < 2) {
    var nom = ui.prompt('Administrador', 'Nombre completo del administrador:', ui.ButtonSet.OK_CANCEL);
    if (nom.getSelectedButton() !== ui.Button.OK) return;
    var usu = ui.prompt('Administrador', 'Nombre de usuario para entrar a la app (ej. luis):', ui.ButtonSet.OK_CANCEL);
    if (usu.getSelectedButton() !== ui.Button.OK) return;
    var pin = pedirPin(ui);
    if (!pin) return;
    crearUsuario({
      nombre: nom.getResponseText().trim(),
      usuario: usu.getResponseText().trim(),
      pin: pin,
      permisos: Object.keys(PERMISOS),
      recibeReportes: true
    }, 'Configuración inicial');
  }
  bitacora('Sistema', 'Configurar', 'Versión ' + VERSION);
  ui.alert('✅ Sistema configurado.\n\nSiguiente paso: Implementar → Nueva implementación → Aplicación web.');
}

function pedirPin(ui) {
  var r = ui.prompt('Clave de acceso', 'Escribe una clave numérica de 4 a 8 dígitos:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  var pin = r.getResponseText().trim();
  if (!/^\d{4,8}$/.test(pin)) { ui.alert('La clave debe tener de 4 a 8 números.'); return null; }
  return pin;
}

function restablecerClaveMenu() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Restablecer clave', 'Nombre de usuario:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var u = buscarUsuarioPorLogin(r.getResponseText().trim());
  if (!u) { ui.alert('No existe ese usuario.'); return; }
  var pin = pedirPin(ui);
  if (!pin) return;
  guardarClave(u.fila, pin);
  CacheService.getScriptCache().remove('fallos_' + u.usuario.toLowerCase());
  bitacora('Hoja', 'Restablecer clave', u.usuario);
  ui.alert('Clave actualizada para ' + u.usuario + '.');
}

// ───────────────────────── API web ─────────────────────────
function doGet() {
  return json({ ok: true, app: 'corte-cafe', version: VERSION });
}

function doPost(e) {
  var req, cambia = false;
  try { req = JSON.parse(e.postData.contents); }
  catch (err) { return json({ ok: false, error: 'Solicitud inválida' }); }

  try {
    asegurarEsquema();
    var a = req.action;
    if (a === 'ping') return json({ ok: true, version: VERSION });
    if (a === 'login') return json(apiLogin(req));

    var LECTURA = { bootstrap: 1, diaCorreccion: 1, datosReportes: 1, telegramReporte: 1, resumen: 1, listar: 1, estadoPeriodo: 1, pdfDatos: 1, planilla: 1, telegramPlanilla: 1, logout: 1 };
    var ESCRITURA = { guardarCortador: 1, guardarZona: 1, eliminarZona: 1, guardarDestino: 1, aprobarCortador: 1, guardarConfig: 1, nuevaTarifa: 1, despacho: 1 };
    if (ESCRITURA[a]) borrarCache();
    var user = validarSesion(req.token);
    if (!user) return json({ ok: false, error: 'SESION', mensaje: 'Sesión vencida. Vuelve a entrar.' });

    cambia = !LECTURA[a] && !(a === 'sync' && !(req.registros || []).length) ? (ESCRITURA[a] ? 2 : 1) : 0;
    switch (a) {
      case 'bootstrap':        return json(apiBootstrap(user));
      case 'sync':             return json(apiSync(user, req));
      case 'resumen':          return json(conPermiso(user, 'reportes', function () { return conMemoria('res_' + String(req.fecha || '').slice(0, 10), function () { return apiResumen(req.fecha); }); }));
      case 'diaCorreccion':    return json(conPermiso(user, 'registrar', function () { return apiDiaCorreccion(user, req.datos || {}); }));
      case 'datosReportes':    return json(conPermiso(user, 'reportes', function () { var c = veCostos(user); return conMemoria('rep_' + (c ? 1 : 0), function () { return apiDatosReportes(c); }); }));
      case 'venderRecibos':    return json(conPermiso(user, 'reportes', function () { return apiVenderRecibos(user, req.datos || {}); }));
      case 'telegramReporte':  return json(conPermiso(user, 'reportes', function () { return apiTelegramReporte(user, req.datos || {}); }));
      case 'listar':           return json(apiListar(user, req.tipo));
      case 'guardarCortador':  return json(conPermiso(user, 'cortadores', function () { return apiGuardarCortador(user, req.datos); }));
      case 'guardarZona':      return json(conPermiso(user, 'zonas', function () { return apiGuardarZona(user, req.datos); }));
      case 'guardarUsuario':   return json(conPermiso(user, 'usuarios', function () { return apiGuardarUsuario(user, req.datos); }));
      case 'guardarConfig':    return json(conPermiso(user, 'config', function () { return apiGuardarConfig(user, req.datos); }));
      case 'nuevaTarifa':      return json(conPermiso(user, 'config', function () { return apiNuevaTarifa(user, req.datos); }));
      case 'despacho':         return json(conPermiso(user, 'registrar', function () { return apiDespacho(user, req.datos || {}); }));
      case 'eliminarZona':     return json(conPermiso(user, 'zonas', function () { return apiEliminarZona(user, req.datos || {}); }));
      case 'guardarDestino':   return json(conPermiso(user, 'config', function () { return apiGuardarDestino(user, req.datos || {}); }));
      case 'aprobarCortador':  return json(conPermiso(user, 'cortadores', function () { return apiAprobarCortador(user, req.datos || {}); }));
      case 'estadoPeriodo':    return json(conAlguno(user, ['periodos', 'pagos'], function () { return conMemoria('est_' + String((req.datos || {}).corte || '').slice(0, 10), function () { return apiEstadoPeriodo(req.datos || {}); }); }));
      case 'cerrarPeriodo':    return json(conPermiso(user, 'periodos', function () { return apiCerrarPeriodo(user, req.datos || {}); }));
      case 'pesajesDe':        return json(conPermiso(user, 'registrar', function () { return conLectura(function () { return apiPesajesDe(req.datos || {}); }); }));
      case 'pesajeDistinto':   return json(conPermiso(user, 'periodos', function () { return apiPesajeDistinto(user, req.datos || {}); }));
      case 'pesajeAdmin':      return json(conPermiso(user, 'periodos', function () { return apiPesajeAdmin(user, req.datos || {}); }));
      case 'telegramPlanilla': return json(conPermiso(user, 'periodos', function () { return apiTelegramPlanilla(req.datos || {}); }));
      case 'pdfDatos':         return json(conAlguno(user, d_avance(req) ? ['periodos'] : ['periodos', 'pagos'], function () { return apiPdfDatos(req.datos || {}); }));
      case 'pdfPlanilla':      return json(conPermiso(user, 'periodos', function () { return apiPdfPlanilla(req.datos || {}); }));
      case 'planilla':         return json(conAlguno(user, ['periodos', 'pagos'], function () { return apiPlanilla(req.datos || {}); }));
      case 'logout':           cerrarSesion(req.token); return json({ ok: true });
      default:                 return json({ ok: false, error: 'Acción desconocida' });
    }
  } catch (err) {
    bitacora('Sistema', 'Error', String(err && err.stack || err));
    return json({ ok: false, error: 'Error del servidor: ' + err.message });
  } finally {
    if (cambia) { try { SpreadsheetApp.flush(); if (cambia === 2) borrarCache(); marcarCambio(); } catch (e2) {} }
  }
}

// ── Consultas rápidas: el resultado se guarda y solo se recalcula si algo cambió ──
/** Señala que cambiaron los datos: las consultas guardadas dejan de servir. */
function marcarCambio() { PropertiesService.getScriptProperties().setProperty('rev_datos', String(Date.now()) + Math.floor(Math.random() * 1000)); }

/** Si alguien corrige la hoja a mano, las consultas también se recalculan. */
function onEdit() { try { borrarCache(); marcarCambio(); } catch (e) {} }

/** Se recalcula al cambiar algo; además la tarea de cada 10 minutos la renueva, por si un cambio manual no avisó. */
function conMemoria(nombre, fn, renovar) {
  var c = CacheService.getScriptCache(), hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var k = 'q_' + nombre + '_' + hoy + '_' + (PropertiesService.getScriptProperties().getProperty('rev_datos') || '0');
  var raw = renovar ? null : c.get(k); if (raw) return JSON.parse(raw);
  var r = conLectura(fn);
  if (r && r.ok) { try { c.put(k, JSON.stringify(r), 1200); } catch (e) {} }
  return r;
}

function conAlguno(user, lista, fn) {
  if (!lista.some(function (p) { return user.permisos.indexOf(p) >= 0; })) return { ok: false, error: 'No tienes permiso para esta sección.' };
  return fn();
}

function conPermiso(user, permiso, fn) {
  if (user.permisos.indexOf(permiso) < 0) return { ok: false, error: 'No tienes permiso para esta sección.' };
  return fn();
}

// ── Login y sesiones ──
function apiLogin(req) {
  var login = String(req.usuario || '').trim().toLowerCase();
  var pin = String(req.pin || '');
  var cache = CacheService.getScriptCache();
  var claveFallos = 'fallos_' + login;
  var fallos = Number(cache.get(claveFallos) || 0);
  if (fallos >= MAX_INTENTOS) {
    return { ok: false, error: 'Demasiados intentos. Espera ' + BLOQUEO_MIN + ' minutos.' };
  }
  var u = buscarUsuarioPorLogin(login);
  if (!u || !u.activo || hashPin(pin, u.sal) !== u.hash) {
    cache.put(claveFallos, String(fallos + 1), BLOQUEO_MIN * 60);
    return { ok: false, error: 'Usuario o clave incorrectos.' };
  }
  cache.remove(claveFallos);
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  var exp = Date.now() + SESION_DIAS * 86400000;
  PropertiesService.getScriptProperties().setProperty('S_' + token, JSON.stringify({ uid: u.id, exp: exp }));
  hoja('Usuarios').getRange(u.fila, 10).setValue(new Date());
  bitacora(u.usuario, 'Inicio de sesión', String(req.dispositivo || ''));
  limpiarSesionesVencidas();
  return { ok: true, token: token, expira: exp, user: publicoUsuario(u) };
}

function validarSesion(token) {
  if (!token) return null;
  var raw = PropertiesService.getScriptProperties().getProperty('S_' + token);
  if (!raw) return null;
  var s = JSON.parse(raw);
  if (s.exp < Date.now()) { cerrarSesion(token); return null; }
  var u = buscarUsuarioPorId(s.uid);
  if (!u || !u.activo) return null;
  return u;
}

function cerrarSesion(token) {
  if (token) PropertiesService.getScriptProperties().deleteProperty('S_' + token);
}

function limpiarSesionesVencidas() {
  var p = PropertiesService.getScriptProperties();
  var todo = p.getProperties();
  var ahora = Date.now();
  Object.keys(todo).forEach(function (k) {
    if (k.indexOf('S_') !== 0) return;
    try { if (JSON.parse(todo[k]).exp < ahora) p.deleteProperty(k); } catch (e) { p.deleteProperty(k); }
  });
}

// ── Datos iniciales para la app ──
function apiBootstrap(user) {
  var c = catalogo(user);
  c.ok = true; c.permisosDisponibles = PERMISOS; c.servidor = new Date().toISOString();
  return c;
}

// ── Sincronización de pesadas ──
function apiSync(user, req) {
  var lista = req.registros || [];
  var resultado = { ok: true, aceptados: [], rechazados: [] };
  lista = lista.filter(function (r) {
    var ok = user.permisos.indexOf(r.tipo === 'PAGO' ? 'pagos' : 'registrar') >= 0;
    if (!ok) resultado.rechazados.push({ id: r.id, motivo: 'Sin permiso' });
    return ok;
  });
  if (lista.length) {
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var sh = hoja('Registros');
      var existentes = {};
      var anulados = {};
      var pesajeDe = {}, periodoDe = {}, orig = {}, recalcular = {};
      if (sh.getLastRow() > 1) {
        var datos = sh.getRange(2, 1, sh.getLastRow() - 1, 18).getValues();
        datos.forEach(function (f) {
          existentes[f[0]] = f[3]; pesajeDe[f[0]] = f[16]; periodoDe[f[0]] = f[17]; orig[f[0]] = f;
          if (f[3] === 'ANULACION' && f[9]) anulados[f[9]] = true;
        });
      }
      var cortadores = indexar(leerCortadores(), 'id');
      var zonas = indexar(leerZonas(), 'id');
      var max = Number(leerConfig().libras_max || 300);
      var conReporte = fechasConReporte();
      var repPesaje = pesajesConReporte();
      var esAdmin = user.permisos.indexOf('usuarios') >= 0;
      var nuevas = [];
      var ahora = new Date();

      lista.forEach(function (r) {
        if (!r.id) return;
        if (r.tipo === 'CORTADOR') {
          if (!cortadores[r.cortadorId]) { var nc = crearCortadorDesdeApp(user, r); cortadores[nc.id] = nc; }
          resultado.aceptados.push(r.id); return;
        }
        if (r.tipo === 'PESAJE_ABRE' || r.tipo === 'PESAJE_CIERRA') { registrarPesaje(user, r); borrarCache(); resultado.aceptados.push(r.id); return; }
        if (r.tipo === 'REPORTE') { guardarReportePesaje(user, r); resultado.aceptados.push(r.id); return; }
        if (r.tipo === 'RECIBO') { var er = guardarRecibo(user, r); if (er) resultado.rechazados.push({ id: r.id, motivo: er }); else resultado.aceptados.push(r.id); return; }
        if (r.tipo === 'AUTORIZA_RECIBO') { var ea = autorizarRecibo(user, r, esAdmin); if (ea) resultado.rechazados.push({ id: r.id, motivo: ea }); else resultado.aceptados.push(r.id); return; }
        if (r.tipo === 'VIAJE') { var ev = guardarViaje(user, r, esAdmin); if (ev) resultado.rechazados.push({ id: r.id, motivo: ev }); else resultado.aceptados.push(r.id); return; }
        if (r.tipo === 'CORRIGE_ENVIO') { var ee = corregirEnvio(user, r, esAdmin); if (ee) resultado.rechazados.push({ id: r.id, motivo: ee }); else resultado.aceptados.push(r.id); return; }
        if (r.tipo === 'PAGO') { guardarPago(user, r); resultado.aceptados.push(r.id); return; }
        if (existentes[r.id]) { resultado.aceptados.push(r.id); return; }   // ya estaba: no duplicar
        if (r.tipo === 'CORRECCION') {   // anula la original y guarda la nueva en el mismo paso, o no hace nada
          var o = orig[r.corrige], ec = !o || o[3] !== 'PESADA' ? 'La pesada a corregir no existe todavía' : anulados[r.corrige] ? 'Esa pesada ya se había corregido o eliminado'
            : o[17] ? 'Esa pesada ya está en una planilla cerrada' : !r.motivo ? 'Falta el motivo de la corrección' : !esAdmin && !esSuyaDelDia(user, o[11], o[14], r.creado) ? 'Solo un administrador puede corregir esa pesada' : '';
          var fo = o ? fmt(o[1]) : '';
          if (!ec) ec = validarRegistro({ tipo: 'PESADA', fecha: fo, libras: r.libras, cortadorId: r.cortadorId, zonaId: r.zonaId }, cortadores, zonas, max, existentes, anulados);
          if (ec) { resultado.rechazados.push({ id: r.id, motivo: ec }); return; }
          var cn = cortadores[r.cortadorId], zn = zonas[r.zonaId];
          var anula = [r.id + '-A', o[1], o[2], 'ANULACION', o[4], o[5], o[6], o[7], -Math.abs(Number(o[8])), r.corrige, 'Corregida: ' + r.motivo, user.id, user.nombre, String(r.dispositivo || ''), String(r.creado || ''), ahora, o[16]];
          var nueva = [r.id, o[1], o[2], 'PESADA', cn.id, cn.nombre, zn.id, zn.nombre, Number(r.libras), '', 'Corrección de ' + user.nombre + ': antes ' + o[5] + ', ' + o[7] + ', ' + o[8] + ' lb', o[11], o[12], o[13], o[14], ahora, o[16]];
          nuevas.push(anula, nueva);
          existentes[r.id] = 'PESADA'; existentes[r.id + '-A'] = 'ANULACION'; anulados[r.corrige] = true; pesajeDe[r.id] = o[16]; orig[r.id] = nueva.concat(['']);
          if (o[16]) recalcular[o[16]] = 1;
          bitacora(user.usuario, 'Corregir pesada', fo + ' · ' + o[5] + ' ' + o[8] + ' lb (' + o[7] + ') a ' + cn.nombre + ' ' + r.libras + ' lb (' + zn.nombre + ') · ' + r.motivo);
          resultado.aceptados.push(r.id); return;
        }
        var err = validarRegistro(r, cortadores, zonas, max, existentes, anulados);
        if (!err && r.tipo === 'ANULACION' && periodoDe[r.anulaA]) err = 'Esa pesada ya está en una planilla cerrada';
        var yaRep = r.tipo === 'ANULACION' && ((!r.porPesaje && conReporte[r.fecha]) || repPesaje[pesajeDe[r.anulaA]]);
        var oa = r.tipo === 'ANULACION' ? orig[r.anulaA] : null;
        if (!err && yaRep && !esAdmin && !(oa && esSuyaDelDia(user, oa[11], oa[14], r.creado))) err = 'El reporte de ese pesaje ya fue enviado: solo un administrador puede eliminar';
        if (err) { resultado.rechazados.push({ id: r.id, motivo: err }); return; }
        var c = cortadores[r.cortadorId] || {};
        var z = zonas[r.zonaId] || {};
        var f = parseFecha(r.fecha);
        nuevas.push([
          r.id, f, r.hora || '', r.tipo === 'ANULACION' ? 'ANULACION' : 'PESADA',
          r.cortadorId, c.nombre || r.cortadorNombre || '', r.zonaId, z.nombre || r.zonaNombre || '',
          r.tipo === 'ANULACION' ? -Math.abs(Number(r.libras || 0)) : Number(r.libras),
          r.anulaA || '', r.motivo || '', user.id, user.nombre, String(r.dispositivo || ''),
          String(r.creado || ''), ahora, String(r.pesajeId || '')
        ]);
        if (yaRep) { marcarReporteModificado(r.fecha, user.nombre); if (pesajeDe[r.anulaA]) recalcular[pesajeDe[r.anulaA]] = 1; }
        existentes[r.id] = r.tipo;
        if (r.tipo === 'PESADA') { pesajeDe[r.id] = String(r.pesajeId || ''); orig[r.id] = nuevas[nuevas.length - 1].concat(['']); }
        if (r.tipo === 'ANULACION') anulados[r.anulaA] = true;
        resultado.aceptados.push(r.id);
      });
      if (nuevas.length) {
        sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, nuevas[0].length).setValues(nuevas);
        bitacora(user.usuario, 'Sincronización', nuevas.length + ' registros nuevos');
      }
      Object.keys(recalcular).forEach(function (p) { recalcularEnvio(p, user.nombre, ''); });
    } finally {
      SpreadsheetApp.flush();   // que lo escrito quede firme antes de dar paso a otro teléfono
      lock.releaseLock();
    }
  }
  var c = catalogo(user);
  if (req.rev && req.rev === c.rev) { resultado.sinCambios = true; resultado.rev = c.rev; resultado.user = c.user; return resultado; }
  Object.keys(c).forEach(function (k) { resultado[k] = c[k]; });
  return resultado;
}

function validarRegistro(r, cortadores, zonas, max, existentes, anulados) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.fecha || ''))) return 'Fecha inválida';
  if (r.tipo === 'ANULACION') {
    if (!r.anulaA || existentes[r.anulaA] !== 'PESADA') return 'La pesada a anular no existe todavía';
    if (anulados[r.anulaA]) return 'Esa pesada ya estaba anulada';
    if (!r.motivo) return 'Falta el motivo de la anulación';
    return null;
  }
  var lb = Number(r.libras);
  if (!(lb > 0)) return 'Libras inválidas';
  if (lb > max) return 'Más de ' + max + ' lb en una sola pesada';
  if (!cortadores[r.cortadorId]) return 'Cortador no registrado';
  if (!zonas[r.zonaId]) return 'Zona no registrada';
  return null;
}

// ── Resumen (reporte básico) ──
function apiResumen(fechaTxt) {
  var hoy = fechaTxt || Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var periodo = periodoAbierto();
  var inicioP = periodo ? fmt(periodo.inicio) : '0000-00-00';
  var regs = registrosNetos();
  var r = {
    ok: true, fecha: hoy, periodo: periodo ? { id: periodo.id, inicio: inicioP } : null,
    hoy: { libras: 0, entregas: 0, cortadores: 0, monto: 0, porZona: {}, porPesador: {}, top: [] },
    acumulado: { libras: 0, monto: 0, porZona: {} }
  };
  var cortHoy = {};
  var tarifas = leerTarifas();
  regs.forEach(function (g) {
    var monto = g.libras * tarifaDe(tarifas, g.fecha);
    if (g.fecha === hoy) {
      r.hoy.libras += g.libras; r.hoy.entregas++; r.hoy.monto += monto;
      r.hoy.porZona[g.zona] = (r.hoy.porZona[g.zona] || 0) + g.libras;
      r.hoy.porPesador[g.usuario] = (r.hoy.porPesador[g.usuario] || 0) + g.libras;
      cortHoy[g.cortador] = (cortHoy[g.cortador] || 0) + g.libras;
    }
    if (g.fecha >= inicioP && g.fecha <= hoy) {
      r.acumulado.libras += g.libras; r.acumulado.monto += monto;
      r.acumulado.porZona[g.zona] = (r.acumulado.porZona[g.zona] || 0) + g.libras;
    }
  });
  r.hoy.cortadores = Object.keys(cortHoy).length;
  r.hoy.top = Object.keys(cortHoy).map(function (k) { return { nombre: k, libras: cortHoy[k] }; })
    .sort(function (a, b) { return b.libras - a.libras; }).slice(0, 5);
  return r;
}

/** Quintales de café uva que se necesitan para un quintal oro. */
function uvaPorOro() { return Number(leerConfig().uva_por_oro) || 5; }

function veCostos(user) { return user.permisos.indexOf('costos') >= 0 || user.permisos.indexOf('usuarios') >= 0; }

/** Toda la temporada resumida por día, zona y cortador. La app filtra y dibuja en el teléfono. */
function apiDatosReportes(costos) {
  var zonas = leerZonas().map(function (z, i) { return { id: z.id, n: z.nombre, mz: z.manzanas, k: i }; }), iz = {}, porNombre = {};
  zonas.forEach(function (z, i) { iz[z.id] = i; porNombre[z.n] = i; });
  var cort = {}, act = {}; leerCortadores().forEach(function (c) { act[c.id] = c.nombre; });
  var tar = leerTarifas(), g = {}, pes = {}, abierto = 0;
  registrosNetos().forEach(function (r) {
    var z = iz[r.zonaId]; if (z === undefined) z = porNombre[r.zona]; if (z === undefined) { z = zonas.length; zonas.push({ id: '', n: r.zona || 'Sin zona', mz: 0, k: z }); porNombre[r.zona] = z; }
    var k = r.fecha + '|' + z + '|' + r.cortadorId, m = r.libras * tarifaDe(tar, r.fecha), x = g[k] = g[k] || [r.fecha, z, r.cortadorId, 0, 0, 0];
    x[3] += r.libras; x[4]++; if (costos) x[5] += m; if (!r.periodo) abierto += m;
    cort[r.cortadorId] = act[r.cortadorId] || r.cortador;
    var p = r.fecha + '|' + r.usuario; pes[p] = (pes[p] || 0) + r.libras;
  });
  var tal = {}, rec = {}; filasDe('Talonarios', 20).forEach(function (f) { tal[f[0]] = f; }); filasDe('Recibos', COL_REC).forEach(function (f) { rec[f[0]] = f; });
  var env = listaViajes().filter(function (v) { return Number(v.rep[11]) > 0; }).map(function (v) {
    var f = v.rep, t = tal[v.id], r = rec[v.id]; return { f: fmt(f[1]), env: v.n === 1 ? Number(f[11]) : 0, neto: t && Number(t[16]) > 0 && !(v.n === 1 && v.llegaron < v.total) ? Number(t[16]) : null, rec: r && Number(r[4]) > 0 && r[7] !== 'Revisar' ? Number(r[4]) : null, rv: !!r && r[7] === 'Revisar', rb: r && Number(r[4]) > 0 ? Number(r[4]) : null, maq: !!t && t[19] === DESTINO_MAQUILA };
  });
  // Recibos para cobrar: [fecha, zona, N° recibo, N° envío, sacos, libras netas, tipo, 0 bien · 1 por autorizar · 2 repetido, viaje, id, vendido a ('' = propio), precio]
  var vistos = {}, rcb = listaViajes().filter(function (v) { var r = rec[v.id]; return r && Number(r[4]) > 0; }).sort(function (a, b) { return fmt(a.rep[1]) < fmt(b.rep[1]) ? -1 : 1; }).map(function (v) {
    var r = rec[v.id], n = String(r[3]), dup = n && vistos[n]; vistos[n] = 1;
    return [fmt(v.rep[1]), String(v.rep[3]), n, String(r[13] || ''), Number(r[18]) || 0, Number(r[4]), String(r[28] === '—' ? '' : r[28] || ''), dup ? 2 : r[7] === 'Revisar' ? 1 : 0, v.n, v.id, r[29] === 'Propio' ? '' : String(r[29] || (tal[v.id] && tal[v.id][19] === DESTINO_VENTA ? 'Cooperativa Los Ausoles' : '')), costos ? Number(r[30]) || '' : ''];
  });
  // La calidad que trae cada recibo es la del recibo anterior: se apunta en el día de ese café
  var porNum = {}, cal = {}; Object.keys(rec).forEach(function (k) { porNum[String(rec[k][3])] = rec[k]; });
  Object.keys(rec).forEach(function (k) { var x = rec[k], n = String(x[19]), o = porNum[n], f = o ? fmt(o[1]) : x[20] ? fmt(x[20]) : ''; if (n && f && x[21] !== '' && x[22] !== '' && x[23] !== '') cal[n] = [f, Number(x[21]), Number(x[22]), Number(x[23]), n]; });
  var per = periodoAbierto(), pl = [];
  if (costos) {
    var pag = {}, tot = {}; filasDe('Planilla', 7).forEach(function (f) { tot[f[0]] = (tot[f[0]] || 0) + Number(f[5]); if (f[6] === 'Sí') pag[f[0]] = (pag[f[0]] || 0) + Number(f[5]); });
    pl = filasDe('Periodos', 4).filter(function (f) { return f[0]; }).map(function (f) { var a = f[3] === 'Abierto'; return { id: f[0], ini: fmt(f[1]), cie: a ? '' : fmt(f[2]), abierta: a, monto: r2(a ? abierto : tot[f[0]]), pagado: r2(pag[f[0]]) }; }).reverse();
  }
  var av = leerConfig().aviso_cuadre;
  return { ok: true, costos: costos, zonas: zonas, cort: cort, filas: Object.keys(g).map(function (k) { var x = g[k]; x[3] = r1(x[3]); x[5] = r2(x[5]); return x; }),
    pes: Object.keys(pes).map(function (k) { var i = k.indexOf('|'); return [k.slice(0, i), k.slice(i + 1), r1(pes[k])]; }), env: env, rcb: rcb, cal: Object.keys(cal).map(function (k) { return cal[k]; }), pl: pl, aviso: av === undefined || av === '' ? 2 : Number(av), oro: uvaPorOro(), periodo: per ? fmt(per.inicio) : '' };
}

/** Decide de quién es el café de uno o varios recibos: propio (inventario por cobrar) o vendido a alguien. No toca pesadas ni planillas. */
function apiVenderRecibos(user, d) {
  if (!veCostos(user)) return { ok: false, error: 'No tienes permiso para registrar ventas.' };
  var ids = (d.ids || []).map(String), quien = String(d.comprador || '').replace(/\s+/g, ' ').trim().replace(/^[=+@-]+/, '').slice(0, 80), precio = d.precio === '' || d.precio == null ? '' : Number(d.precio);
  if (!ids.length) return { ok: false, error: 'Elige al menos un recibo.' };
  if (d.vender && quien.length < 2) return { ok: false, error: 'Escribe a quién se vende.' };
  if (d.vender && precio !== '' && !(precio > 0 && precio < 100000)) return { ok: false, error: 'El precio no es válido.' };
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var sh = hoja('Recibos'), n = 0, nums = [];
    filasDe('Recibos', COL_REC).forEach(function (x, i) {
      if (ids.indexOf(String(x[0])) < 0 || !(Number(x[4]) > 0)) return;
      sh.getRange(i + 2, 30, 1, 3).setValues([[d.vender ? quien : 'Propio', d.vender ? precio : '', user.nombre + ' · ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm')]]);
      n++; nums.push(x[3]);
    });
    if (!n) return { ok: false, error: 'No encontré esos recibos.' };
    SpreadsheetApp.flush(); borrarCache(); marcarCambio();
    bitacora(user.usuario, d.vender ? 'Venta de café' : 'Café propio', (d.vender ? 'A ' + quien + (precio ? ' a $' + precio + ' por quintal' : '') + ' · ' : '') + 'Recibos ' + nums.join(', '));
    return { ok: true, n: n };
  } finally { lock.releaseLock(); }
}

function apiTelegramReporte(user, d) {
  if (d.costos && !veCostos(user)) return { ok: false, error: 'No tienes permiso para enviar costos.' };
  if (!d.pdf || String(d.pdf).length > 12e6) return { ok: false, error: 'El PDF es demasiado grande. Elige menos reportes.' };
  var blob = Utilities.newBlob(Utilities.base64Decode(d.pdf), 'application/pdf', String(d.nombre || 'Reporte.pdf').replace(/[^\w.-]/g, '_'));
  var t = '📊 <b>Reporte de la finca</b>\n' + (d.desde === d.hasta ? 'Del ' + fechaSencilla(d.desde) : 'Del ' + fechaSencilla(d.desde) + ' al ' + fechaSencilla(d.hasta)) + '\nLo envía ' + htmlT(user.nombre) + '.';
  if (!enviarTelegramPdf(blob, t)) return { ok: false, error: 'Telegram no está vinculado.' };
  bitacora(user.usuario, 'Reporte a Telegram', d.desde + ' a ' + d.hasta);
  return { ok: true };
}

/** Pesadas válidas (excluye las anuladas y las anulaciones). */
function registrosNetos() {
  var d = filasDe('Registros', 18), anuladas = {};
  d.forEach(function (f) { if (f[3] === 'ANULACION') anuladas[f[9]] = true; });
  return d.filter(function (f) { return f[3] === 'PESADA' && !anuladas[f[0]]; })
    .map(function (f) {
      return { id: f[0], fecha: fmt(f[1]), cortadorId: f[4], cortador: f[5], zonaId: f[6], zona: f[7], libras: Number(f[8]), usuario: f[12], pesaje: f[16], periodo: f[17] };
    });
}

// ── Administración ──
function apiListar(user, tipo) {
  var req = { usuarios: 'usuarios', cortadores: 'cortadores', zonas: 'zonas', tarifas: 'config', config: 'config', configTodo: 'config' }[tipo];
  if (!req) return { ok: false, error: 'Tipo desconocido' };
  if (user.permisos.indexOf(req) < 0) return { ok: false, error: 'No tienes permiso para esta sección.' };
  if (tipo === 'usuarios') return { ok: true, items: leerUsuarios().map(publicoUsuario), permisosDisponibles: PERMISOS };
  if (tipo === 'cortadores') return { ok: true, items: leerCortadores() };
  if (tipo === 'zonas') return { ok: true, items: leerZonas() };
  if (tipo === 'tarifas') return { ok: true, items: leerTarifas().map(function (t) { return { desde: fmt(t.desde), tarifa: t.tarifa, por: t.por }; }) };
  if (tipo === 'configTodo') return { ok: true, config: leerConfig(), tarifas: apiListar(user, 'tarifas').items };
  return { ok: true, config: leerConfig() };
}

function apiGuardarCortador(user, d) {
  if (!d || !String(d.nombre || '').trim()) return { ok: false, error: 'El nombre es obligatorio.' };
  var sh = hoja('Cortadores');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var filas = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues() : [];
    var nombreN = normalizar(d.nombre);
    for (var i = 0; i < filas.length; i++) {
      if (filas[i][0] !== d.id && normalizar(filas[i][1]) === nombreN) {
        return { ok: false, error: 'Ya existe un cortador con ese nombre (' + filas[i][0] + '). Agrega un apellido o apodo para distinguirlo.' };
      }
    }
    var fila = [String(d.nombre).trim(), String(d.telefono || '').trim(), d.zonaId || '', d.activo === false ? 'No' : 'Sí', String(d.notas || '').trim()];
    var dui = String(d.dui || '').trim();
    if (!sh.getRange(1, 8).getValue()) sh.getRange(1, 8).setValue('DUI');
    if (d.id) {
      for (var j = 0; j < filas.length; j++) {
        if (filas[j][0] === d.id) {
          sh.getRange(j + 2, 2, 1, 5).setValues([fila]);
          sh.getRange(j + 2, 8).setNumberFormat('@').setValue(dui);
          bitacora(user.usuario, 'Editar cortador', d.id + ' ' + fila[0]);
          return { ok: true, id: d.id };
        }
      }
      return { ok: false, error: 'Cortador no encontrado.' };
    }
    var id = siguienteId(filas.map(function (f) { return f[0]; }), 'C', 3);
    sh.appendRow([id].concat(fila).concat([new Date(), dui, 'Aprobado', user.nombre]));
    bitacora(user.usuario, 'Nuevo cortador', id + ' ' + fila[0]);
    return { ok: true, id: id };
  } finally { lock.releaseLock(); }
}

function apiGuardarZona(user, d) {
  if (!d || !String(d.nombre || '').trim()) return { ok: false, error: 'El nombre es obligatorio.' };
  var sh = hoja('Zonas');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var filas = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues() : [];
    var id = d.id;
    var fila = [String(d.nombre).trim(), String(d.encargado || '').trim(), d.activa === false ? 'No' : 'Sí', d.principal ? 'Sí' : 'No', String(d.municipio || '').trim()];
    var mz = d.manzanas === undefined ? null : d.manzanas === '' ? 0 : Number(d.manzanas), antesMz = 0;
    if (mz !== null && !(mz >= 0 && mz < 1000)) return { ok: false, error: 'Manzanas no válidas.' };
    leerZonas().forEach(function (z) { if (z.id === id) antesMz = z.manzanas; });
    if (mz !== null && mz !== antesMz && hashPin(String(d.pin || ''), user.sal) !== user.hash) return { ok: false, error: 'Para cambiar las manzanas escribe tu clave correcta.' };
    if (d.principal && d.activa === false) return { ok: false, error: 'La zona principal debe estar activa.' };
    if (id) {
      var idx = filas.map(function (f) { return f[0]; }).indexOf(id);
      if (idx < 0) return { ok: false, error: 'Zona no encontrada.' };
      sh.getRange(idx + 2, 2, 1, 5).setValues([fila]);
      if (mz !== null && mz !== antesMz) { sh.getRange(idx + 2, 8).setValue(mz || ''); bitacora(user.usuario, 'Cambiar manzanas', id + ': ' + antesMz + ' a ' + mz); }
    } else {
      id = siguienteId(filas.map(function (f) { return f[0]; }), 'Z', 2);
      sh.appendRow([id].concat(fila).concat(['No', mz || '']));
    }
    if (d.principal) {   // solo una principal
      var todas = sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues();
      todas.forEach(function (f, k) { if (f[0] !== id && f[4] === 'Sí') sh.getRange(k + 2, 5).setValue('No'); });
    }
    bitacora(user.usuario, 'Guardar zona', id + ' ' + fila[0]);
    return { ok: true, id: id };
  } finally { lock.releaseLock(); }
}

function apiGuardarUsuario(user, d) {
  if (!d || !String(d.nombre || '').trim() || !String(d.usuario || '').trim()) {
    return { ok: false, error: 'Nombre y usuario son obligatorios.' };
  }
  var permisos = (d.permisos || []).filter(function (p) { return PERMISOS[p]; });
  var login = String(d.usuario).trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,20}$/.test(login)) return { ok: false, error: 'El usuario debe tener de 3 a 20 letras o números, sin espacios.' };
  if (d.pin && !/^\d{4,8}$/.test(String(d.pin))) return { ok: false, error: 'La clave debe tener de 4 a 8 números.' };

  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var otro = buscarUsuarioPorLogin(login);
    if (otro && otro.id !== d.id) return { ok: false, error: 'Ese nombre de usuario ya existe.' };
    if (!d.id) {
      if (!d.pin) return { ok: false, error: 'Asigna una clave al nuevo usuario.' };
      var id = crearUsuario({ nombre: d.nombre, usuario: login, pin: String(d.pin), permisos: permisos,
        recibeReportes: !!d.recibeReportes, correo: d.correo, telegram: d.telegram }, user.usuario);
      return { ok: true, id: id };
    }
    var u = buscarUsuarioPorId(d.id);
    if (!u) return { ok: false, error: 'Usuario no encontrado.' };
    // Protección: no quitarse a sí mismo el permiso de usuarios ni desactivarse
    if (u.id === user.id && (permisos.indexOf('usuarios') < 0 || d.activo === false)) {
      return { ok: false, error: 'No puedes quitarte tu propio acceso de administrador.' };
    }
    if (u.permisos.indexOf('usuarios') >= 0 && (permisos.indexOf('usuarios') < 0 || d.activo === false) && contarAdmins() <= 1) {
      return { ok: false, error: 'Debe quedar al menos un administrador activo.' };
    }
    hoja('Usuarios').getRange(u.fila, 2, 1, 7).setValues([[
      String(d.nombre).trim(), login, permisos.join(','), d.activo === false ? 'No' : 'Sí',
      d.recibeReportes ? 'Sí' : 'No', String(d.correo || '').trim(), String(d.telegram || '').trim()
    ]]);
    if (d.pin) guardarClave(u.fila, String(d.pin));
    bitacora(user.usuario, 'Editar usuario', login + (d.pin ? ' (clave cambiada)' : ''));
    return { ok: true, id: u.id };
  } finally { lock.releaseLock(); }
}

function apiGuardarConfig(user, d) {
  var permitidas = { finca_nombre: 1, temporada: 1, hora_reporte: 1, libras_max: 1, aviso_cuadre: 1, uva_por_oro: 1, aviso_recibo: 1 };
  if (d.aviso_recibo !== undefined && !(Number(d.aviso_recibo) >= 0.5 && Number(d.aviso_recibo) <= 50)) return { ok: false, error: 'Límite de los recibos inválido (0.5 a 50).' };
  if (d.uva_por_oro !== undefined && !(Number(d.uva_por_oro) >= 1 && Number(d.uva_por_oro) <= 20)) return { ok: false, error: 'Quintales uva por quintal oro: escribe un número de 1 a 20.' };
  if (d.aviso_cuadre !== undefined && !(Number(d.aviso_cuadre) >= 0 && Number(d.aviso_cuadre) <= 50 && String(d.aviso_cuadre) !== '')) return { ok: false, error: 'Aviso del cuadre inválido (0 a 50).' };
  if (d.hora_reporte && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora_reporte)) return { ok: false, error: 'Hora inválida (usa formato 16:00).' };
  if (d.libras_max && !(Number(d.libras_max) > 0)) return { ok: false, error: 'Máximo de libras inválido.' };
  var sh = hoja('Config');
  var filas = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
  Object.keys(d).forEach(function (k) {
    if (!permitidas[k]) return;
    var i = filas.map(function (f) { return f[0]; }).indexOf(k);
    if (i >= 0) sh.getRange(i + 2, 2).setValue(String(d[k]));
    else sh.appendRow([k, String(d[k]), '']);
  });
  bitacora(user.usuario, 'Configuración', JSON.stringify(d));
  return { ok: true, config: leerConfig() };
}

function apiNuevaTarifa(user, d) {
  var t = Number(d && d.tarifa);
  if (!(t > 0 && t < 10)) return { ok: false, error: 'Tarifa inválida.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.desde || ''))) return { ok: false, error: 'Fecha inválida.' };
  hoja('Tarifas').appendRow([parseFecha(d.desde), t, user.nombre, new Date()]);
  bitacora(user.usuario, 'Nueva tarifa', '$' + t + ' desde ' + d.desde);
  return { ok: true, tarifa: tarifaPara(new Date()) };
}

// ── Reporte del día y despacho en transportes ──
function apiDespacho(user, d) {
  var fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || '')) ? d.fecha : Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var regs = registrosNetos().filter(function (g) { return g.fecha === fecha; });
  var total = 0, porZona = {}, porPesador = {}, cort = {};
  regs.forEach(function (g) {
    total += g.libras; cort[g.cortadorId] = 1;
    porZona[g.zona] = (porZona[g.zona] || 0) + g.libras;
    porPesador[g.usuario] = (porPesador[g.usuario] || 0) + g.libras;
  });
  total = r1(total);
  var abiertos = filasDe('Pesajes', 9).filter(function (f) { return fmt(f[1]) === fecha && f[8] === 'Abierto'; })
    .map(function (f) { return f[4] + ' (' + String(f[5]).split(' · ')[0] + ') en ' + f[3]; });
  var sh = hoja('Despachos');
  var act = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 17).getValues()
    .map(function (f, k) { f.fila = k + 2; return f; }).filter(function (f) { return fmt(f[1]) === fecha && f[12] === 'Activo'; }) : [];
  var ids = {}; act.forEach(function (f) { if (!ids[f[0]]) ids[f[0]] = { real: Number(f[2]), env: Number(f[5]), firma: f[16] }; });
  var prev = Object.keys(ids).map(function (k) { return ids[k]; });
  var previo = prev.length ? { pesoReal: r1(prev.reduce(function (a, x) { return a + x.real; }, 0)),
    enviado: prev.reduce(function (a, x) { return a + x.env; }, 0), reportes: prev.length } : null;
  var base0 = { ok: true, fecha: fecha, total: total, entregas: regs.length, cortadores: Object.keys(cort).length, abiertos: abiertos, previo: previo };
  if (d.soloCalcular) return base0;
  if (abiertos.length) return { ok: false, error: 'Hay pesajes abiertos: ' + abiertos.join('; ') + '. Deben cerrarse antes de enviar.' };

  var tipo = d.taraTipo === 'lb' ? 'lb' : '%';
  var val = Number(d.taraValor || 0);
  if (!(val >= 0)) return { ok: false, error: 'Tara inválida.' };
  var tr = (d.transportes || []).filter(function (t) { return Number(t.libras) > 0; }).map(function (t) {
    return { libras: r1(t.libras), placa: String(t.placa || '').trim().toUpperCase(), licencia: String(t.licencia || '').trim(), destino: String(t.destino || '').trim() };
  });
  if (!tr.length) return { ok: false, error: 'Agrega al menos un transporte.' };
  var firma = JSON.stringify([total, tipo, val, tr]);
  if (prev.some(function (x) { return x.firma === firma; })) return { ok: false, error: 'IDENTICO', mensaje: 'Ese reporte ya fue enviado con los mismos datos.' };
  if (previo && d.modo !== 'diferencia' && d.modo !== 'reemplazar') return { ok: false, error: 'DECISION', previo: previo };
  var base = d.modo === 'diferencia' ? r1(total - previo.pesoReal) : total;
  if (base <= 0) return { ok: false, error: 'No hay libras nuevas desde el reporte anterior.' };
  var taraLb = r1(tipo === '%' ? base * val / 100 : val);
  var enviado = Math.ceil(Math.round((base + taraLb) * 1000) / 1000);
  var suma = r1(tr.reduce(function (s, t) { return s + t.libras; }, 0));
  if (Math.abs(suma - enviado) > 0.5) return { ok: false, error: 'Los transportes suman ' + suma + ' lb y el peso enviado es ' + enviado + ' lb.' };

  if (d.modo === 'reemplazar') act.forEach(function (f) { sh.getRange(f.fila, 13).setValue('Anulado'); });
  var id = 'D' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss');
  var tipoRep = d.modo === 'diferencia' ? 'Diferencia' : (d.modo === 'reemplazar' ? 'Reemplazo' : 'Normal');
  var tTxt = tipo === '%' ? val + '%' : val + ' lb';
  var filas = tr.map(function (t, i) {
    return [id, parseFecha(fecha), base, tTxt, taraLb, enviado, i + 1, t.placa, t.licencia, t.destino, t.libras, tipoRep, 'Activo',
      user.nombre, new Date(), '', firma];
  });
  sh.getRange(sh.getLastRow() + 1, 1, filas.length, filas[0].length).setValues(filas);
  guardarTransportes(tr);

  var cfg = leerConfig();
  var lineas = function (o) { return Object.keys(o).map(function (k) { return '  ' + k + ': ' + r1(o[k]) + ' lb'; }).join('\n') || '  —'; };
  var titulo = { Normal: '', Diferencia: ' · DIFERENCIA', Reemplazo: ' · CORREGIDO (reemplaza al anterior)' }[tipoRep];
  var txt = cfg.finca_nombre + '\nReporte de pesaje · ' + fechaTexto(fecha) + titulo + '\n\n' +
    (tipoRep === 'Diferencia' ? 'Diferencia sobre lo ya reportado (' + previo.pesoReal + ' lb reales)\n' : '') +
    'Peso real: ' + base + ' lb' + (tipoRep === 'Diferencia' ? '' : ' (' + regs.length + ' entregas, ' + base0.cortadores + ' cortadores)') + '\n' +
    'Tara: ' + (tipo === '%' ? val + '% · ' : '') + taraLb + ' lb\n' +
    'PESO ENVIADO: ' + enviado + ' lb\n\nTotal por zona (día completo):\n' + lineas(porZona) + '\n\nPesador:\n' + lineas(porPesador) +
    '\n\nTransportes:\n' + tr.map(function (t, i) {
      return '  ' + (i + 1) + '. ' + t.libras + ' lb' + (t.placa ? ' · Placa ' + t.placa : '') + (t.licencia ? ' · Licencia ' + t.licencia : '') + (t.destino ? ' · ' + t.destino : '');
    }).join('\n') + '\n\nRegistrado por ' + user.nombre;
  var correos = leerUsuarios().filter(function (u) { return u.activo && u.recibeReportes && u.correo; }).map(function (u) { return u.correo; });
  var env = 'No: ningún usuario con correo y "Recibe reportes"';
  if (correos.length) {
    try { MailApp.sendEmail(correos.join(','), 'Reporte de pesaje ' + fechaTexto(fecha) + titulo + ' · ' + cfg.finca_nombre, txt); env = 'Sí, a ' + correos.join(', '); }
    catch (e) { env = 'Error al enviar: ' + e.message; }
  }
  bitacora(user.usuario, 'Reporte del día', id + ' · ' + tipoRep + ' · ' + enviado + ' lb');
  return { ok: true, id: id, texto: txt, enviado: env };
}

function fechasConReporte() {
  var o = {};
  filasDe('Despachos', 13).forEach(function (f) { if (f[12] === 'Activo') o[fmt(f[1])] = true; });
  return o;
}

function marcarReporteModificado(fecha, quien) {
  var sh = hoja('Despachos');
  if (sh.getLastRow() < 2) return;
  sh.getRange(2, 1, sh.getLastRow() - 1, 13).getValues().forEach(function (f, k) {
    if (fmt(f[1]) === fecha && f[12] === 'Activo') sh.getRange(k + 2, 16).setValue('Modificado: pesada eliminada por ' + quien);
  });
}

function fechaTexto(fecha) {
  var dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var t = String(fecha).split('-');
  return dias[parseFecha(fecha).getDay()] + ' ' + t[2] + '-' + t[1] + '-' + t[0];
}

// ── Pesajes, cortadores desde la app, zonas, destinos y transportes ──
function registrarPesaje(user, r) {
  var sh = hoja('Pesajes');
  var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (f) { return f[0]; }) : [];
  var k = ids.indexOf(r.pesajeId);
  if (r.tipo === 'PESAJE_ABRE') {
    if (k < 0) sh.appendRow([r.pesajeId, parseFecha(r.fecha), r.zonaId, r.zonaNombre, user.nombre, String(r.dispositivo || ''), r.hora, '', 'Abierto', r.adicional ? 'Sí · ' + user.nombre + ' · ' + r.adicional : '']);
  } else if (k >= 0) {
    sh.getRange(k + 2, 8, 1, 2).setValues([[r.hora, r.anulado ? 'Anulado' : 'Cerrado']]);
  } else {
    sh.appendRow([r.pesajeId, parseFecha(r.fecha), r.zonaId, r.zonaNombre, user.nombre, String(r.dispositivo || ''), '', r.hora, r.anulado ? 'Anulado' : 'Cerrado']);
  }
  if (r.motivo) bitacora(user.usuario, r.anulado ? 'Pesaje anulado' : 'Pesaje atrasado', r.zonaNombre + ' · ' + r.fecha + ' · ' + r.motivo);
}

function crearCortadorDesdeApp(user, r) {
  var estado = user.permisos.indexOf('cortadores') >= 0 ? 'Aprobado' : 'Pendiente';
  hoja('Cortadores').appendRow([r.cortadorId, String(r.cortadorNombre || '').trim(), String(r.telefono || ''), r.zonaId || '', 'Sí', '',
    new Date(), String(r.dui || ''), estado, user.nombre]);
  borrarCache();
  bitacora(user.usuario, 'Cortador desde la app', r.cortadorId + ' ' + r.cortadorNombre + ' (' + estado + ')');
  return { id: r.cortadorId, nombre: r.cortadorNombre };
}

function apiAprobarCortador(user, d) {
  var sh = hoja('Cortadores');
  var ids = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues().map(function (f) { return f[0]; });
  var k = ids.indexOf(d.id);
  if (k < 0) return { ok: false, error: 'Cortador no encontrado.' };
  sh.getRange(k + 2, 9).setValue('Aprobado');
  bitacora(user.usuario, 'Aprobar cortador', d.id);
  return { ok: true };
}

function apiEliminarZona(user, d) {
  if (hashPin(String(d.pin || ''), user.sal) !== user.hash) return { ok: false, error: 'Clave incorrecta.' };
  var sh = hoja('Zonas');
  var filas = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 5).getValues();
  var k = filas.map(function (f) { return f[0]; }).indexOf(d.id);
  if (k < 0) return { ok: false, error: 'Zona no encontrada.' };
  if (filas[k][4] === 'Sí') return { ok: false, error: 'No se puede eliminar la zona principal. Marca otra como principal primero.' };
  sh.getRange(k + 2, 4).setValue('No');
  sh.getRange(k + 2, 7).setValue('Sí');
  bitacora(user.usuario, 'Eliminar zona', d.id + ' ' + filas[k][1]);
  return { ok: true };
}

function leerDestinos() {
  return filasDe('Destinos', 5).filter(function (f) { return f[0]; }).map(function (f) {
    return { id: f[0], nombre: f[1], tipo: f[2], contacto: String(f[3] || ''), activo: f[4] !== 'No' };
  });
}

function apiGuardarDestino(user, d) {
  if (!String(d.nombre || '').trim()) return { ok: false, error: 'El nombre es obligatorio.' };
  var sh = hoja('Destinos');
  var fila = [String(d.nombre).trim(), d.tipo === 'Cliente' ? 'Cliente' : 'Beneficio', String(d.contacto || '').trim(), d.activo === false ? 'No' : 'Sí'];
  var ids = leerDestinos().map(function (x) { return x.id; });
  if (d.id) {
    var k = ids.indexOf(d.id);
    if (k < 0) return { ok: false, error: 'Destino no encontrado.' };
    sh.getRange(k + 2, 2, 1, 4).setValues([fila]);
  } else sh.appendRow([siguienteId(ids, 'B', 2)].concat(fila));
  bitacora(user.usuario, 'Guardar destino', fila[0]);
  return { ok: true };
}

function leerTransportes() {
  return filasDe('Transportes', 2).filter(function (f) { return f[0]; }).map(function (f) { return { placa: String(f[0]), licencia: String(f[1] || '') }; });
}

function guardarTransportes(tr) {
  var sh = hoja('Transportes');
  var placas = leerTransportes().map(function (t) { return t.placa; });
  tr.forEach(function (t) {
    if (!t.placa) return;
    var k = placas.indexOf(t.placa);
    if (k < 0) { sh.appendRow([t.placa, t.licencia, new Date()]); placas.push(t.placa); }
    else sh.getRange(k + 2, 2, 1, 2).setValues([[t.licencia || sh.getRange(k + 2, 2).getValue(), new Date()]]);
  });
}

function huella(txt) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, txt, Utilities.Charset.UTF_8)); }

function catalogo(user) {
  var c = conLectura(catalogoBase);
  c.user = publicoUsuario(user);
  return c;
}

/** Sirve la copia guardada si no hubo cambios, o si tiene menos de 5 minutos. */
function catalogoBase(renovar) {
  var cache = CacheService.getScriptCache(), p = PropertiesService.getScriptProperties(), rd = p.getProperty('rev_datos') || '0';
  var raw = renovar ? null : cache.get('catalogo'), g = raw ? JSON.parse(raw) : null, c;
  if (g && g.c && (g.rd === rd || Date.now() - g.t < 300000)) c = g.c;
  else {
    c = { zonas: leerZonas(), cortadores: leerCortadores(), config: leerConfig(), tarifa: tarifaPara(new Date()),
      destinos: leerDestinos(), transportes: leerTransportes(), reportes: Object.keys(fechasConReporte()), pesajesRep: Object.keys(pesajesConReporte()),
      pesajesAdmin: filasDe('Pesajes', 9).filter(function (f) { return f[8] === 'Anulado' || f[8] === 'Cerrado sin reporte'; }).map(function (f) { return f[0]; }).slice(-300),
      repetidos: pesajesRepetidos(), pesajesDia: pesajesVivos().filter(function (p) { return p.fecha >= Utilities.formatDate(new Date(Date.now() - 15 * 864e5), TZ, 'yyyy-MM-dd'); }).map(datosPesaje),
      diasPesados: diasPesados(), recibosPend: recibosPendientes(), leeRecibos: !!PropertiesService.getScriptProperties().getProperty('GEMINI_KEY'),
      periodos: filasDe('Periodos', 4).map(function (f) { return { id: f[0], inicio: fmt(f[1]), cierre: f[2] ? fmt(f[2]) : '', estado: f[3] }; }) };
    var hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');   // las pesadas de hoy no cuentan como cambio del catálogo
    c.rev = huella(JSON.stringify(c, function (k, v) { return k === hoy ? undefined : v; }));
    if ((p.getProperty('rev_datos') || '0') === rd) { try { cache.put('catalogo', JSON.stringify({ t: Date.now(), rd: rd, c: c }), 1200); } catch (e) {} }
  }
  return c;
}

/** Deja listas las consultas más usadas, para que ningún teléfono espere a que se lean las hojas. */
function calentarMemoria() {
  var hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), h = Number(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH').slice(11));
  if (h < 5 || h > 20) return;
  conLectura(function () {
    catalogoBase(true);
    conMemoria('est_' + hoy, function () { return apiEstadoPeriodo({ corte: hoy }); }, true);
    conMemoria('rep_1', function () { return apiDatosReportes(true); }, true);
  });
}

// ── Fase 2: cierre de periodo, planilla y pagos ──
function r2(n) { return Math.round(Number(n || 0) * 100) / 100; }

function sumarDia(txt, n) { var d = parseFecha(txt); d.setDate(d.getDate() + n); return fmt(d); }

function calcularPlanilla(inicio, corte, perId) {
  var tar = leerTarifas(), netos = registrosNetos().filter(function (g) { return perId ? g.periodo === perId : !g.periodo && g.fecha <= corte; });
  var dias = []; for (var f = inicio; f <= corte; f = sumarDia(f, 1)) dias.push(f);
  var porC = {}, porZona = {}, libras = 0, monto = 0, ajuste = 0;
  netos.forEach(function (g) {
    var c = porC[g.cortadorId] = porC[g.cortadorId] || { id: g.cortadorId, nombre: g.cortador, dias: {}, ajuste: 0, libras: 0, monto: 0 };
    if (g.fecha < inicio) { ajuste += g.libras; if (dias.indexOf(g.fecha) < 0) dias.push(g.fecha); }
    c.dias[g.fecha] = (c.dias[g.fecha] || 0) + g.libras;
    var m = g.libras * tarifaDe(tar, g.fecha);
    c.libras += g.libras; c.monto += m; libras += g.libras; monto += m;
    porZona[g.zona] = (porZona[g.zona] || 0) + g.libras;
  });
  dias.sort();
  var filas = Object.keys(porC).map(function (k) { var c = porC[k]; c.libras = r1(c.libras); c.monto = r2(c.monto); return c; })
    .sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre)); });
  return { filas: filas, dias: dias, ids: netos.map(function (g) { return g.id; }), libras: r1(libras),
    monto: r2(filas.reduce(function (a, c) { return a + c.monto; }, 0)), ajuste: r1(ajuste), porZona: porZona };
}

function faltantesPeriodo(inicio, corte, calc) {
  var pes = filasDe('Pesajes', 9);
  var abiertos = pes.filter(function (f) { return f[8] === 'Abierto' && fmt(f[1]) <= corte; })
    .map(function (f) { return f[4] + ' (' + String(f[5]).split(' · ')[0] + ') · ' + f[3] + ' · ' + fechaTexto(fmt(f[1])); });
  var abiertosDet = pes.filter(function (f) { return f[8] === 'Abierto' && fmt(f[1]) <= corte; }).map(function (f) { return { id: f[0], texto: f[4] + ' (' + String(f[5]).split(' · ')[0] + ') · ' + f[3] + ' · ' + fechaTexto(fmt(f[1])) }; });
  var reps = filasDe('Reportes', 3), conRep = {}, desde = '9999';
  reps.forEach(function (f) { conRep[f[2]] = 1; if (fmt(f[1]) < desde) desde = fmt(f[1]); });
  var sinReporte = reps.length ? pes.filter(function (f) { var x = fmt(f[1]); return f[8] === 'Cerrado' && x >= desde && x >= inicio && x <= corte && !conRep[f[0]]; })
    .map(function (f) { return f[4] + ' · ' + f[3] + ' · ' + fechaTexto(fmt(f[1])); }) : [];
  var enPlanilla = {}; calc.filas.forEach(function (c) { enPlanilla[c.id] = 1; });
  var pendientes = leerCortadores().filter(function (c) { return c.estado === 'Pendiente' && enPlanilla[c.id]; }).map(function (c) { return c.id + ' ' + c.nombre; });
  var repetidos = pesajesRepetidos().filter(function (x) { return x.fecha <= corte; }).map(textoRepetido);
  return { abiertos: abiertos, abiertosDet: abiertosDet, sinReporte: sinReporte, pendientes: pendientes, repetidos: repetidos };
}

function periodosCerrados() {
  var pagados = {}, total = {};
  filasDe('Planilla', 7).forEach(function (f) { total[f[0]] = (total[f[0]] || 0) + 1; if (f[6] === 'Sí') pagados[f[0]] = (pagados[f[0]] || 0) + 1; });
  return filasDe('Periodos', 8).filter(function (f) { return f[3] === 'Cerrado'; }).reverse().slice(0, 12).map(function (f) {
    return { id: f[0], inicio: fmt(f[1]), cierre: fmt(f[2]), libras: Number(f[5] || 0), monto: Number(f[6] || 0), pdf: f[7] || '',
      cortadores: total[f[0]] || 0, pagados: pagados[f[0]] || 0 };
  });
}

function apiEstadoPeriodo(d) {
  var per = periodoAbierto();
  if (!per) return { ok: false, error: 'No hay periodo abierto.' };
  var inicio = fmt(per.inicio), hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var corte = /^\d{4}-\d{2}-\d{2}$/.test(String(d.corte || '')) ? d.corte : hoy;
  if (corte < inicio && hoy < inicio) corte = inicio;   // se cerró hoy y el periodo nuevo empieza mañana: se muestra vacío, con las planillas cerradas
  if (corte < inicio) return { ok: false, error: 'La fecha de corte es anterior al inicio del periodo (' + fechaTexto(inicio) + ').' };
  var calc = calcularPlanilla(inicio, corte);
  return { ok: true, periodo: { id: per.id, inicio: inicio }, corte: corte, faltantes: faltantesPeriodo(inicio, corte, calc),
    resumen: { cortadores: calc.filas.length, libras: calc.libras, monto: calc.monto, ajuste: calc.ajuste }, cerrados: periodosCerrados() };
}

function apiCerrarPeriodo(user, d) {
  if (!d.confirmado) return { ok: false, error: 'Falta confirmar el cierre.' };
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var est = apiEstadoPeriodo(d);
    if (!est.ok) return est;
    if (Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') < est.periodo.inicio) return { ok: false, error: 'El periodo ' + est.periodo.id + ' todavía no empieza: inicia el ' + fechaTexto(est.periodo.inicio) + '.' };
    var fa = est.faltantes;
    if (fa.repetidos.length) return { ok: false, error: 'Hay pesajes que parecen repetidos. Resuélvelos antes de cerrar: ' + fa.repetidos.join('; ') };
    if (fa.abiertos.length || fa.sinReporte.length || fa.pendientes.length) return { ok: false, error: 'Todavía faltan datos. Revisa la lista antes de cerrar.' };
    var per = est.periodo, corte = est.corte, calc = calcularPlanilla(per.inicio, corte);
    if (calc.filas.length) {
      hoja('Planilla').getRange(hoja('Planilla').getLastRow() + 1, 1, calc.filas.length, 8)
        .setValues(calc.filas.map(function (c, i) { return [per.id, i + 1, c.id, c.nombre, c.libras, c.monto, 'No', c.monto]; }));
      var rs = hoja('Registros'), n = rs.getLastRow() - 1;
      var ids = rs.getRange(2, 1, n, 1).getValues(), col = rs.getRange(2, 18, n, 1).getValues(), marca = {};
      calc.ids.forEach(function (x) { marca[x] = 1; });
      ids.forEach(function (f, k) { if (marca[f[0]]) col[k][0] = per.id; });
      rs.getRange(2, 18, n, 1).setValues(col);
    }
    var ps = hoja('Periodos'), pids = ps.getRange(2, 1, ps.getLastRow() - 1, 1).getValues().map(function (f) { return f[0]; });
    var fila = pids.indexOf(per.id) + 2;
    ps.getRange(fila, 3, 1, 5).setValues([[parseFecha(corte), 'Cerrado', user.nombre, calc.libras, calc.monto]]);
    ps.appendRow([siguienteId(pids, 'P', 3), parseFecha(sumarDia(corte, 1)), '', 'Abierto', '', '', '', '']);
    borrarCache();
    var url = '', blob = null;
    try { var pdf = generarPlanillaPDF(per.id, per.inicio, corte, calc); url = pdf.getUrl(); blob = pdf.getBlob(); ps.getRange(fila, 8).setValue(url); }
    catch (e) { bitacora('Sistema', 'Error PDF', e.message); }
    var cfg = leerConfig();
    if (blob) { try { enviarTelegramPdf(blob, captionPlanilla(per.id, per.inicio, corte, calc.filas.length, calc.libras, calc.monto)); } catch (e) { bitacora('Sistema', 'Error Telegram', e.message); } }
    var correos = leerUsuarios().filter(function (u) { return u.activo && u.recibeReportes && u.correo; }).map(function (u) { return u.correo; });
    if (correos.length) {
      try {
        var o = { to: correos.join(','), subject: 'Planilla ' + fechaTexto(per.inicio) + ' al ' + fechaTexto(corte) + ' · ' + cfg.finca_nombre,
          body: 'Planilla cerrada por ' + user.nombre + '\nCortadores: ' + calc.filas.length + '\nLibras: ' + calc.libras + '\nTotal a pagar: $' + calc.monto.toFixed(2) + (url ? '\n\nPDF: ' + url : '') };
        if (blob) o.attachments = [blob];
        MailApp.sendEmail(o);
      } catch (e) { bitacora('Sistema', 'Error correo planilla', e.message); }
    }
    bitacora(user.usuario, 'Cerrar periodo', per.id + ' · ' + per.inicio + ' a ' + corte + ' · $' + calc.monto);
    return { ok: true, periodoId: per.id, pdf: url };
  } finally { lock.releaseLock(); }
}

function carpetaHija(nombre) {
  var padre = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents().next();
  var it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

/** Dibuja la planilla directamente en PDF (sin crear un documento de Google: tarda menos de un segundo). */
function planillaBlob(perId, inicio, corte, calc, avance) {
  var cfg = leerConfig(), tarifa = tarifaDe(leerTarifas(), corte), DIA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'], MAX = 18;   // cortadores por hoja
  var AN = 792, AL = 612, IZQ = 30, ANCHO = 732;
  var limpio = function (t) { return String(t).replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e\xa1-\xff]/g, ''); };
  var A1 = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  var mide = function (t, tam) { t = limpio(t).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); var s = 0; for (var i = 0; i < t.length; i++) s += A1[t.charCodeAt(i) - 32] || 556; return s * tam / 1000; };
  /** Parte el texto en renglones que caben en el ancho. */
  var partir = function (t, tam, ancho, max) {
    var r = [''];
    limpio(t).split(' ').forEach(function (p) { var k = r.length - 1, j = r[k] ? r[k] + ' ' + p : p; if (!r[k] || mide(j, tam) <= ancho) r[k] = j; else r.push(p); });
    if (r.length > max) { r[max - 1] = r.slice(max - 1).join(' '); r.length = max; }
    return r.map(function (x) { if (mide(x, tam) <= ancho) return x; while (x && mide(x + '...', tam) > ancho) x = x.slice(0, -1); return x + '...'; });
  };
  var num = function (v) { return v ? String(r1(v)) : ''; }, hoyP = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var dia = function (v, x) { return num(v) || (!avance || x < hoyP ? '-' : ''); };   // no se presentó ese día
  var out, y, f2 = function (v) { return (Math.round(v * 100) / 100).toString(); };
  var texto = function (t, x, yy, tam, fuente, gris) { t = limpio(t); if (t) out.push('BT ' + (gris || 0) + ' g /' + (fuente || 'F1') + ' ' + tam + ' Tf ' + f2(x) + ' ' + f2(AL - yy) + ' Td (' + t.replace(/([\\()])/g, '\\$1') + ') Tj ET'); };

  var n = calc.filas.length, hojas = Math.max(1, Math.ceil(n / MAX)), base = Math.floor(n / hojas), sobra = n % hojas;
  var alto = Math.min(29, Math.floor(424 / Math.max(1, Math.ceil(n / hojas))));
  var letra = calc.dias.length > 10 ? 7 : 8, nd = calc.dias.length, wd = (ANCHO - 22 - 120 - 42 - 50 - 120) / Math.max(1, nd);
  if (wd > 60) wd = 60;
  var anchos = [22, 120].concat(calc.dias.map(function () { return wd; })).concat([42, 50]); anchos.push(ANCHO - anchos.reduce(function (a, b) { return a + b; }, 0));
  var head = ['N°', 'Nombre'].concat(calc.dias.map(function (x) { return DIA[parseFecha(x).getDay()] + ' ' + x.slice(8) + (x < inicio ? '*' : ''); })).concat(['Libras', 'Monto', 'Firma o huella']);
  var fila = function (celdas, h, tipo) {
    if (tipo === 'titulo') out.push('0.25 g ' + IZQ + ' ' + f2(AL - y - h) + ' ' + ANCHO + ' ' + h + ' re f');
    var x = IZQ;
    celdas.forEach(function (t, c) {
      var r = partir(t, tipo ? letra * 1.08 : letra, anchos[c] - 5, 2), y0 = y + h / 2 + letra * 0.36 - (r.length - 1) * letra * 0.56;
      r.forEach(function (q, i) { texto(q, x + 3, y0 + i * letra * 1.12, letra, tipo ? 'F2' : 'F1', tipo === 'titulo' ? 1 : 0); });
      x += anchos[c];
    });
    y += h;
  };
  var altoTit = head.some(function (t, c) { return partir(t, letra * 1.08, anchos[c] - 5, 2).length > 1; }) ? 22 : 16;
  var tot = ['', 'TOTAL'].concat(calc.dias.map(function (x) { return num(calc.filas.reduce(function (a, c) { return a + (c.dias[x] || 0); }, 0)); })).concat([String(calc.libras), '$' + calc.monto.toFixed(2), '']);
  var gen = Utilities.formatDate(new Date(), TZ, 'dd-MM-yyyy HH:mm'), paginas = [];

  for (var h = 0, i0 = 0; h < hojas; h++) {
    var grupo = calc.filas.slice(i0, i0 + base + (h < sobra ? 1 : 0)), ultima = h === hojas - 1;
    out = []; y = 38;
    texto(cfg.finca_nombre, IZQ, y, 13, 'F2'); y += 12;
    if (avance) { texto('AVANCE DEL PERIODO ABIERTO (sin cerrar) · No válido para pago · Generado ' + gen, IZQ, y, 9, 'F3'); y += 11; }
    texto('Planilla de corte de café · ' + fechaTexto(inicio) + ' al ' + fechaTexto(corte) + ' · Tarifa por libra: $' + tarifa.toFixed(2) + ' · Periodo ' + perId +
      (hojas > 1 ? ' · Hoja ' + (h + 1) + ' de ' + hojas : ''), IZQ, y, 9); y += 5;
    var y1 = y, rayas = [y];
    fila(head, altoTit, 'titulo'); rayas.push(y);
    grupo.forEach(function (c, i) {
      fila([String(i0 + i + 1), c.nombre].concat(calc.dias.map(function (x) { return dia(c.dias[x], x); })).concat([String(c.libras), '$' + c.monto.toFixed(2), '']), alto); rayas.push(y);
    });
    if (ultima) { fila(tot, 16, 'total'); rayas.push(y); }
    out.push('0 G 0.6 w'); rayas.forEach(function (r) { out.push(IZQ + ' ' + f2(AL - r) + ' m ' + (IZQ + ANCHO) + ' ' + f2(AL - r) + ' l S'); });
    var xv = IZQ; [0].concat(anchos).forEach(function (w) { xv += w; out.push(f2(xv) + ' ' + f2(AL - y1) + ' m ' + f2(xv) + ' ' + f2(AL - y) + ' l S'); });
    y += 33; texto('Pagado por: ______________________________          Revisado por: ______________________________', IZQ, y, 9); y += 15;
    if (ultima) {
      partir('Libras por zona: ' + Object.keys(calc.porZona).map(function (z) { return z + ' ' + r1(calc.porZona[z]); }).join(' · '), 8, ANCHO, 2).forEach(function (r) { texto(r, IZQ, y, 8); y += 10; });
      if (calc.dias.some(function (x) { return x < inicio; })) texto('* Días anteriores al inicio del periodo: pesadas ingresadas con fecha atrasada que se pagan en esta planilla.', IZQ, y, 8);
    } else texto('Continúa en la hoja ' + (h + 2) + '. El total y los comentarios van en la última hoja.', IZQ, y, 8);
    paginas.push(out.join('\n')); i0 += grupo.length;
  }

  var objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Count ' + hojas + '/Kids[' + paginas.map(function (_, i) { return (6 + i * 2) + ' 0 R'; }).join(' ') + ']>>'];
  ['Helvetica', 'Helvetica-Bold', 'Helvetica-BoldOblique'].forEach(function (f) { objs.push('<</Type/Font/Subtype/Type1/BaseFont/' + f + '/Encoding/WinAnsiEncoding>>'); });
  paginas.forEach(function (p, i) {
    objs.push('<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + AN + ' ' + AL + ']/Resources<</Font<</F1 3 0 R/F2 4 0 R/F3 5 0 R>>>>/Contents ' + (7 + i * 2) + ' 0 R>>');
    objs.push('<</Length ' + p.length + '>>stream\n' + p + '\nendstream');
  });
  var pdf = '%PDF-1.4\n', pos = [];
  objs.forEach(function (o, i) { pos.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  var ref = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + pos.map(function (p) { return ('000000000' + p).slice(-10) + ' 00000 n \n'; }).join('') +
    'trailer<</Size ' + (objs.length + 1) + '/Root 1 0 R>>\nstartxref\n' + ref + '\n%%EOF';
  return Utilities.newBlob('').setDataFromString(pdf, 'ISO-8859-1').setContentType('application/pdf').setName((avance ? 'Avance_' : 'Planilla_') + inicio + '_al_' + corte + '.pdf');
}

function generarPlanillaPDF(perId, inicio, corte, calc, avance) {
  return carpetaHija('Planillas PDF').createFile(planillaBlob(perId, inicio, corte, calc, avance));
}

function d_avance(req) { return !!(req.datos && req.datos.avance); }

/** Devuelve el PDF en base64 para descargarlo desde la app (sin pedir cuenta de Google). */
function pdfCerrada(per) {
  try {
    var i = fmt(per[1]), c = fmt(per[2]);
    var calc = conLectura(function () { return calcularPlanilla(i, c, per[0]); });
    if (calc.filas.length && calc.libras === Number(per[5]) && calc.monto === Number(per[6])) return planillaBlob(per[0], i, c, calc);
  } catch (e) { bitacora('Sistema', 'Error PDF', e.message); }
  return null;   // si algo no coincide, se entrega el archivo guardado al cerrar
}

function apiPdfDatos(d) {
  var blob, nombre;
  if (d.avance) {
    var pa = periodoAbierto(); if (!pa) return { ok: false, error: 'No hay periodo abierto.' };
    var ini = fmt(pa.inicio), hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var corte = /^\d{4}-\d{2}-\d{2}$/.test(String(d.corte || '')) && d.corte >= ini ? d.corte : hoy < ini ? ini : hoy;
    blob = conLectura(function () { return planillaBlob(pa.id, ini, corte, calcularPlanilla(ini, corte), true); });   // el avance no se guarda en Drive
  } else {
    var per = filasDe('Periodos', 8).filter(function (f) { return f[0] === d.periodoId; })[0];
    if (!per) return { ok: false, error: 'Periodo no encontrado.' };
    if (per[3] === 'Cerrado') blob = pdfCerrada(per);
    var url = per[7];
    if (!blob && !url) { var g = apiPdfPlanilla(d); if (!g.ok) return g; url = g.url; }
    if (!blob) blob = DriveApp.getFileById(String(url).match(/\/d\/([^\/]+)/)[1]).getBlob();
  }
  nombre = blob.getName() || 'Planilla.pdf';
  return { ok: true, nombre: nombre, datos: Utilities.base64Encode(blob.getBytes()) };
}

function apiPdfPlanilla(d) {
  if (d.avance) {
    var per = periodoAbierto(); if (!per) return { ok: false, error: 'No hay periodo abierto.' };
    var ini = fmt(per.inicio), hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var corte = /^\d{4}-\d{2}-\d{2}$/.test(String(d.corte || '')) && d.corte >= ini ? d.corte : hoy < ini ? ini : hoy;
    return { ok: true, url: generarPlanillaPDF(per.id, ini, corte, calcularPlanilla(ini, corte), true).getUrl() };
  }
  var ps = hoja('Periodos'), filas = ps.getRange(2, 1, ps.getLastRow() - 1, 8).getValues();
  for (var k = 0; k < filas.length; k++) {
    var f = filas[k];
    if (f[0] !== d.periodoId) continue;
    if (f[3] !== 'Cerrado') return { ok: false, error: 'El periodo no está cerrado.' };
    var i = fmt(f[1]), c = fmt(f[2]);
    var url = generarPlanillaPDF(f[0], i, c, calcularPlanilla(i, c, f[0])).getUrl();
    ps.getRange(k + 2, 8).setValue(url);
    return { ok: true, url: url };
  }
  return { ok: false, error: 'Periodo no encontrado.' };
}

function apiPlanilla(d) {
  var per = filasDe('Periodos', 8).filter(function (f) { return f[0] === d.periodoId; })[0];
  if (!per) return { ok: false, error: 'Periodo no encontrado.' };
  var fechas = {};
  filasDe('Pagos', 7).forEach(function (f) { if (f[1] === d.periodoId) fechas[f[2]] = { fecha: fmt(f[5]), por: f[6] }; });
  var filas = filasDe('Planilla', 8).filter(function (f) { return f[0] === d.periodoId; }).map(function (f) {
    return { n: f[1], cortadorId: f[2], nombre: f[3], libras: Number(f[4]), monto: Number(f[5]), pagado: f[6] === 'Sí', pago: fechas[f[2]] || null };
  });
  return { ok: true, periodo: { id: per[0], inicio: fmt(per[1]), cierre: fmt(per[2]), pdf: per[7] || '' }, filas: filas };
}

function guardarPago(user, r) {
  var sh = hoja('Planilla');
  if (sh.getLastRow() < 2) return;
  var filas = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
  for (var k = 0; k < filas.length; k++) {
    if (filas[k][0] === r.periodoId && filas[k][2] === r.cortadorId) {
      if (filas[k][6] === 'Sí') return;
      sh.getRange(k + 2, 7, 1, 2).setValues([['Sí', 0]]);
      hoja('Pagos').appendRow([r.id, r.periodoId, r.cortadorId, filas[k][3], Number(filas[k][5]), new Date(r.creado || new Date()), user.nombre, '']);
      bitacora(user.usuario, 'Pago', r.periodoId + ' · ' + filas[k][3] + ' · $' + filas[k][5]);
      filas[k][6] = 'Sí';
      var delPer = filas.filter(function (f) { return f[0] === r.periodoId; });
      var pp = PropertiesService.getScriptProperties();
      if (delPer.every(function (f) { return f[6] === 'Sí'; }) && !pp.getProperty('pagada_' + r.periodoId)) {
        var tot = delPer.reduce(function (a, f) { return a + Number(f[5]); }, 0);
        try { enviarTelegram('✅ <b>¡Ya se les pagó a todos!</b>\nSe entregaron ' + dinero(tot) + ' a ' + plural(delPer.length, 'cortador', 'cortadores') + '.\nPlanilla ' + r.periodoId); pp.setProperty('pagada_' + r.periodoId, '1'); }
        catch (e) { bitacora('Sistema', 'Error Telegram', e.message); }
      }
      return;
    }
  }
}

// ── Telegram ──
function htmlT(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function numT(n) { return Number(r1(n)).toLocaleString('en-US'); }

// ── Reporte del día para Telegram: palabras sencillas, en imagen y con texto de respaldo ──
function fechaSencilla(fecha, conDia) {
  var m = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var t = String(fecha).split('-'), txt = Number(t[2]) + ' de ' + m[Number(t[1]) - 1];
  if (!conDia) return txt;
  var d = fechaTexto(fecha).split(' ')[0]; return d.charAt(0).toUpperCase() + d.slice(1) + ' ' + txt;
}
function dinero(n) { var p = Number(n || 0).toFixed(2).split('.'); return '$' + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + p[1]; }
function plural(n, uno, varios) { return numT(n) + ' ' + (Number(n) === 1 ? uno : varios); }

function datosReporteDia(fecha, reps, actualizado) {
  var netos = registrosNetos(), tar = leerTarifas(), libras = 0, pagoHoy = 0, gente = {}, zonas = {}, porDia = {};
  netos.forEach(function (g) {
    porDia[g.fecha] = (porDia[g.fecha] || 0) + g.libras;
    if (g.fecha !== fecha) return;
    libras += g.libras; pagoHoy += g.libras * tarifaDe(tar, g.fecha); gente[g.cortadorId] = 1; zonas[g.zona] = (zonas[g.zona] || 0) + g.libras;
  });
  var orden = leerZonas().map(function (z) { return z.nombre; });
  var lista = Object.keys(zonas).map(function (z) { return { nombre: z, libras: r1(zonas[z]), color: orden.indexOf(z) }; }).sort(function (a, b) { return b.libras - a.libras; });
  if (lista.length > 5) lista = lista.slice(0, 4).concat({ nombre: 'Otras zonas', color: -1, libras: r1(lista.slice(4).reduce(function (a, z) { return a + z.libras; }, 0)) });
  var per = periodoAbierto(), temp = acumuladoTalonarios(), ayer = porDia[sumarDia(fecha, -1)];
  return { fecha: fecha, hoy: fecha === Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), finca: leerConfig().finca_nombre, actualizado: !!actualizado, libras: r1(libras), oro: r2(libras / 100 / uvaPorOro()), ayer: ayer ? r1(ayer) : null,
    personas: Object.keys(gente).length, enviado: r1(reps.reduce(function (a, f) { return a + Number(f[11]); }, 0)), viajes: listaViajes().filter(function (v) { return fmt(v.rep[1]) === fecha && Number(v.rep[11]) > 0; }).length, zonas: lista, pagoHoy: r2(pagoHoy),
    pendiente: per ? calcularPlanilla(fmt(per.inicio), fecha).monto : null,
    venta: r1(temp[DESTINO_VENTA] || 0), maquila: r1(temp[DESTINO_MAQUILA] || 0) };
}

function comparaAyer(d) {
  if (d.ayer === null) return '';
  var dif = r1(d.libras - d.ayer);
  var ayer = d.hoy ? 'ayer' : 'el día anterior';
  return dif === 0 ? 'Lo mismo que ' + ayer : (dif > 0 ? '▲ ' : '▼ ') + plural(Math.abs(dif), 'libra', 'libras') + (dif > 0 ? ' más' : ' menos') + ' que ' + ayer;
}

function textoReporteDia(d) {
  var t = '☕ <b>' + htmlT(d.finca) + '</b>\n📅 ' + fechaSencilla(d.fecha, true) + (d.actualizado ? ' (corregido)' : '') +
    '\n\n<b>' + (d.hoy ? 'Hoy cortamos ' : 'Ese día cortamos ') + plural(d.libras, 'libra', 'libras') + ' de café</b>\nSon ' + plural(d.libras / 100, 'quintal', 'quintales') + ' uva, que dan ' + d.oro + ' quintales oro.' + (comparaAyer(d) ? '\n' + comparaAyer(d) : '') +
    '\n\n👥 <b>Personas que pesaron' + (d.hoy ? ' hoy' : '') + ':</b> ' + numT(d.personas) + '\n🚚 <b>Café enviado' + (d.hoy ? ' hoy' : '') + ':</b> ' + plural(d.enviado, 'libra', 'libras') + (d.viajes > 1 ? ' en ' + d.viajes + ' viajes' : '') + ', ya con la tara' +
    '\n\n📍 <b>Libras cortadas en cada zona</b>\n' + d.zonas.map(function (z) { return htmlT(z.nombre) + ': ' + plural(z.libras, 'libra', 'libras'); }).join('\n') +
    '\n\n💵 <b>Pago a los cortadores</b>\nPor lo de ' + (d.hoy ? 'hoy' : 'ese día') + ': ' + dinero(d.pagoHoy) + (d.pendiente === null ? '' : '\nTotal pendiente de esta planilla: ' + dinero(d.pendiente));
  if (d.venta + d.maquila > 0) t += '\n\n🏆 <b>Café entregado en toda la temporada</b>\nPara vender: ' + plural(d.venta, 'libra', 'libras') + '\nPara maquila: ' + plural(d.maquila, 'libra', 'libras') + '\n<b>Total: ' + plural(d.venta + d.maquila, 'libra', 'libras') + '</b>';
  return t;
}

/** Manda la imagen con una línea de texto. Si la imagen falla, manda el mensaje completo en texto. */
function enviarReporteDia(d) {
  var img = null;
  try { img = imagenReporteDia(d); } catch (e) { bitacora('Sistema', 'Error imagen del reporte', e.message); }
  if (img) {
    try {
      return tgPost('sendPhoto', { photo: img, parse_mode: 'HTML', caption: '☕ <b>' + fechaSencilla(d.fecha, true) + (d.actualizado ? ' (corregido)' : '') + '</b>\n' + (d.hoy ? 'Hoy cortamos ' : 'Ese día cortamos ') + plural(d.libras, 'libra', 'libras') +
        '. Hay que pagar ' + dinero(d.pagoHoy) + ' por lo de ' + (d.hoy ? 'hoy.' : 'ese día.') });
    } catch (e) { bitacora('Sistema', 'Error imagen del reporte', e.message); }
  }
  return enviarTelegram(textoReporteDia(d));
}

// Medidas del diseño en pixeles (1080 × 1550). La diapositiva puede tener otro tamaño: se escala.
var IMG_ANCHO = 1080, IMG_ALTO = 1550;
var IMG_FONDO = 'https://raw.githubusercontent.com/ernestovicente800-spec/corte-cafe/main/reporte-fondo.jpg';
var COLOR_ZONA = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#8a5a3c'];

/** Ejecutar una vez desde el editor: crea la diapositiva y pide el permiso de Google. Después hay que ponerle tamaño vertical. */
function prepararImagenReporte() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('SLIDE_REPORTE'), pres = null;
  if (id) { try { pres = SlidesApp.openById(id); } catch (e) {} }
  if (!pres) { pres = SlidesApp.create('Reporte del día (plantilla, no borrar)'); p.setProperty('SLIDE_REPORTE', pres.getId()); }
  var ok = pres.getPageHeight() > pres.getPageWidth();
  Logger.log((ok ? 'LISTO. ' : 'FALTA: Archivo → Configuración de página → Personalizado → 1080 x 1550 pixeles. ') + pres.getUrl());
}

/** Ejecutar desde el editor para ver la imagen con el último día reportado. No manda nada a Telegram: la guarda en Drive. */
function probarImagenReporte() {
  var reps = filasDe('Reportes', 18).filter(function (f) { return f[14] !== 'Anulado'; }), fecha = reps.map(function (f) { return fmt(f[1]); }).sort().pop();
  var img = imagenReporteDia(datosReporteDia(fecha, reps.filter(function (f) { return fmt(f[1]) === fecha; }), false));
  Logger.log(img ? DriveApp.createFile(img).getUrl() : 'La diapositiva no está preparada: ejecuta prepararImagenReporte.');
}

function imagenReporteDia(d) {
  var id = PropertiesService.getScriptProperties().getProperty('SLIDE_REPORTE'); if (!id) return null;
  var pres = SlidesApp.openById(id), W = pres.getPageWidth(), H = pres.getPageHeight();
  if (H <= W) return null;   // todavía sin tamaño vertical
  var k = W / IMG_ANCHO, hoja1 = pres.getSlides()[0];
  hoja1.getPageElements().forEach(function (e) { e.remove(); });
  hoja1.insertImage(UrlFetchApp.fetch(IMG_FONDO).getBlob(), 0, 0, W, H);
  // y = línea base del texto en el diseño; tam en pixeles
  var texto = function (txt, x, y, tam, op) {
    op = op || {};
    var alto = tam * 1.7, c = hoja1.insertTextBox(txt, (x - 10) * k, (y - 5 - tam * (op.fuente ? 0.968 : 1.05)) * k, (op.ancho || 900) * k, alto * k), tr = c.getText();
    c.setContentAlignment(SlidesApp.ContentAlignment.TOP);
    tr.getParagraphStyle().setSpaceAbove(0).setSpaceBelow(0).setLineSpacing(100);
    tr.getTextStyle().setFontFamilyAndWeight(op.fuente || 'Poppins', op.peso || 400).setFontSize(Math.max(1, Math.round(tam * k * 10) / 10)).setForegroundColor(op.color || '#2a201a');
    return c;
  };
  var B = '#ffffff', G = '#5f5146', N = { fuente: 'Montserrat', peso: 800 };
  var numero = function (txt, x, y, tam, extra) { var o = { fuente: N.fuente, peso: N.peso }; Object.keys(extra || {}).forEach(function (q) { o[q] = extra[q]; }); return texto(txt, x, y, tam, o); };
  texto(d.finca, 60, 82, 34, { peso: 600, color: B });
  texto(fechaSencilla(d.fecha, true) + (d.actualizado ? ' (corregido)' : ''), 60, 126, 29, { color: B });
  texto(d.hoy ? 'Hoy cortamos' : 'Ese día cortamos', 60, 199, 36, { peso: 500, color: B });
  var lib = numT(d.libras), corto = lib.length > 7;
  numero(lib, 60, 323, corto ? 100 : 122, { color: B });
  numero(Number(d.libras) === 1 ? 'libra de café' : 'libras de café', 60 + anchoNumero(lib, corto ? 100 : 122) + 14, 323, 50, { color: B, peso: 700, ancho: 520 });
  texto(plural(d.libras / 100, 'quintal', 'quintales') + ' uva  =  ' + d.oro + ' quintales oro', 60, 373, 31, { peso: 600, color: B, ancho: 980 });
  if (comparaAyer(d)) texto(comparaAyer(d), 60, 413, 27, { peso: 500, color: B, ancho: 980 });
  texto('Personas que pesaron' + (d.hoy ? ' hoy' : ''), 76, 491, 30, { peso: 600, color: '#5a4033', ancho: 450 });
  texto('Café enviado' + (d.hoy ? ' hoy' : ''), 584, 491, 30, { peso: 600, color: '#5a4033', ancho: 450 });
  numero(numT(d.personas), 76, 568, 66, { ancho: 430 }); texto(Number(d.personas) === 1 ? 'cortador' : 'cortadores', 76, 612, 27, { color: G, ancho: 430 });
  numero(numT(d.enviado), 584, 568, 66, { ancho: 430 }); texto(d.viajes > 1 ? 'libras en ' + d.viajes + ' viajes, con la tara' : 'libras, ya con la tara', 584, 612, 27, { color: G, ancho: 430 });
  var max = Math.max.apply(null, d.zonas.map(function (z) { return z.libras; }).concat(1)), paso = Math.min(70, 250 / Math.max(d.zonas.length, 1));
  d.zonas.forEach(function (z, i) {
    var cy = 751 + (250 - paso * d.zonas.length) / 2 + paso * (i + 0.5), an = Math.max(6, z.libras / max * 440);
    var nom = z.nombre.length > 17 ? z.nombre.slice(0, 16) + '…' : z.nombre;
    texto(nom, 76, cy + 10, 27, { ancho: 290 });
    var b = hoja1.insertShape(SlidesApp.ShapeType.RECTANGLE, 350 * k, (cy - 14) * k, an * k, 28 * k);
    b.getFill().setSolidFill(z.color < 0 ? '#8d8178' : COLOR_ZONA[z.color % COLOR_ZONA.length]); b.getBorder().setTransparent();
    texto(plural(z.libras, 'libra', 'libras'), 350 + an + 14, cy + 10, 27, { peso: 600, ancho: 260 });
  });
  numero(dinero(d.pagoHoy), 76, 1176, 46, { ancho: 300 }); texto(d.hoy ? 'por lo de hoy' : 'por lo de ese día', 76, 1217, 26, { color: G, ancho: 300 });
  if (d.pendiente !== null) { numero(dinero(d.pendiente), 386, 1176, 46, { ancho: 600 }); texto('total pendiente de esta planilla', 386, 1217, 26, { color: G, ancho: 600 }); }
  [[d.venta, 'libras para vender', 76], [d.maquila, 'libras para maquila', 386], [r1(d.venta + d.maquila), 'libras en total', 695]].forEach(function (x) {
    numero(numT(x[0]), x[2], 1402, 46, { ancho: 310 }); texto(x[1], x[2], 1443, 26, { color: G, ancho: 330 });
  });
  pres.saveAndClose();
  var url = 'https://docs.google.com/presentation/d/' + id + '/export/png?id=' + id + '&pageid=' + hoja1.getObjectId();
  var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }), blob = r.getBlob();
  if (r.getResponseCode() !== 200 || blob.getContentType() !== 'image/png') throw new Error('Slides no entregó la imagen (' + r.getResponseCode() + ')');
  return blob.setName('Reporte_' + d.fecha + '.png');
}

/** Ancho aproximado de un número en Montserrat ExtraBold. */
function anchoNumero(txt, tam) {
  return String(txt).split('').reduce(function (a, c) { return a + (c === ',' || c === '.' ? 0.31 : c === '1' ? 0.43 : 0.67); }, 0) * tam;
}

function enviarTelegram(texto) {
  return tgPost('sendMessage', { text: texto, parse_mode: 'HTML' });
}

/** Envía a Telegram; si el grupo pasó a supergrupo, guarda la nueva dirección y reintenta. */
function tgPost(metodo, payload) {
  var p = PropertiesService.getScriptProperties(), tok = p.getProperty('TELEGRAM_TOKEN'), chat = p.getProperty('TELEGRAM_CHAT');
  if (!tok || !chat) return false;
  var url = 'https://api.telegram.org/bot' + tok + '/' + metodo, opt = { method: 'post', payload: payload, muteHttpExceptions: true };
  payload.chat_id = chat;
  var r = UrlFetchApp.fetch(url, opt);
  if (r.getResponseCode() === 400) {
    var nuevo = null; try { nuevo = JSON.parse(r.getContentText()).parameters.migrate_to_chat_id; } catch (e) {}
    if (nuevo) { p.setProperty('TELEGRAM_CHAT', String(nuevo)); payload.chat_id = String(nuevo); r = UrlFetchApp.fetch(url, opt); }
  }
  if (r.getResponseCode() !== 200) throw new Error('Telegram ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return true;
}

function captionPlanilla(id, ini, fin, n, libras, monto) {
  return '🧾 <b>Ya está lista la planilla ' + id + '</b>\nDel ' + fechaSencilla(ini) + ' al ' + fechaSencilla(fin) + '\n\nSe cortaron ' + plural(libras, 'libra', 'libras') + ' de café.\nHay que pagar <b>' + dinero(monto) + '</b> a ' + plural(n, 'cortador', 'cortadores') + '.';
}

function enviarTelegramPdf(blob, caption) {
  return tgPost('sendDocument', { caption: caption, parse_mode: 'HTML', document: blob });
}

function apiTelegramPlanilla(d) {
  var per = filasDe('Periodos', 8).filter(function (f) { return f[0] === d.periodoId; })[0];
  if (!per || per[3] !== 'Cerrado') return { ok: false, error: 'La planilla no está cerrada.' };
  var url = per[7], blob = pdfCerrada(per);
  if (!blob && !url) { var g = apiPdfPlanilla(d); if (!g.ok) return g; url = g.url; }
  if (!blob) blob = DriveApp.getFileById(String(url).match(/\/d\/([^\/]+)/)[1]).getBlob();
  if (!enviarTelegram && !blob) return { ok: false, error: 'Sin PDF.' };
  if (!enviarTelegramPdf(blob, captionPlanilla(per[0], fmt(per[1]), fmt(per[2]), filasDe('Planilla', 1).filter(function (f) { return f[0] === per[0]; }).length, Number(per[5]), Number(per[6]))))
    return { ok: false, error: 'Telegram no está vinculado.' };
  return { ok: true };
}

/** Menú: busca el grupo donde está el bot y lo deja vinculado. */
function vincularTelegram() {
  var ui = SpreadsheetApp.getUi(), p = PropertiesService.getScriptProperties(), tok = p.getProperty('TELEGRAM_TOKEN');
  if (!tok) { ui.alert('Falta la clave del bot. Agrega la propiedad TELEGRAM_TOKEN en Apps Script → Configuración del proyecto → Propiedades de la secuencia de comandos.'); return; }
  var r = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/getUpdates', { muteHttpExceptions: true }).getContentText());
  if (!r.ok) { ui.alert('La clave del bot no es válida.'); return; }
  var todos = (r.result || []).map(function (u) { var m = u.message || u.edited_message || u.channel_post || u.my_chat_member || u.chat_member || {}; return m.chat; }).filter(Boolean);
  var grupos = todos.filter(function (c) { return c.type === 'group' || c.type === 'supergroup' || c.type === 'channel'; });
  if (!grupos.length) {
    var bot = (JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/getMe', { muteHttpExceptions: true }).getContentText()).result || {}).username;
    ui.alert('No encontré el grupo. El bot @' + bot + ' recibió ' + (r.result || []).length + ' mensaje(s)' +
      (todos.length ? ', solo de chats tipo: ' + todos.map(function (c) { return c.type; }).join(', ') : '') +
      '.\n\nEn el grupo escribe exactamente: /start@' + bot + '\nLuego vuelve a usar esta opción.');
    return;
  }
  var g = grupos[grupos.length - 1];
  p.setProperty('TELEGRAM_CHAT', String(g.id));
  enviarTelegram('✅ Grupo vinculado. Aquí llegará el reporte del día de <b>' + htmlT(leerConfig().finca_nombre) + '</b>.');
  bitacora('Sistema', 'Telegram vinculado', g.title || g.id);
  ui.alert('Listo: grupo "' + (g.title || g.id) + '" vinculado. Revisa el mensaje de prueba en Telegram.');
}

function borrarCache() { CacheService.getScriptCache().remove('catalogo'); }

// ── Reporte por pesaje (llega desde el teléfono, hecho sin señal) ──
function pesajesConReporte() {
  var o = {};
  filasDe('Reportes', 15).forEach(function (f) { if (f[14] !== 'Anulado') o[f[2]] = true; });
  return o;
}

// ── Viajes: un pesaje puede salir en varios viajes, cada uno con su talonario y su recibo ──
// El viaje 1 es la fila de Reportes; los demás están en la hoja Viajes.
function viajesExtra(todos, reporteId) { return todos.filter(function (v) { return v[1] === reporteId && v[9] !== 'Quitado'; }).sort(function (a, b) { return a[4] - b[4]; }); }

/** Lista de todos los viajes de los reportes vigentes. */
function listaViajes() {
  var ex = filasDe('Viajes', 10), o = [];
  filasDe('Reportes', 19).forEach(function (f, i) {
    if (!f[0] || f[14] === 'Anulado') return;
    var l = viajesExtra(ex, f[0]), total = Math.max(Number(f[18]) || 1, 1 + l.length);
    o.push({ id: f[0], rep: f, n: 1, total: total, llegaron: 1 + l.length, foto: f[12], lectura: f[13], hoja: 'Reportes', fila: i + 2, cFoto: 13, cLect: 14 });
    l.forEach(function (v) { o.push({ id: v[0], rep: f, n: Number(v[4]), total: total, llegaron: 1 + l.length, foto: v[5], lectura: v[6], hoja: 'Viajes', fila: ex.indexOf(v) + 2, cFoto: 6, cLect: 7 }); });
  });
  return o;
}
function viajeDe(id) { return listaViajes().filter(function (v) { return v.id === id; })[0]; }

/** Compara la suma de los talonarios de todos los viajes con el peso enviado, y actualiza talonarios y recibos. */
function compararViajes(reporteId) {
  var l = listaViajes().filter(function (v) { return v.rep[0] === reporteId; }); if (!l.length) return null;
  var tal = filasDe('Talonarios', 25), st = hoja('Talonarios'), env = Number(l[0].rep[11]), total = l[0].total, suma = 0, leidos = 0, filas = {};
  tal.forEach(function (t, i) { filas[t[0]] = { t: t, i: i }; });
  l.forEach(function (v) { var x = filas[v.id]; if (x && Number(x.t[16]) > 0) { suma += Number(x.t[16]); leidos++; } });
  var listo = leidos === total, dif = listo ? r1(suma - env) : '', estado = !listo ? 'Viajes leídos: ' + leidos + ' de ' + total : (Math.abs(dif) > 0.5 ? 'Revisar: diferencia' : 'Coincide') + (total > 1 ? ' (' + total + ' viajes)' : '');
  l.forEach(function (v) {
    var x = filas[v.id], neto = x ? Number(x.t[16]) || 0 : 0;
    if (neto) {
      st.getRange(x.i + 2, 21, 1, 3).setValues([[env, dif, estado]]);
      if (String(v.lectura).indexOf('N° ') === 0) hoja(v.hoja).getRange(v.fila, v.cLect).setValue(resumenLectura(x.t, estado));
    }
    actualizarRecibo(v.id);
  });
  borrarCache(); marcarCambio();   // Recibos y Reportes deben ver el cambio de inmediato
  return { total: total, leidos: leidos, suma: r1(suma), env: env, dif: dif, listo: listo, estado: estado };
}
function resumenLectura(t, estado) { return 'N° ' + (t[3] || '¿?') + ' · neto ' + t[16] + ' lb · ' + (t[19] === DESTINO_MAQUILA ? 'Maquila' : 'Venta') + ' · ' + estado; }

/** Agrega otro viaje a un envío (al hacer el reporte o después, desde Corregir). Devuelve el motivo si no se puede. */
function guardarViaje(user, r, esAdmin) {
  if (filasDe('Viajes', 1).some(function (v) { return v[0] === r.id; })) return '';
  var v = viajeDe(r.reporteId); if (!v || v.hoja !== 'Reportes') return 'No encontré el envío de ese viaje';
  var f = v.rep, dia = diaDe(r.creado);
  if (!esAdmin && !(f[4] === user.nombre && (r.n || (dia && (fmt(f[15]) === dia || fmt(f[1]) === dia))))) return 'Solo un administrador puede agregar ese viaje';
  if (!r.foto) return 'Falta la foto del talonario';
  var n = Number(r.n) || v.total + 1, url = guardarFoto({ foto: r.foto, fecha: fmt(f[1]), zonaNombre: f[3], hora: r.hora }, 'Envio_viaje' + n + '_');
  hoja('Viajes').appendRow([r.id, f[0], f[1], f[3], n, url, 'Pendiente', user.nombre, new Date(), 'Activo']);
  if (n > (Number(f[18]) || 1)) hoja('Reportes').getRange(v.fila, 19).setValue(n);
  compararViajes(f[0]); pedirReporteCorregido(fmt(f[1]));
  bitacora(user.usuario, 'Agregar viaje', fmt(f[1]) + ' · ' + f[3] + ' · viaje ' + n);
  return '';
}

// ── Correcciones ──
function diaDe(x) { var d = new Date(x); return isNaN(d.getTime()) ? '' : fmt(d); }
/** El pesador puede corregir lo que él mismo registró ese día. */
function esSuyaDelDia(user, usuarioId, creado, creadoCorreccion) { var d = diaDe(creadoCorreccion); return usuarioId === user.id && d !== '' && diaDe(creado) === d; }

/** Vuelve a calcular el reporte de un pesaje después de corregir sus pesadas o su tara. */
function recalcularEnvio(pesajeId, quien, tara) {
  var sh = hoja('Reportes'), k = -1, f = null;
  filasDe('Reportes', 18).forEach(function (x, i) { if (x[2] === pesajeId && x[14] !== 'Anulado') { k = i; f = x; } });
  if (!f) return;   // el pesaje todavía no tiene reporte: no hay nada que recalcular
  var ps = registrosNetos().filter(function (g) { return g.pesaje === pesajeId; }), gente = {}; ps.forEach(function (g) { gente[g.cortadorId] = 1; });
  var real = r1(ps.reduce(function (a, g) { return a + g.libras; }, 0)), txt = String(tara || f[9] || '0%'); if (typeof f[9] === 'number' && !tara) txt = (f[9] * 100) + '%';
  var v = parseFloat(txt) || 0, env = real > 0 ? Math.ceil(Math.round((real + (/lb/.test(txt) ? v : real * v / 100)) * 1000) / 1000) : 0;
  sh.getRange(k + 2, 7, 1, 6).setValues([[real, ps.length, Object.keys(gente).length, txt, r1(env - real), env]]);
  sh.getRange(k + 2, 17).setValue('Corregido por ' + quien + ' el ' + Utilities.formatDate(new Date(), TZ, 'dd-MM-yyyy HH:mm') + (Number(f[11]) !== env ? ' (antes enviado ' + f[11] + ' lb)' : ''));
  compararViajes(f[0]);
  pedirReporteCorregido(fmt(f[1]));
}

/** Si ese día ya se había reportado, se vuelve a mandar con la palabra (corregido). */
function pedirReporteCorregido(fecha) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('resumen_' + fecha)) p.setProperty('corregido_' + fecha, '1');
  p.setProperty('cola_' + fecha, String(Date.now()));
}

/** Cambia la foto o la tara de un envío ya reportado. Devuelve el motivo si no se puede. */
function corregirEnvio(user, r, esAdmin) {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('hecho_' + r.id)) return '';   // ya se aplicó: el teléfono lo mandó dos veces
  var v = viajeDe(r.reporteId); if (!v) return 'No encontré ese envío';
  var f = v.rep, dia = diaDe(r.creado), nom = v.total > 1 ? ' · viaje ' + v.n : '';
  if (!esAdmin && !(f[4] === user.nombre && dia && (fmt(f[15]) === dia || fmt(f[1]) === dia))) return 'Solo un administrador puede corregir ese envío';
  if (!r.motivo) return 'Falta el motivo de la corrección';
  if (r.tara && (v.hoja !== 'Reportes' || !/^\d+(\.\d+)?( lb|%)$/.test(r.tara))) return 'Tara no válida';
  if (r.quitar && v.hoja !== 'Viajes') return 'El primer viaje no se puede quitar: cambia su foto';
  if (r.foto) {
    var url = guardarFoto({ foto: r.foto, fecha: fmt(f[1]), zonaNombre: f[3], hora: r.hora }, 'Envio_corregido_');
    hoja(v.hoja).getRange(v.fila, v.cFoto, 1, 2).setValues([[url, 'Pendiente']]); p.deleteProperty('ia_' + v.id);
  }
  if (r.quitar) { hoja('Viajes').getRange(v.fila, 10).setValue('Quitado'); hoja('Reportes').getRange(viajeDe(f[0]).fila, 19).setValue(Math.max(1, v.total - 1)); }
  if (r.foto || r.quitar) filasDe('Talonarios', 1).forEach(function (t, i) { if (t[0] === v.id) { hoja('Talonarios').getRange(i + 2, 17).setValue(''); hoja('Talonarios').getRange(i + 2, 22, 1, 2).setValues([['', r.quitar ? 'Viaje quitado' : 'Foto cambiada: se vuelve a leer']]); } });
  recalcularEnvio(f[2], user.nombre, r.tara || '');
  p.setProperty('hecho_' + r.id, '1');
  bitacora(user.usuario, 'Corregir envío', fmt(f[1]) + ' · ' + f[3] + nom + (r.quitar ? ' · viaje quitado (foto: ' + v.foto + ')' : '') + (r.foto ? ' · foto nueva (antes: ' + (v.foto || 'sin foto') + ')' : '') + (r.tara ? ' · tara ' + f[9] + ' a ' + r.tara : '') + ' · ' + r.motivo);
  return '';
}

/** Pesadas y envíos de un día, para la pantalla Corregir. El pesador solo recibe lo suyo registrado hoy. */
function apiDiaCorreccion(user, d) {
  var fecha = String(d.fecha || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: 'Fecha inválida' };
  var esAdmin = user.permisos.indexOf('usuarios') >= 0, hoy = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), filas = filasDe('Registros', 18), an = {}, neto = {};
  filas.forEach(function (f) { if (f[3] === 'ANULACION') an[f[9]] = 1; });
  filasDe('Talonarios', 17).forEach(function (t) { if (Number(t[16]) > 0) neto[t[0]] = Number(t[16]); });
  return { ok: true, fecha: fecha,
    pesadas: filas.filter(function (f) { return f[3] === 'PESADA' && !an[f[0]] && fmt(f[1]) === fecha && (esAdmin || (f[11] === user.id && diaDe(f[14]) === hoy)); }).map(function (f) {
      return { id: f[0], hora: horaHoja(f[2]), cortadorId: f[4], cortadorNombre: f[5], zonaId: f[6], zonaNombre: f[7], libras: Number(f[8]), usuarioId: f[11], usuarioNombre: f[12], creado: String(f[14] instanceof Date ? f[14].toISOString() : f[14]), pesajeId: f[16], periodo: f[17] };
    }),
    envios: listaViajes().filter(function (v) { var f = v.rep; return fmt(f[1]) === fecha && Number(f[6]) > 0 && (esAdmin || (f[4] === user.nombre && (fmt(f[15]) === hoy || fecha === hoy))); }).map(function (v) {
      var f = v.rep;
      return { id: v.id, n: v.n, total: v.total, zona: f[3], real: Number(f[6]), enviado: Number(f[11]), tara: typeof f[9] === 'number' ? r2(f[9] * 100) + '%' : String(f[9] || '0%'), foto: !!v.foto, url: esAdmin ? v.foto : '', lectura: /^(Pendiente|Error)/.test(v.lectura) ? 'todavía no se ha leído' : String(v.lectura || ''), neto: neto[v.id] || 0 };
    }) };
}
function horaHoja(h) { return h instanceof Date ? Utilities.formatDate(h, TZ, 'HH:mm') : String(h || ''); }

function guardarReportePesaje(user, r) {
  var sh = hoja('Reportes');
  if (sh.getLastRow() > 1 && sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().some(function (f) { return f[0] === r.id; })) return;
  var real = r1(registrosNetos().filter(function (g) { return g.pesaje === r.pesajeId; }).reduce(function (a, g) { return a + g.libras; }, 0));
  var obs = Math.abs(real - Number(r.pesoReal)) > 0.05 ? 'El teléfono reportó ' + r.pesoReal + ' lb; en la hoja hay ' + real + ' lb' : '';
  var url = '';
  if (r.foto) { try { url = guardarFoto(r); } catch (e) { obs += (obs ? ' · ' : '') + 'Foto no guardada: ' + e.message; } }
  sh.appendRow([r.id, parseFecha(r.fecha), r.pesajeId, r.zonaNombre, user.nombre, String(r.dispositivo || ''), Number(r.pesoReal),
    Number(r.entregas || 0), Number(r.cortadores || 0), r.taraTipo === 'lb' ? r.taraValor + ' lb' : r.taraValor + '%', Number(r.taraLb),
    Number(r.pesoEnviado), url, url ? 'Pendiente' : '', 'Recibido', new Date(), obs,
    (r.destinos || []).filter(function (x) { return x.nombre && Number(x.lb) > 0; }).map(function (x) { return x.nombre + ': ' + r1(x.lb) + ' lb'; }).join(' · '), Math.max(1, Number(r.viajes) || 1)]);
  borrarCache();
  // Si corrigieron pesadas después de hacer el reporte y la corrección llegó antes, el reporte se recalcula
  var reg = filasDe('Registros', 17), delPesaje = {}; reg.forEach(function (f) { if (f[16] === r.pesajeId) delPesaje[f[0]] = 1; });
  if (reg.some(function (f) { return f[3] === 'ANULACION' && delPesaje[f[9]] && new Date(f[14]) > new Date(r.creado); })) recalcularEnvio(r.pesajeId, user.nombre, '');
  bitacora(user.usuario, 'Reporte de pesaje', r.zonaNombre + ' · ' + r.pesoEnviado + ' lb');
  // El correo y Telegram salen en el siguiente turno del disparador, para no hacer esperar al teléfono
  PropertiesService.getScriptProperties().setProperty('cola_' + r.fecha, String(Date.now()));
}

function guardarFoto(r, prefijo) {
  var padre = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getParents().next();
  var it = padre.getFoldersByName('Envíos');
  var carpeta = it.hasNext() ? it.next() : padre.createFolder('Envíos');
  var blob = Utilities.newBlob(Utilities.base64Decode(String(r.foto).split(',')[1]), 'image/jpeg',
    (prefijo || 'Envio_') + r.fecha + '_' + String(r.zonaNombre || '').replace(/\s+/g, '-') + '_' + String(r.hora || '').replace(':', '') + '.jpg');
  return carpeta.createFile(blob).getUrl();
}

// ── Recibos del beneficio: la app lee la foto, compara y pide autorización si la diferencia es grande ──
// Columnas (desde 0): 0 reporte, 1 fecha, 2 zona, 3 N° recibo, 4 recibidas, 5 enviadas, 6 diferencia, 7 estado, 8 foto, 9 quién, 10 cuándo, 11 observación,
// 12 lectura, 13 envío, 14 fecha del recibo, 15 bruto, 16 tara, 17 neto leído, 18 sacos, 19 recibo analizado, 20 fecha analizada, 21 broca, 22 verde, 23 secos, 24 %, 25 autorizado, 26 avisado, 27 notas
var COL_REC = 32;   // 28: tipo de café (UVA SHG, UVA HG…) · 29: vendido a ('Propio' o vacío = inventario por cobrar) · 30: precio · 31: quién lo decidió
function tolRecibo() { var n = parseFloat(leerConfig().aviso_recibo); return isNaN(n) ? 5 : n; }

function recibosPendientes() {
  var ia = !!PropertiesService.getScriptProperties().getProperty('GEMINI_KEY'), rec = {}; filasDe('Recibos', COL_REC).forEach(function (f) { rec[f[0]] = f; });
  var neto = {}; filasDe('Talonarios', 17).forEach(function (t) { if (Number(t[16]) > 0) neto[t[0]] = Number(t[16]); });
  return listaViajes().filter(function (v) { var x = rec[v.id]; return Number(v.rep[11]) > 0 && (!x || !x[8] || x[4] === '' || x[7] === 'Revisar'); })
    .map(function (v) {
      var x = rec[v.id], o = { id: v.id, fecha: fmt(v.rep[1]), zona: v.rep[3], viaje: v.total > 1 ? v.n : 0, enviado: v.total > 1 ? neto[v.id] || 0 : Number(v.rep[11]), falta: !x || !x[8] ? 'foto' : x[4] === '' ? 'libras' : 'revisar' };
      if (o.falta === 'libras' && ia && (x[12] === '' || x[12] === 'Pendiente')) o.leyendo = true;
      if (o.falta === 'revisar') { o.enviado = Number(x[5]); o.libras = Number(x[4]); o.pct = Number(x[24]) || 0; o.numero = String(x[3]); o.notas = String(x[27]); }
      return o;
    }).sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.viaje - b.viaje; });
}

/** Calcula diferencia, porcentaje, notas y estado de una fila de Recibos (no escribe). */
function evaluarRecibo(x, todos) {
  var v = viajeDe(x[0]); if (!v) return x;
  var ia = !!PropertiesService.getScriptProperties().getProperty('GEMINI_KEY'), tol = tolRecibo(), motivos = [], notas = [];
  var t = filasDe('Talonarios', 17).filter(function (f) { return f[0] === x[0] && Number(f[16]) > 0; })[0];
  x[5] = t ? Number(t[16]) : v.total > 1 || (ia && v.foto && v.lectura === 'Pendiente') ? '' : Number(v.rep[11]);   // manda el talonario; si no hay, el peso de la app
  var listo = x[4] !== '' && x[5] !== '';
  x[6] = listo ? r1(Number(x[4]) - x[5]) : ''; x[24] = listo ? r1(Math.abs(x[6]) / x[5] * 100) : '';
  if (listo && Math.abs(x[6]) / x[5] * 100 > tol) motivos.push('La diferencia pasa del ' + tol + '%');
  var rep = String(x[3]) && todos.filter(function (y) { return y[0] !== x[0] && String(y[3]) === String(x[3]); })[0];
  if (rep) motivos.push('Este recibo (N° ' + x[3] + ') ya está en el envío del ' + fechaSencilla(fmt(rep[1])));
  if (x[17] !== '' && x[15] !== '' && x[16] !== '' && Number(x[4]) === Number(x[17]) && Math.abs(x[15] - x[16] - x[17]) > 1) motivos.push('Los pesos leídos del recibo no cuadran entre sí');
  if (t && String(t[3]) && String(x[13]) && String(t[3]) !== String(x[13])) notas.push('El recibo es del envío N° ' + x[13] + ' y la foto del talonario es del N° ' + t[3]);
  if (x[14] && fmt(x[14]) !== fmt(x[1])) notas.push('El recibo tiene fecha ' + fechaSencilla(fmt(x[14])));
  if (x[17] !== '' && x[4] !== '' && Number(x[4]) !== Number(x[17])) notas.push('Se anotaron ' + numT(x[4]) + ' libras y la foto dice ' + numT(x[17]));
  var auto = String(x[25]), vale = auto && auto.slice(-(' · ' + x[4] + '/' + x[5]).length) === ' · ' + x[4] + '/' + x[5];   // si cambian los pesos, hay que autorizar de nuevo
  if (!vale) x[25] = '';
  x[27] = motivos.concat(notas).join('. ');
  x[7] = !x[8] ? 'Falta foto' : x[4] === '' ? 'Falta anotar libras' : x[5] === '' ? 'Falta leer el talonario' : motivos.length ? (vale ? 'Autorizado' : 'Revisar') : x[6] === 0 ? 'Coincide' : 'Diferencia';
  return x;
}

function escribirRecibo(x, todos) {
  var sh = hoja('Recibos'), k = -1; todos.forEach(function (f, i) { if (f[0] === x[0]) k = i; });
  evaluarRecibo(x, todos);
  if (k < 0) sh.appendRow(x); else sh.getRange(k + 2, 1, 1, COL_REC).setValues([x]);
}

/** Guarda o completa el recibo de un envío. Lo que venga vacío no borra lo que ya estaba. Devuelve el motivo si no se puede. */
function guardarRecibo(user, r) {
  var via = viajeDe(r.reporteId); if (!via) return 'No encontré el envío de ese recibo';
  var libras = r.libras === '' || r.libras == null ? '' : Number(r.libras);
  if (libras !== '' && !(libras > 0)) return 'Libras del recibo no válidas';
  var todos = filasDe('Recibos', COL_REC), x = todos.filter(function (f) { return f[0] === r.reporteId; })[0];
  x = x ? x.slice() : [r.reporteId]; while (x.length < COL_REC) x.push('');
  x[1] = via.rep[1]; x[2] = via.rep[3];
  if (r.foto) {   // foto nueva: se vuelve a leer, y se borra lo que se había leído de la anterior
    x[8] = guardarFoto({ foto: r.foto, fecha: fmt(via.rep[1]), zonaNombre: via.rep[3], hora: r.hora }, 'Recibo_');
    if (x[17] !== '') { if (Number(x[4]) === Number(x[17])) x[4] = ''; x[3] = ''; }
    x[12] = 'Pendiente'; for (var c = 13; c <= 23; c++) x[c] = ''; x[28] = '';
    PropertiesService.getScriptProperties().deleteProperty('iar_' + x[0]);
  }
  if (libras !== '') x[4] = libras;
  if (r.numero) x[3] = String(r.numero);
  if (r.observacion) x[11] = String(r.observacion);
  x[9] = user.nombre; x[10] = new Date();
  escribirRecibo(x, todos); borrarCache();
  bitacora(user.usuario, 'Recibo del beneficio', fmt(x[1]) + ' · ' + x[2] + ' · ' + (x[4] === '' ? 'sin libras' : x[4] + ' lb') + ' · ' + x[7]);
  return '';
}

/** Un administrador acepta un recibo cuya diferencia pasa del límite. */
function autorizarRecibo(user, r, esAdmin) {
  if (!esAdmin) return 'Solo un administrador puede autorizar un recibo';
  var todos = filasDe('Recibos', COL_REC), x = todos.filter(function (f) { return f[0] === r.reporteId; })[0];
  if (!x) return 'No encontré ese recibo';
  if (x[7] !== 'Revisar') return '';
  if (Number(r.libras) !== Number(x[4]) || Number(r.enviado) !== Number(x[5])) return 'Los pesos de ese recibo cambiaron: vuelve a revisarlo';
  x = x.slice(); x[25] = user.nombre + ' · ' + Utilities.formatDate(new Date(), TZ, 'dd-MM-yyyy HH:mm') + ' · ' + x[4] + '/' + x[5];
  escribirRecibo(x, todos); borrarCache();
  bitacora(user.usuario, 'Autorizar recibo', fmt(x[1]) + ' · ' + x[2] + ' · enviado ' + x[5] + ' lb · recibido ' + x[4] + ' lb · ' + x[24] + '%');
  return '';
}

/** Vuelve a comparar el recibo cuando cambia el peso del envío o se lee su talonario. */
function actualizarRecibo(reporteId) {
  var todos = filasDe('Recibos', COL_REC), x = todos.filter(function (f) { return f[0] === reporteId; })[0];
  if (x) escribirRecibo(x.slice(), todos);
}

function leerReciboIA(urlFoto) {
  return preguntarIA(urlFoto, 'Lee esta foto de un recibo impreso de café del Beneficio "Los Ausoles" (El Salvador). La foto puede estar girada. ' +
    'Devuelve SOLO JSON con estas claves (los números tal como aparecen, con sus decimales; null si no se lee): numero_recibo, fecha (formato AAAA-MM-DD), ' +
    'peso_envio, peso_bruto, tara_camion, peso_neto (en quintales), envio_no, sacos, ' +
    'analisis_recibo_no (el número que sigue a "ANALISIS DE CAFE SEGUN RECIBO No."), analisis_fecha (la de "ENTREGADO EL", formato AAAA-MM-DD), broca, verde, secos (porcentajes sin el signo %), estado_cafe (lo que dice bajo "ESTADO DEL CAFÉ", por ejemplo UVA SHG o UVA HG).');
}

/** El recibo viene en quintales y la hoja se lleva en libras. */
function qqALibras(v) { var n = numIA(v); return n === '' ? '' : r1(n * 100); }

/** Lee las fotos de recibos pendientes (hasta 8 por turno). */
function leerRecibosPendientes() {
  var p = PropertiesService.getScriptProperties(); if (!p.getProperty('GEMINI_KEY') || iaEnPausa()) return;
  var lock = candadoTareas(); if (!lock.tryLock(1000)) return;
  var t0 = Date.now();
  try {
    filasDe('Recibos', COL_REC).filter(function (x) { return x[8] && (x[12] === '' || x[12] === 'Pendiente' || (x[12] === 'Leído' && x[28] === '')); }).slice(0, 8).forEach(function (f) {
      if (Date.now() - t0 > 120000 || iaEnPausa()) return;
      var soloTipo = f[12] === 'Leído';   // recibos leídos antes de guardar el tipo de café: solo se completa ese dato
      var kInt = 'iar_' + f[0], intentos = Number(p.getProperty(kInt) || 0), d = null, falla = '';
      try { d = leerReciboIA(f[8]); if (!(qqALibras(d.peso_neto) > 0)) throw new Error('No se lee el peso neto'); }
      catch (e) {
        if (/^Gemini (429|5\d\d)/.test(e.message)) { pausarIA(); return; }   // Google saturado: no cuenta como intento
        if (intentos + 1 < 3) { p.setProperty(kInt, String(intentos + 1)); return; }
        falla = 'Error: ' + String(e.message).slice(0, 120); bitacora('Sistema', 'Error lectura de recibo', e.message);
      }
      var cand = LockService.getScriptLock(); cand.waitLock(30000);
      try {   // se toma la fila como está ahora, por si alguien la cambió mientras se leía
        var todos = filasDe('Recibos', COL_REC), x = todos.filter(function (y) { return y[0] === f[0]; })[0];
        if (!x || x[8] !== f[8]) return;
        x = x.slice();
        var tipo = d ? String(d.estado_cafe || '').trim().toUpperCase().slice(0, 30) || '—' : '—';
        if (soloTipo) { x[28] = tipo; escribirRecibo(x, todos); p.deleteProperty(kInt); SpreadsheetApp.flush(); borrarCache(); marcarCambio(); return; }
        if (falla) x[12] = falla;
        else {
          x[12] = 'Leído'; x[28] = tipo; x[13] = String(d.envio_no || ''); x[14] = String(d.fecha || ''); x[15] = qqALibras(d.peso_bruto); x[16] = qqALibras(d.tara_camion); x[17] = qqALibras(d.peso_neto);
          x[18] = numIA(d.sacos); x[19] = String(d.analisis_recibo_no || ''); x[20] = String(d.analisis_fecha || ''); x[21] = numIA(d.broca); x[22] = numIA(d.verde); x[23] = numIA(d.secos);
          if (x[4] === '') x[4] = x[17];
          if (String(x[3]) === '') x[3] = String(d.numero_recibo || '');
        }
        escribirRecibo(x, todos); p.deleteProperty(kInt); SpreadsheetApp.flush(); borrarCache(); marcarCambio();
      } finally { cand.releaseLock(); }
    });
  } finally { lock.releaseLock(); }
}

/** Manda un solo mensaje con los recibos que se acaban de procesar y los que hay que revisar. */
function avisarRecibosListos() {
  var sh = hoja('Recibos'), bien = [], rev = [], ilegibles = [];
  filasDe('Recibos', COL_REC).forEach(function (x, i) {
    var malo = x[4] === '' && String(x[12]).indexOf('Error') === 0, listo = ['Coincide', 'Diferencia', 'Autorizado', 'Revisar'].indexOf(x[7]) >= 0;
    if (!malo && !listo) return;
    var k = malo ? 'ilegible ' + x[8] : x[7] + ' ' + x[4] + '/' + x[5]; if (String(x[26]) === k) return;
    sh.getRange(i + 2, 27).setValue(k);
    var ini = fechaSencilla(fmt(x[1])) + ' · ' + htmlT(x[2]);
    if (malo) { ilegibles.push('• ' + ini); return; }
    var dif = Number(x[6]), txt = '<b>' + ini + '</b>\nEnviamos ' + plural(x[5], 'libra', 'libras') + ' · Recibió ' + plural(x[4], 'libra', 'libras') + '\n' +
      (dif === 0 ? 'Llegó todo completo' : (dif > 0 ? 'Hay ' + plural(dif, 'libra', 'libras') + ' de más' : 'Faltan ' + plural(-dif, 'libra', 'libras')) + ' (' + x[24] + '%)');
    if (x[7] === 'Revisar') rev.push('⚠️ ' + txt + (x[27] ? '\n' + htmlT(x[27]) + '.' : ''));
    else bien.push((x[7] === 'Autorizado' ? '☑️ ' : '✅ ') + txt + (x[7] === 'Autorizado' ? '\nLo autorizó ' + htmlT(String(x[25]).split(' · ')[0]) : ''));
  });
  if (!bien.length && !rev.length && !ilegibles.length) return;
  enviarTelegram('🧾 <b>Recibos del beneficio</b>' +
    (rev.length ? '\n\n<b>' + (rev.length === 1 ? 'Hay 1 que revisar' : 'Hay ' + rev.length + ' que revisar') + '</b>\n\n' + rev.slice(0, 10).join('\n\n') + '\n\nNo se suman al cuadre hasta que se autoricen en la app, en <b>Recibos del beneficio</b>.' : '') +
    (bien.length ? '\n\n<b>Ya procesados</b>\n\n' + bien.slice(0, 10).join('\n\n') + (bien.length > 10 ? '\n\n… y ' + (bien.length - 10) + ' más' : '') : '') +
    (ilegibles.length ? '\n\n<b>No se pudo leer la foto</b>\n' + ilegibles.slice(0, 10).join('\n') + '\nEscribe las libras en la app o toma otra foto.' : ''));
}

/** Una vez al día, entre 8:00 y 8:59 a. m.: avisa si hay envíos de días anteriores sin recibo o por revisar. Lo llama el disparador de 10 minutos. */
function avisarRecibos() {
  var p = PropertiesService.getScriptProperties(), ahora = new Date(), hoy = Utilities.formatDate(ahora, TZ, 'yyyy-MM-dd'), h = Number(Utilities.formatDate(ahora, TZ, 'HH'));
  if (h !== 8 || p.getProperty('aviso_recibos') === hoy) return;
  asegurarEsquema();
  var pen = recibosPendientes().filter(function (x) { return x.fecha < hoy && !x.leyendo; });
  if (pen.length) enviarTelegram(textoRecibos(pen));
  p.setProperty('aviso_recibos', hoy);
}

function textoRecibos(pen) {
  return '🧾 <b>' + (pen.length === 1 ? 'Hay 1 recibo del beneficio por completar' : 'Hay ' + pen.length + ' recibos del beneficio por completar') + '</b>\n\n' + pen.slice(0, 15).map(function (x) {
    return '• ' + fechaSencilla(x.fecha) + ' · ' + htmlT(x.zona) + (x.viaje ? ' · viaje ' + x.viaje : '') + (x.enviado ? ' · enviamos ' + plural(x.enviado, 'libra', 'libras') : '') +
      (x.falta === 'libras' ? ' (falta anotar las libras)' : x.falta === 'revisar' ? ' (recibió ' + plural(x.libras, 'libra', 'libras') + ': falta autorizar)' : ' (falta la foto)');
  }).join('\n') + (pen.length > 15 ? '\n… y ' + (pen.length - 15) + ' más' : '') + '\n\nEntra a la app y toca <b>Recibos del beneficio</b>.';
}

/** Cuando todos los pesajes del día están cerrados y reportados, envía el resumen del día. */
function intentarResumenDia(fecha) {
  var pes = filasDe('Pesajes', 9).filter(function (f) { return fmt(f[1]) === fecha && f[8] !== 'Anulado' && f[8] !== 'Cerrado sin reporte'; });
  if (!pes.length || pes.some(function (f) { return f[8] !== 'Cerrado'; })) return;
  var reps = filasDe('Reportes', 18).filter(function (f) { return fmt(f[1]) === fecha && f[14] !== 'Anulado'; });
  var con = {}; reps.forEach(function (f) { con[f[2]] = 1; });
  if (pes.some(function (f) { return !con[f[0]]; })) return;
  var p = PropertiesService.getScriptProperties(), k = 'resumen_' + fecha, antes = Number(p.getProperty(k) || 0);
  if (antes >= reps.length && !p.getProperty('corregido_' + fecha)) return;
  var porZona = {}, porPesador = {};
  registrosNetos().filter(function (g) { return g.fecha === fecha; }).forEach(function (g) {
    porZona[g.zona] = (porZona[g.zona] || 0) + g.libras; porPesador[g.usuario] = (porPesador[g.usuario] || 0) + g.libras;
  });
  var lineas = function (o) { return Object.keys(o).map(function (x) { return '  ' + x + ': ' + r1(o[x]) + ' lb'; }).join('\n') || '  —'; };
  var real = r1(reps.reduce(function (a, f) { return a + Number(f[6]); }, 0)), env = reps.reduce(function (a, f) { return a + Number(f[11]); }, 0);
  var cfg = leerConfig();
  var txt = cfg.finca_nombre + '\nResumen del día · ' + fechaTexto(fecha) + (antes ? ' (actualizado)' : '') + '\n\nPesajes:\n' +
    reps.map(function (f) { return '  • ' + f[3] + ' · ' + f[4] + ': real ' + f[6] + ' lb · tara ' + f[9] + ' · enviado ' + f[11] + ' lb' + (f[16] ? ' (' + f[16] + ')' : ''); }).join('\n') +
    '\n\nPESO REAL: ' + real + ' lb\nPESO ENVIADO: ' + env + ' lb\n\nTotal por zona:\n' + lineas(porZona) + '\n\nPesador:\n' + lineas(porPesador) +
    '\n\nFotos de envío:\n' + (listaViajes().filter(function (v) { return fmt(v.rep[1]) === fecha && v.foto; }).map(function (v) { return '  ' + v.rep[3] + (v.total > 1 ? ' (viaje ' + v.n + ')' : '') + ': ' + v.foto; }).join('\n') || '  —');
  var correos = leerUsuarios().filter(function (u) { return u.activo && u.recibeReportes && u.correo; }).map(function (u) { return u.correo; });
  if (correos.length) {
    try { MailApp.sendEmail(correos.join(','), 'Resumen del día ' + fechaTexto(fecha) + ' · ' + cfg.finca_nombre, txt); }
    catch (e) { bitacora('Sistema', 'Error correo resumen', e.message); }
  }
  try { enviarReporteDia(datosReporteDia(fecha, reps, antes)); } catch (e) { bitacora('Sistema', 'Error Telegram', e.message); }
  p.setProperty(k, String(reps.length)); p.deleteProperty('corregido_' + fecha);
  bitacora('Sistema', 'Resumen del día', fecha + ' · ' + reps.length + ' pesaje(s) · ' + env + ' lb enviadas');
}

/** Crea hojas y columnas nuevas al actualizar la versión (sin tocar datos). */
function asegurarEsquema() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('esquema') === ESQUEMA) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dv = ss.getSheetByName('Despachos');
  if (dv && dv.getLastColumn() > 0 && dv.getRange(1, 10).getValue() !== 'Destino') dv.setName('Despachos v1 (prueba)');
  Object.keys(HOJAS).forEach(function (n) {
    var sh = ss.getSheetByName(n) || ss.insertSheet(n);
    var enc = HOJAS[n], ult = sh.getLastColumn();
    if (ult < enc.length) sh.getRange(1, ult + 1, 1, enc.length - ult).setValues([enc.slice(ult)]);
    sh.getRange(1, 1, 1, enc.length).setFontWeight('bold').setBackground('#3b2a20').setFontColor('#ffffff').setWrap(true);
    sh.setFrozenRows(1);
  });
  hoja('Cortadores').getRange('H:H').setNumberFormat('@');
  p.setProperty('esquema', ESQUEMA);
}

function r1(n) { return Math.round(Number(n || 0) * 10) / 10; }

// ───────────────────────── Lectura de hojas ─────────────────────────
function hoja(n) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n);
  if (!sh) throw new Error('Falta la hoja "' + n + '". Ejecuta ☕ Corte de Café → Configurar sistema.');
  return sh;
}

function filasDe(n, cols) {
  var v = LEIDAS_ && LEIDAS_[n];
  if (!v) { v = hoja(n).getDataRange().getValues().slice(1); if (LEIDAS_) LEIDAS_[n] = v; }   // una sola lectura por hoja
  return v.map(function (f) { var r = f.slice(0, cols); while (r.length < cols) r.push(''); return r; });
}

/** Mientras dura una consulta (que no escribe nada), cada hoja se lee una sola vez. */
var LEIDAS_ = null;
function conLectura(fn) {
  if (LEIDAS_) return fn();
  LEIDAS_ = {};
  try { return fn(); } finally { LEIDAS_ = null; }
}

function leerConfig() {
  var c = {};
  filasDe('Config', 2).forEach(function (f) { if (f[0]) c[f[0]] = String(f[1]); });
  return c;
}

function leerZonas() {
  return filasDe('Zonas', 8).filter(function (f) { return f[0]; }).map(function (f) {
    return { id: f[0], nombre: f[1], encargado: f[2], activa: f[3] !== 'No' && f[6] !== 'Sí', principal: f[4] === 'Sí',
      municipio: f[5] || '', eliminada: f[6] === 'Sí', manzanas: Number(f[7]) || 0 };
  });
}

function leerCortadores() {
  return filasDe('Cortadores', 10).filter(function (f) { return f[0]; }).map(function (f) {
    return { id: f[0], nombre: f[1], telefono: String(f[2]), zonaId: f[3], activo: f[4] !== 'No', notas: f[5], dui: String(f[7] || ''),
      estado: f[8] || 'Aprobado', creadoPor: f[9] || '' };
  });
}

function leerUsuarios() {
  return filasDe('Usuarios', 12).map(function (f, i) {
    return {
      fila: i + 2, id: f[0], nombre: f[1], usuario: String(f[2]), permisos: String(f[3] || '').split(',').filter(String),
      activo: f[4] !== 'No', recibeReportes: f[5] === 'Sí', correo: f[6], telegram: String(f[7] || ''),
      ultimoAcceso: f[9] ? Utilities.formatDate(new Date(f[9]), TZ, 'yyyy-MM-dd HH:mm') : '', hash: f[10], sal: f[11]
    };
  }).filter(function (u) { return u.id; });
}

function leerTarifas() {
  return filasDe('Tarifas', 3).filter(function (f) { return f[0] && f[1]; })
    .map(function (f) { return { desde: new Date(f[0]), tarifa: Number(f[1]), por: f[2] }; })
    .sort(function (a, b) { return a.desde - b.desde; });
}

function tarifaDe(tarifas, fechaTxt) {
  var t = 0;
  tarifas.forEach(function (x) { if (fmt(x.desde) <= fechaTxt) t = x.tarifa; });
  return t;
}

function tarifaPara(fecha) { return tarifaDe(leerTarifas(), fmt(fecha)); }

function periodoAbierto() {
  var abiertos = filasDe('Periodos', 4).filter(function (f) { return f[3] === 'Abierto'; });
  if (!abiertos.length) return null;
  var f = abiertos[abiertos.length - 1];
  return { id: f[0], inicio: f[1] };
}

function buscarUsuarioPorLogin(login) {
  login = String(login || '').toLowerCase();
  return leerUsuarios().filter(function (u) { return u.usuario.toLowerCase() === login; })[0] || null;
}
function buscarUsuarioPorId(id) {
  return leerUsuarios().filter(function (u) { return u.id === id; })[0] || null;
}
function contarAdmins() {
  return leerUsuarios().filter(function (u) { return u.activo && u.permisos.indexOf('usuarios') >= 0; }).length;
}

function publicoUsuario(u) {
  return { id: u.id, nombre: u.nombre, usuario: u.usuario, permisos: u.permisos, activo: u.activo,
    recibeReportes: u.recibeReportes, correo: u.correo || '', telegram: u.telegram || '', ultimoAcceso: u.ultimoAcceso || '' };
}

function crearUsuario(d, por) {
  var sh = hoja('Usuarios');
  var id = siguienteId(leerUsuarios().map(function (u) { return u.id; }), 'U', 3);
  var sal = Utilities.getUuid();
  sh.appendRow([id, String(d.nombre).trim(), String(d.usuario).trim().toLowerCase(), d.permisos.join(','), 'Sí',
    d.recibeReportes ? 'Sí' : 'No', d.correo || '', d.telegram || '', new Date(), '', hashPin(d.pin, sal), sal]);
  bitacora(por, 'Nuevo usuario', d.usuario);
  return id;
}

function guardarClave(fila, pin) {
  var sal = Utilities.getUuid();
  hoja('Usuarios').getRange(fila, 11, 1, 2).setValues([[hashPin(pin, sal), sal]]);
}

// ───────────────────────── Utilidades ─────────────────────────
function hashPin(pin, sal) {
  var h = String(sal) + ':' + String(pin);
  for (var i = 0; i < ITER_HASH; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + String(sal)));
  }
  return h;
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function bitacora(usuario, accion, detalle) {
  try { hoja('Bitácora').appendRow([new Date(), usuario, accion, String(detalle || '').slice(0, 500)]); } catch (e) {}
}

function fmt(d) {
  if (!d) return '';
  if (typeof d === 'string') return d.slice(0, 10);
  var k = new Date(d).getTime();   // cada fecha se convierte una sola vez
  return FMT_[k] || (FMT_[k] = Utilities.formatDate(new Date(k), TZ, 'yyyy-MM-dd'));
}
var FMT_ = {};

function soloFecha(d) {
  var t = fmt(d).split('-');
  return new Date(Number(t[0]), Number(t[1]) - 1, Number(t[2]), 12, 0, 0);
}

function parseFecha(txt) {
  var t = String(txt).split('-');
  return new Date(Number(t[0]), Number(t[1]) - 1, Number(t[2]), 12, 0, 0);
}

function indexar(lista, campo) {
  var o = {}; lista.forEach(function (x) { o[x[campo]] = x; }); return o;
}

function siguienteId(ids, prefijo, digitos) {
  var max = 0;
  ids.forEach(function (id) {
    var n = Number(String(id).replace(prefijo, ''));
    if (String(id).indexOf(prefijo) === 0 && n > max) max = n;
  });
  var s = String(max + 1);
  while (s.length < digitos) s = '0' + s;
  return prefijo + s;
}

function normalizar(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}


// ───────────────────── Lectura de talonarios con Gemini ─────────────────────
var DESTINO_MAQUILA = 'Maquila – Café Maculata', DESTINO_VENTA = 'Venta al beneficio (Los Ausoles)';

/** Ejecutar una vez desde el editor: crea el disparador que lee los talonarios cada 10 minutos. */
function instalarLecturaIA() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'procesarLecturas') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('procesarLecturas').timeBased().everyMinutes(10).create();
  procesarLecturas();
}

/** Disparador cada 10 minutos: lee talonarios y después envía los resúmenes que estén en cola. */
function procesarLecturas() {
  asegurarEsquema();
  try { leerPendientes(); } catch (e) { bitacora('Sistema', 'Error lecturas', e.message); }
  try { leerRecibosPendientes(); } catch (e) { bitacora('Sistema', 'Error lectura de recibos', e.message); }
  try { avisarRecibosListos(); } catch (e) { bitacora('Sistema', 'Error aviso de recibos leídos', e.message); }
  enviarResumenesEnCola();
  try { avisarRecibos(); } catch (e) { bitacora('Sistema', 'Error aviso de recibos', e.message); }
  try { avisarRepetidos(); } catch (e) { bitacora('Sistema', 'Error aviso de repetidos', e.message); }
  try { calentarMemoria(); } catch (e) { bitacora('Sistema', 'Error memoria', e.message); }
}

function enviarResumenesEnCola() {
  var p = PropertiesService.getScriptProperties(), todo = p.getProperties(), claves = Object.keys(todo).filter(function (k) { return k.indexOf('cola_') === 0; }).sort();
  if (!claves.length) return;
  var lock = candadoTareas(); if (!lock.tryLock(1000)) return;
  try {
    claves.forEach(function (k) {
      var fecha = k.slice(5);
      var leyendo = p.getProperty('GEMINI_KEY') && listaViajes().some(function (v) { return fmt(v.rep[1]) === fecha && ((v.lectura === 'Pendiente' && v.foto) || v.llegaron < v.total); });
      if (p.getProperty('corregido_' + fecha) && Date.now() - Number(todo[k]) < 4 * 60000) return;   // por si vienen más correcciones seguidas
      if (leyendo && Date.now() - Number(todo[k]) < 30 * 60000) return;   // esperar el talonario del día, 30 minutos como máximo
      if (p.getProperty(k) === todo[k]) p.deleteProperty(k);
      try { intentarResumenDia(fecha); } catch (e) { bitacora('Sistema', 'Error resumen', e.message); }
    });
  } finally { lock.releaseLock(); }
}

/** Candado propio de las tareas de fondo: así no frenan a los teléfonos que sincronizan. */
function candadoTareas() { return LockService.getDocumentLock() || LockService.getScriptLock(); }

function leerPendientes() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('GEMINI_KEY') || iaEnPausa()) return;
  var lock = candadoTareas(); if (!lock.tryLock(1000)) return;
  try {
    listaViajes().filter(function (v) { return v.lectura === 'Pendiente' && v.foto; }).slice(0, 5).forEach(function (v) {
      if (iaEnPausa()) return;
      var kInt = 'ia_' + v.id, intentos = Number(p.getProperty(kInt) || 0);
      try {
        var t = leerTalonario(v.foto), ahora = viajeDe(v.id);
        if (!ahora || ahora.foto !== v.foto) return;   // cambiaron o quitaron la foto mientras se leía
        var res = guardarTalonario(ahora, t);
        hoja(ahora.hoja).getRange(ahora.fila, ahora.cLect).setValue(res.resumen); actualizarRecibo(v.id);
        p.deleteProperty(kInt);
      } catch (e) {
        if (/^Gemini (429|5\d\d)/.test(e.message)) { pausarIA(); return; }   // Google saturado: no cuenta como intento
        if (intentos + 1 >= 3) { hoja(v.hoja).getRange(v.fila, v.cLect).setValue('Error: ' + String(e.message).slice(0, 120)); actualizarRecibo(v.id); p.deleteProperty(kInt); bitacora('Sistema', 'Error lectura IA', e.message); }
        else p.setProperty(kInt, String(intentos + 1));
      }
    });
  } finally { lock.releaseLock(); }
}

/** Si Google está saturado se deja de insistir unos minutos, para no gastar el tiempo diario de las tareas de fondo. */
function pausarIA() { CacheService.getScriptCache().put('ia_pausa', '1', 1140); }
function iaEnPausa() { return !!CacheService.getScriptCache().get('ia_pausa'); }

function leerTalonario(urlFoto) {
  var instr = 'Lee esta foto de un talonario de envío de café uva del Beneficio "Los Ausoles" (El Salvador), escrito a mano. ' +
    'Devuelve SOLO JSON con estas claves (texto tal como aparece; null si no se lee): numero_talonario, fecha (formato AAAA-MM-DD), envio_no, ' +
    'remitente, codigo_cooperativa, sacos (número), tipo_cafe, calidad (la casilla marcada en "Calidad de café del envío"), motorista, placa, licencia, ' +
    'peso_bruto, tara, peso_neto (números; aunque la casilla diga quintales, las cifras están en libras), hora_salida, observaciones.';
  return preguntarIA(urlFoto, instr);
}

/** Manda una foto a Gemini con las instrucciones y devuelve el JSON que contesta. */
function preguntarIA(urlFoto, instr) {
  var id = (String(urlFoto).match(/[-\w]{25,}/) || [])[0];
  var blob = DriveApp.getFileById(id).getBlob();
  var p = PropertiesService.getScriptProperties(), key = p.getProperty('GEMINI_KEY');
  var body = { contents: [{ parts: [{ text: instr }, { inline_data: { mime_type: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) } }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 } };
  var modelo = p.getProperty('GEMINI_MODEL') || 'gemini-flash-latest';
  var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent?key=' + key,
    { method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true });
  if (r.getResponseCode() === 404 && !p.getProperty('GEMINI_MODEL')) {   // el alias cambió: buscar un modelo flash disponible
    var lista = JSON.parse(UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + key).getContentText()).models || [];
    var m = lista.filter(function (x) { return /flash/.test(x.name) && !/lite|image|tts|live/.test(x.name) && (x.supportedGenerationMethods || []).indexOf('generateContent') >= 0; }).pop();
    if (!m) throw new Error('No hay modelo Gemini disponible');
    p.setProperty('GEMINI_MODEL', m.name.replace('models/', ''));
    return preguntarIA(urlFoto, instr);
  }
  if (r.getResponseCode() !== 200) throw new Error('Gemini ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 150));
  var txt = JSON.parse(r.getContentText()).candidates[0].content.parts.map(function (x) { return x.text || ''; }).join('');
  return JSON.parse(txt.replace(/^```(json)?|```$/g, '').trim());
}

function numIA(v) { var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(n) ? '' : n; }

function guardarTalonario(v, t) {
  var f = v.rep, obs = String(t.observaciones || '').trim();
  var destino = /maquila/i.test(obs) ? DESTINO_MAQUILA : DESTINO_VENTA;
  var neto = numIA(t.peso_neto), estado = 'Revisar: peso no legible';
  var filaT = [v.id, f[1], f[3], String(t.numero_talonario || ''), String(t.fecha || ''), String(t.envio_no || ''), t.remitente || '',
    String(t.codigo_cooperativa || ''), numIA(t.sacos), t.tipo_cafe || '', t.calidad || '', t.motorista || '', String(t.placa || ''), String(t.licencia || ''),
    numIA(t.peso_bruto), numIA(t.tara), neto, String(t.hora_salida || ''), obs, destino, Number(f[11]), '', estado, new Date(), v.foto];
  var kT = filasDe('Talonarios', 1).map(function (x) { return x[0]; }).indexOf(v.id);
  if (kT < 0) hoja('Talonarios').appendRow(filaT); else hoja('Talonarios').getRange(kT + 2, 1, 1, filaT.length).setValues([filaT]);
  var g = compararViajes(f[0]), env = g.env, dif = g.dif, varios = g.total > 1; if (neto !== '') estado = g.estado;
  var num = '\nTalonario N° ' + htmlT(t.numero_talonario || '¿?') + ' · ' + fechaSencilla(fmt(f[1])) + ' · ' + htmlT(f[3]) + (varios ? ' · viaje ' + v.n + ' de ' + g.total : '');
  var para = 'Este café es para ' + (destino === DESTINO_MAQUILA ? 'Café Maculata' : 'vender al beneficio') + '.';
  var dice = varios ? 'Los ' + g.total + ' talonarios suman: ' : 'El talonario dice: ';
  var msg = neto === '' ? '⚠️ <b>Hay que revisar: no se lee el peso del talonario</b>\nLa app dice: ' + plural(env, 'libra', 'libras') + (varios ? ' en ' + g.total + ' viajes' : '') + '\n' + para + num
    : !g.listo ? '📄 <b>Talonario del viaje ' + v.n + ' de ' + g.total + ': ' + plural(neto, 'libra', 'libras') + '</b>\nCuando se lean todos los viajes, se comparan con la app.\n' + para + num
    : Math.abs(dif) <= 0.5 ? '✅ <b>' + (varios ? 'Los ' + g.total + ' talonarios coinciden' : 'El talonario coincide') + ' con la app</b>\n' + (varios ? 'En total son ' : 'Los dos dicen ') + plural(varios ? g.suma : neto, 'libra', 'libras') + '.\n' + para + num
    : '⚠️ <b>Hay que revisar: los pesos no son iguales</b>\nLa app dice: ' + plural(env, 'libra', 'libras') + '\n' + dice + plural(g.suma, 'libra', 'libras') +
      '\n<b>' + (varios ? 'Los talonarios tienen ' : 'El talonario tiene ') + plural(Math.abs(dif), 'libra', 'libras') + (dif < 0 ? ' menos' : ' más') + '</b>\n' + para + num;
  try { enviarTelegram(msg); } catch (e) { bitacora('Sistema', 'Error Telegram', e.message); }
  return { resumen: resumenLectura(filaT, estado) };
}

function acumuladoTalonarios() {
  var o = {};
  filasDe('Talonarios', 20).forEach(function (f) { var n = Number(f[16]); if (n > 0) o[f[19]] = (o[f[19]] || 0) + n; });
  return o;
}


/** Pesadas por día de los últimos 15 días (para avisar si un pesaje atrasado puede ser duplicado). */
function diasPesados() {
  var desde = Utilities.formatDate(new Date(Date.now() - 15 * 864e5), TZ, 'yyyy-MM-dd'), o = {};
  registrosNetos().forEach(function (g) {
    if (g.fecha < desde) return;
    var d = o[g.fecha] = o[g.fecha] || { n: 0, lb: 0, zonas: [] };
    d.n++; d.lb = r1(d.lb + g.libras); if (d.zonas.indexOf(g.zona) < 0) d.zonas.push(g.zona);
  });
  return o;
}

// ── Pesajes repetidos: dos teléfonos pesando la misma zona el mismo día ──
function idTelefono(d) { return String(d || '').split(' · ').pop(); }

/** Pesajes con sus pesadas vigentes. Un pesaje anulado solo cuenta si le llegaron pesadas después. */
function pesajesVivos() {
  var o = {}; registrosNetos().forEach(function (g) {
    if (!g.pesaje) return;
    var x = o[g.pesaje] = o[g.pesaje] || { n: 0, lb: 0, libre: 0, c: {} };
    x.n++; x.lb = r1(x.lb + g.libras); if (!g.periodo) x.libre++;
    x.c[g.cortadorId] = { nombre: g.cortador, lb: r1((x.c[g.cortadorId] ? x.c[g.cortadorId].lb : 0) + g.libras) };
  });
  return filasDe('Pesajes', 10).map(function (f) {
    var x = o[f[0]] || { n: 0, lb: 0, libre: 0, c: {} };
    return { id: f[0], fecha: fmt(f[1]), zonaId: f[2], zona: f[3], pesador: f[4], telefono: String(f[5]).split(' · ')[0], disp: idTelefono(f[5]), hora: horaHoja(f[6]), estado: f[8], adicional: String(f[9] || ''), n: x.n, lb: x.lb, libre: x.libre, c: x.c };
  }).filter(function (p) { return p.n > 0 || p.estado === 'Abierto'; });
}
function datosPesaje(p) { return { id: p.id, fecha: p.fecha, zonaId: p.zonaId, pesador: p.pesador, telefono: p.telefono, disp: p.disp, hora: p.hora, estado: p.estado, n: p.n, lb: p.lb }; }

/** La app pregunta antes de abrir: ¿alguien más ya pesa esa zona ese día? */
function apiPesajesDe(d) {
  return { ok: true, pesajes: pesajesVivos().filter(function (p) { return p.fecha === d.fecha && p.zonaId === d.zonaId; }).map(datosPesaje) };
}

/** Pares de pesajes que parecen el mismo: misma fecha y zona, distinto teléfono, y nadie confirmó que son distintos. */
function pesajesRepetidos() {
  var grupos = {}, r = [];
  pesajesVivos().forEach(function (p) { var k = p.fecha + '|' + p.zonaId; (grupos[k] = grupos[k] || []).push(p); });
  Object.keys(grupos).forEach(function (k) {
    grupos[k].forEach(function (b, i) {
      if (b.adicional || !(b.estado === 'Abierto' || b.libre > 0)) return;   // lo ya pagado no se toca
      var a = grupos[k].slice(0, i).filter(function (x) { return x.disp !== b.disp; })[0]; if (!a) return;
      var ids = {}; Object.keys(a.c).concat(Object.keys(b.c)).forEach(function (c) { ids[c] = 1; });
      var filas = Object.keys(ids).map(function (c) { var x = a.c[c], y = b.c[c]; return [(x || y).nombre, x ? x.lb : null, y ? y.lb : null]; }).sort(function (x, y) { return String(x[0]).localeCompare(String(y[0])); });
      r.push({ fecha: b.fecha, zona: b.zona, a: datosPesaje(a), b: datosPesaje(b), filas: filas, comunes: filas.filter(function (f) { return f[1] !== null && f[2] !== null; }).length,
        iguales: filas.filter(function (f) { return f[1] !== null && f[1] === f[2]; }).length });
    });
  });
  return r;
}
function textoRepetido(x) { return x.zona + ' · ' + fechaTexto(x.fecha) + ': ' + x.a.pesador + ' (' + x.a.telefono + ') y ' + x.b.pesador + ' (' + x.b.telefono + ')'; }

/** El administrador confirma que son pesajes distintos. */
function apiPesajeDistinto(user, d) {
  var motivo = String(d.motivo || '').trim(); if (motivo.length < 3) return { ok: false, error: 'Escribe el motivo.' };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var k = -1, filas = filasDe('Pesajes', 10); filas.forEach(function (f, i) { if (f[0] === d.id) k = i; });
    if (k < 0) return { ok: false, error: 'No encontré el pesaje.' };
    hoja('Pesajes').getRange(k + 2, 10).setValue('Sí · ' + user.nombre + ' · ' + motivo);
    bitacora(user.usuario, 'Pesaje distinto confirmado', filas[k][3] + ' · ' + fmt(filas[k][1]) + ' · ' + filas[k][4] + ' · ' + motivo);
    SpreadsheetApp.flush(); borrarCache(); marcarCambio();
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Avisa por Telegram una sola vez por cada pesaje repetido. */
function avisarRepetidos() {
  var p = PropertiesService.getScriptProperties(), antes = JSON.parse(p.getProperty('repetidos_avisados') || '[]'), l = pesajesRepetidos(), nuevos = l.filter(function (x) { return antes.indexOf(x.b.id) < 0; });
  if (nuevos.length) enviarTelegram('⚠️ <b>' + (nuevos.length === 1 ? 'Hay un pesaje que parece repetido' : 'Hay ' + nuevos.length + ' pesajes que parecen repetidos') + '</b>\n\n' + nuevos.map(function (x) {
    return '<b>' + htmlT(x.zona) + ' · ' + fechaSencilla(x.fecha) + '</b>\n• ' + [x.a, x.b].map(function (q) { return htmlT(q.pesador) + ' (' + htmlT(q.telefono) + '): ' + plural(q.n, 'pesada', 'pesadas') + ', ' + plural(q.lb, 'libra', 'libras'); }).join('\n• ') +
      (x.comunes ? '\n' + x.iguales + ' de ' + x.comunes + ' cortadores tienen el mismo peso en los dos.' : '');
  }).join('\n\n') + '\n\nUn administrador debe revisarlo en la app. La planilla no se puede cerrar hasta entonces.');
  var ids = l.map(function (x) { return x.b.id; }).slice(-50), txt = JSON.stringify(ids);
  if (txt !== JSON.stringify(antes)) p.setProperty('repetidos_avisados', txt);
}

/** El administrador cierra sin reporte o anula un pesaje que quedó abierto en otro teléfono, o anula uno repetido ya cerrado. */
function apiPesajeAdmin(user, d) {
  var motivo = String(d.motivo || '').trim();
  if (motivo.length < 3) return { ok: false, error: 'Escribe el motivo.' };
  if (d.accion !== 'cerrar' && d.accion !== 'anular') return { ok: false, error: 'Acción no válida.' };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = hoja('Pesajes'), v = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues() : [];
    var k = -1; v.forEach(function (f, i) { if (f[0] === d.id) k = i; });
    if (k < 0) return { ok: false, error: 'No encontré el pesaje.' };
    var suyas = registrosNetos().filter(function (g) { return g.pesaje === d.id; });
    if (d.accion === 'cerrar' && v[k][8] !== 'Abierto') return { ok: false, error: 'Ese pesaje ya no está abierto.' };
    if (d.accion === 'anular' && v[k][8] === 'Anulado' && !suyas.length) return { ok: false, error: 'Ese pesaje ya está anulado.' };
    if (d.accion === 'anular' && suyas.some(function (g) { return g.periodo; })) return { ok: false, error: 'Ese pesaje ya está en una planilla cerrada: no se puede anular.' };
    var hora = Utilities.formatDate(new Date(), TZ, 'HH:mm'), n = 0;
    if (d.accion === 'anular') {
      var reg = hoja('Registros'), filas = [];
      suyas.forEach(function (g) {
        filas.push([Utilities.getUuid(), parseFecha(g.fecha), hora, 'ANULACION', g.cortadorId, g.cortador, '', g.zona, g.libras, g.id,
          'Pesaje anulado por administración: ' + motivo, user.id, user.nombre, 'Administración', new Date().toISOString(), new Date(), d.id, '']);
      });
      if (filas.length) reg.getRange(reg.getLastRow() + 1, 1, filas.length, 18).setValues(filas);
      n = filas.length;
      var rp = hoja('Reportes'), conRep = false;   // si ya tenía reporte, también se anula y el resumen del día se manda corregido
      filasDe('Reportes', 15).forEach(function (f, i) { if (f[2] === d.id && f[14] !== 'Anulado') { rp.getRange(i + 2, 15).setValue('Anulado'); conRep = true; } });
      if (conRep) pedirReporteCorregido(fmt(v[k][1]));
    }
    sh.getRange(k + 2, 8, 1, 2).setValues([[hora, d.accion === 'anular' ? 'Anulado' : 'Cerrado sin reporte']]);
    bitacora(user.usuario, d.accion === 'anular' ? 'Pesaje anulado (admin)' : 'Pesaje cerrado sin reporte (admin)',
      v[k][3] + ' · ' + fmt(v[k][1]) + ' · ' + v[k][4] + ' · ' + motivo + (n ? ' · ' + n + ' pesadas anuladas' : ''));
    SpreadsheetApp.flush(); borrarCache(); marcarCambio();
    return { ok: true, anuladas: n };
  } finally { lock.releaseLock(); }
}
