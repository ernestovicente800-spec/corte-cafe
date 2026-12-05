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
var VERSION = '1.0.0';
var TZ = 'America/El_Salvador';
var SESION_DIAS = 30;
var MAX_INTENTOS = 5;          // intentos fallidos antes de bloquear
var BLOQUEO_MIN = 15;          // minutos de bloqueo
var ITER_HASH = 300;

var PERMISOS = {
  registrar:  'Registrar pesadas',
  reportes:   'Ver reportes',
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
  Zonas:      ['ID', 'Nombre', 'Encargado', 'Activa', 'Principal'],
  Cortadores: ['ID', 'Nombre', 'Teléfono', 'Zona habitual', 'Activo', 'Notas', 'Creado', 'DUI'],
  Despachos:  ['ID despacho', 'Fecha', 'Total pesado (lb)', 'Tara', 'Tara (lb)', 'Total con tara (lb)', 'Transporte N°',
               'Placa', 'Licencia', 'Libras transporte', 'Registrado por', 'Fecha de registro'],
  Usuarios:   ['ID', 'Nombre', 'Usuario', 'Permisos', 'Activo', 'Recibe reportes', 'Correo',
               'Telegram chat ID', 'Creado', 'Último acceso', 'Clave (cifrada)', 'Sal'],
  Registros:  ['ID', 'Fecha', 'Hora', 'Tipo', 'Cortador ID', 'Cortador', 'Zona ID', 'Zona', 'Libras',
               'Anula a', 'Motivo', 'Usuario ID', 'Usuario', 'Dispositivo', 'Registrado en (teléfono)',
               'Sincronizado'],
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
  var req;
  try { req = JSON.parse(e.postData.contents); }
  catch (err) { return json({ ok: false, error: 'Solicitud inválida' }); }

  try {
    var a = req.action;
    if (a === 'ping') return json({ ok: true, version: VERSION });
    if (a === 'login') return json(apiLogin(req));

    var user = validarSesion(req.token);
    if (!user) return json({ ok: false, error: 'SESION', mensaje: 'Sesión vencida. Vuelve a entrar.' });

    switch (a) {
      case 'bootstrap':        return json(apiBootstrap(user));
      case 'sync':             return json(apiSync(user, req));
      case 'resumen':          return json(conPermiso(user, 'reportes', function () { return apiResumen(req.fecha); }));
      case 'listar':           return json(apiListar(user, req.tipo));
      case 'guardarCortador':  return json(conPermiso(user, 'cortadores', function () { return apiGuardarCortador(user, req.datos); }));
      case 'guardarZona':      return json(conPermiso(user, 'zonas', function () { return apiGuardarZona(user, req.datos); }));
      case 'guardarUsuario':   return json(conPermiso(user, 'usuarios', function () { return apiGuardarUsuario(user, req.datos); }));
      case 'guardarConfig':    return json(conPermiso(user, 'config', function () { return apiGuardarConfig(user, req.datos); }));
      case 'nuevaTarifa':      return json(conPermiso(user, 'config', function () { return apiNuevaTarifa(user, req.datos); }));
      case 'despacho':         return json(conPermiso(user, 'registrar', function () { return apiDespacho(user, req.datos || {}); }));
      case 'logout':           cerrarSesion(req.token); return json({ ok: true });
      default:                 return json({ ok: false, error: 'Acción desconocida' });
    }
  } catch (err) {
    bitacora('Sistema', 'Error', String(err && err.stack || err));
    return json({ ok: false, error: 'Error del servidor: ' + err.message });
  }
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
  return {
    ok: true,
    user: publicoUsuario(user),
    config: leerConfig(),
    tarifa: tarifaPara(new Date()),
    zonas: leerZonas(),
    cortadores: leerCortadores(),
    permisosDisponibles: PERMISOS,
    servidor: new Date().toISOString()
  };
}

// ── Sincronización de pesadas ──
function apiSync(user, req) {
  var lista = req.registros || [];
  var resultado = { ok: true, aceptados: [], rechazados: [] };
  if (lista.length && user.permisos.indexOf('registrar') < 0) {
    lista.forEach(function (r) { resultado.rechazados.push({ id: r.id, motivo: 'Sin permiso para registrar' }); });
    return resultado;
  }
  if (lista.length) {
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var sh = hoja('Registros');
      var existentes = {};
      var anulados = {};
      if (sh.getLastRow() > 1) {
        var datos = sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues();
        datos.forEach(function (f) {
          existentes[f[0]] = f[3];
          if (f[3] === 'ANULACION' && f[9]) anulados[f[9]] = true;
        });
      }
      var cortadores = indexar(leerCortadores(), 'id');
      var zonas = indexar(leerZonas(), 'id');
      var max = Number(leerConfig().libras_max || 300);
      var nuevas = [];
      var ahora = new Date();

      lista.forEach(function (r) {
        if (!r.id) return;
        if (existentes[r.id]) { resultado.aceptados.push(r.id); return; }   // ya estaba: no duplicar
        var err = validarRegistro(r, cortadores, zonas, max, existentes, anulados);
        if (err) { resultado.rechazados.push({ id: r.id, motivo: err }); return; }
        var c = cortadores[r.cortadorId] || {};
        var z = zonas[r.zonaId] || {};
        var f = parseFecha(r.fecha);
        nuevas.push([
          r.id, f, r.hora || '', r.tipo === 'ANULACION' ? 'ANULACION' : 'PESADA',
          r.cortadorId, c.nombre || r.cortadorNombre || '', r.zonaId, z.nombre || r.zonaNombre || '',
          r.tipo === 'ANULACION' ? -Math.abs(Number(r.libras || 0)) : Number(r.libras),
          r.anulaA || '', r.motivo || '', user.id, user.nombre, String(r.dispositivo || ''),
          String(r.creado || ''), ahora
        ]);
        existentes[r.id] = r.tipo;
        if (r.tipo === 'ANULACION') anulados[r.anulaA] = true;
        resultado.aceptados.push(r.id);
      });
      if (nuevas.length) {
        sh.getRange(sh.getLastRow() + 1, 1, nuevas.length, nuevas[0].length).setValues(nuevas);
        bitacora(user.usuario, 'Sincronización', nuevas.length + ' registros nuevos');
      }
    } finally {
      lock.releaseLock();
    }
  }
  resultado.zonas = leerZonas();
  resultado.cortadores = leerCortadores();
  resultado.config = leerConfig();
  resultado.tarifa = tarifaPara(new Date());
  resultado.user = publicoUsuario(user);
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

/** Pesadas válidas (excluye las anuladas y las anulaciones). */
function registrosNetos() {
  var sh = hoja('Registros');
  if (sh.getLastRow() < 2) return [];
  var d = sh.getRange(2, 1, sh.getLastRow() - 1, 13).getValues();
  var anuladas = {};
  d.forEach(function (f) { if (f[3] === 'ANULACION') anuladas[f[9]] = true; });
  return d.filter(function (f) { return f[3] === 'PESADA' && !anuladas[f[0]]; })
    .map(function (f) {
      return { id: f[0], fecha: fmt(f[1]), cortadorId: f[4], cortador: f[5], zona: f[7], libras: Number(f[8]), usuario: f[12] };
    });
}

// ── Administración ──
function apiListar(user, tipo) {
  var req = { usuarios: 'usuarios', cortadores: 'cortadores', zonas: 'zonas', tarifas: 'config', config: 'config' }[tipo];
  if (!req) return { ok: false, error: 'Tipo desconocido' };
  if (user.permisos.indexOf(req) < 0) return { ok: false, error: 'No tienes permiso para esta sección.' };
  if (tipo === 'usuarios') return { ok: true, items: leerUsuarios().map(publicoUsuario), permisosDisponibles: PERMISOS };
  if (tipo === 'cortadores') return { ok: true, items: leerCortadores() };
  if (tipo === 'zonas') return { ok: true, items: leerZonas() };
  if (tipo === 'tarifas') return { ok: true, items: leerTarifas().map(function (t) { return { desde: fmt(t.desde), tarifa: t.tarifa, por: t.por }; }) };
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
    sh.appendRow([id].concat(fila).concat([new Date(), dui]));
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
    var fila = [String(d.nombre).trim(), String(d.encargado || '').trim(), d.activa === false ? 'No' : 'Sí', d.principal ? 'Sí' : 'No'];
    if (d.principal && d.activa === false) return { ok: false, error: 'La zona principal debe estar activa.' };
    if (id) {
      var idx = filas.map(function (f) { return f[0]; }).indexOf(id);
      if (idx < 0) return { ok: false, error: 'Zona no encontrada.' };
      sh.getRange(idx + 2, 2, 1, 4).setValues([fila]);
    } else {
      id = siguienteId(filas.map(function (f) { return f[0]; }), 'Z', 2);
      sh.appendRow([id].concat(fila));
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
  var permitidas = { finca_nombre: 1, temporada: 1, hora_reporte: 1, libras_max: 1 };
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
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Despachos');
  var previos = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (f) { if (fmt(f[1]) === fecha) previos[f[0]] = 1; });
  var base = { ok: true, fecha: fecha, total: total, entregas: regs.length, cortadores: Object.keys(cort).length,
    porZona: porZona, porPesador: porPesador, previos: Object.keys(previos).length };
  if (d.soloCalcular) return base;

  var tipo = d.taraTipo === 'lb' ? 'lb' : '%';
  var val = Number(d.taraValor || 0);
  if (!(val >= 0)) return { ok: false, error: 'Tara inválida.' };
  var taraLb = r1(tipo === '%' ? total * val / 100 : val);
  var totalT = r1(total + taraLb);
  var tr = (d.transportes || []).filter(function (t) { return Number(t.libras) > 0; });
  if (!tr.length) return { ok: false, error: 'Agrega al menos un transporte.' };
  var suma = r1(tr.reduce(function (s, t) { return s + Number(t.libras); }, 0));
  if (Math.abs(suma - totalT) > 1) return { ok: false, error: 'Los transportes suman ' + suma + ' lb y el total con tara es ' + totalT + ' lb.' };

  if (!sh) {
    sh = ss.insertSheet('Despachos');
    sh.appendRow(HOJAS.Despachos);
    sh.getRange(1, 1, 1, HOJAS.Despachos.length).setFontWeight('bold').setBackground('#3b2a20').setFontColor('#ffffff').setWrap(true);
    sh.setFrozenRows(1);
  }
  var id = 'D' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmm');
  var tTxt = tipo === '%' ? val + '%' : val + ' lb';
  var filas = tr.map(function (t, i) {
    return [id, parseFecha(fecha), total, tTxt, taraLb, totalT, i + 1, String(t.placa || ''), String(t.licencia || ''), r1(t.libras), user.nombre, new Date()];
  });
  sh.getRange(sh.getLastRow() + 1, 1, filas.length, filas[0].length).setValues(filas);

  var cfg = leerConfig();
  var lineas = function (o) { return Object.keys(o).map(function (k) { return '  ' + k + ': ' + r1(o[k]) + ' lb'; }).join('\n') || '  —'; };
  var txt = cfg.finca_nombre + '\nReporte de pesaje del ' + fecha + '\n\n' +
    'Total pesado: ' + total + ' lb (' + regs.length + ' entregas, ' + base.cortadores + ' cortadores)\n' +
    'Tara: ' + (tipo === '%' ? val + '% = ' : '') + taraLb + ' lb\n' +
    'TOTAL CON TARA: ' + totalT + ' lb\n\nPor zona:\n' + lineas(porZona) + '\n\nPor pesador:\n' + lineas(porPesador) +
    '\n\nTransportes:\n' + tr.map(function (t, i) { return '  ' + (i + 1) + '. Placa ' + t.placa + ' · Licencia ' + t.licencia + ' · ' + r1(t.libras) + ' lb'; }).join('\n') +
    '\n\nRegistrado por ' + user.nombre;
  var correos = leerUsuarios().filter(function (u) { return u.activo && u.recibeReportes && u.correo; }).map(function (u) { return u.correo; });
  var enviado = 'No: ningún usuario con correo y "Recibe reportes"';
  if (correos.length) {
    try { MailApp.sendEmail(correos.join(','), 'Reporte de pesaje ' + fecha + ' · ' + cfg.finca_nombre, txt); enviado = 'Sí, a ' + correos.join(', '); }
    catch (e) { enviado = 'Error al enviar: ' + e.message; }
  }
  bitacora(user.usuario, 'Reporte del día', id + ' · ' + totalT + ' lb · ' + tr.length + ' transporte(s)');
  return { ok: true, id: id, texto: txt, enviado: enviado };
}

function r1(n) { return Math.round(Number(n || 0) * 10) / 10; }

// ───────────────────────── Lectura de hojas ─────────────────────────
function hoja(n) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n);
  if (!sh) throw new Error('Falta la hoja "' + n + '". Ejecuta ☕ Corte de Café → Configurar sistema.');
  return sh;
}

function filasDe(n, cols) {
  var sh = hoja(n);
  return sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
}

function leerConfig() {
  var c = {};
  filasDe('Config', 2).forEach(function (f) { if (f[0]) c[f[0]] = String(f[1]); });
  return c;
}

function leerZonas() {
  return filasDe('Zonas', 5).filter(function (f) { return f[0]; }).map(function (f) {
    return { id: f[0], nombre: f[1], encargado: f[2], activa: f[3] !== 'No', principal: f[4] === 'Sí' };
  });
}

function leerCortadores() {
  return filasDe('Cortadores', 8).filter(function (f) { return f[0]; }).map(function (f) {
    return { id: f[0], nombre: f[1], telefono: String(f[2]), zonaId: f[3], activo: f[4] !== 'No', notas: f[5], dui: String(f[7] || '') };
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
  return Utilities.formatDate(new Date(d), TZ, 'yyyy-MM-dd');
}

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
