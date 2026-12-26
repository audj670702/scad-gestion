// =====================================================
// backend/gestionAdmin.web.js · v0.8.4
// SCaD GESTIÓN · Panel de la EO (administración)
// v0.4.3: el requerimiento de la biblioteca guarda su instancia; su categoría se toma de esa instancia (la categoría ya no se elige).
// v0.4.2: cada renglón recibe su folio de registro dentro del folio del proyecto (GES-0022-R001).
// v0.4.0: sin plantillas de checklist. La parrilla de requerimientos se construye
//         en cada proyecto (renglones de GES_ProyectoRequerimientos) desde la biblioteca
//         y el catálogo de tipos. Alta, edición y baja lógica sólo por ADM con bloque
//         PROYECTOS, en cualquier momento. VIABLE exige al menos un renglón aplicable.
//         Fecha por omisión de un renglón nuevo: fecha del expediente − 15 días (piso: hoy).
// v0.3.0: la fecha compromiso del expediente (proyecto) es obligatoria desde el alta.
//         Alerta en pendientes[] a 15 días del vencimiento del expediente. Se quitan
//         plazoDias (plantilla) y plazoDiasSugerido (biblioteca).
// v0.2.4: un proyecto puede tener varias instancias otorgantes (otorgantes[]),
//         cada una con aportación (informativa) y resultado propio
//         (Pendiente / Expediente entregado / Otorgado / No otorgado).
//         El momento del proyecto sigue siendo uno y lo valida el ADM.
// v0.2.3: sin advertencias de tipo del editor de Wix (anotaciones JSDoc);
//         sin cambios de comportamiento.
// v0.2.2: anotación al crear o editar un proyecto (queda en Seguimiento).
// v0.2.1: instancias con dos papeles (otorga el beneficio / participa en la
//         integración del expediente); enlace formal de contacto (sin
//         usuario) para la que otorga; valor del proyecto (MXN).
// v0.2.0: panel en tres bloques con alcance por ADM (USUARIOS, PROYECTOS,
//         CONFIGURACION) configurado por el admPrincipal; un ADM nuevo
//         empieza sin bloques. Bloque Proyectos: crear, asignar/reasignar
//         responsable y validar momentos (fases). Pendientes de
//         validación calculados (expediente listo para validar).
// v0.1.0: catálogos, modo por rol, instancias, biblioteca y
//         asignación de roles con la regla del admPrincipal.
// =====================================================
// Lo llama la página Velo del panel de GESTION (/panel-gestion) con la
// sesión real de Wix.
//   - admPrincipal (y admSys, soporte SCaD): los tres bloques.
//   - Otros ADM: sólo los bloques que el admPrincipal les habilite.
//   - Exclusivo del admPrincipal: alcance de los ADM, dar/quitar ADM,
//     roles y modos, conectar/desconectar Drive.
// Las lecturas del estado son comunes a los ADM; las acciones se validan
// por bloque en el backend.
// Reutiliza SYS: validación del administrador y carpetas Drive
// (backend/sysGoogleDrive), etiquetas y asignación de roles (backend/sys.web).
//
// Colecciones:
//   GES_Catalogos       catalogo = TIPO_PROYECTO | TIPO_DOCUMENTO | ROL_MODO | ADM_ALCANCE
//   GES_Instancias      otorga / integra (papeles; al menos uno)
//                       enlaceFormal* = contacto formal (no es usuario) · otorga
//                       enlacesUsrIds = enlaces operativos (rol modo CLIENTE) · integra
//   GES_Requerimientos  biblioteca común (todos los proyectos la ven)
//   GES_Proyectos       estatus inicial e historial en Seguimiento · valor (MXN, opcional)
//                       otorgantes = [{ instanciaId, aportacion, resultado, fechaResultado, nota }]
//                       instanciaOtorganteId = el primero (compatibilidad)
//   GES_ProyectoRequerimientos  parrilla de cada proyecto (renglones; baja lógica con activo=false)
//   SCaD_Seguimiento    entidad = PROYECTO
//   SCaD_USR (lectura)
// =====================================================

import { Permissions, webMethod } from 'wix-web-module';
import { currentMember } from 'wix-members-backend';
import wixData from 'wix-data';
import { gestionDriveProgramacion, gestionGuardarDriveProgramacion, gestionMinutaDesdePanel, gestionCargaDesdePanel, gestionCambiarModelo, estatusActual, estatusPorProyecto, modeloProyecto, hitosPorProyectos, ESTATUS_PROYECTO, instanciasConsultaProyecto, congelarConsultaProyecto, gestionSegDesdePanel, gestionMapSeguimientosPanel } from 'backend/gestionCore';
import { sysDriveResolverAdmin, sysDriveEstado, sysDriveAsegurarCarpeta, sysDriveCarpetaGestion, sysDrivePickerGestion } from 'backend/sysGoogleDrive';
import { sysGetEORoleLabels, sysSaveEORoleLabels, sysSetEOUserRoles, sysPreRegisterEOUser, sysSetEOUserActive } from 'backend/sys.web';

const VERSION = 'GESTION_ADMIN_v0.8.4';
const APP = 'GESTION';
const OPT = { suppressAuth: true };
const C = {
  CAT: 'GES_Catalogos',
  INS: 'GES_Instancias',
  REQ: 'GES_Requerimientos',
  PRY: 'GES_Proyectos',
  PRQ: 'GES_ProyectoRequerimientos',
  SEG: 'SCaD_Seguimiento',
  USR: 'SCaD_USR'
};
const CATALOGOS_EDITABLES = ['TIPO_PROYECTO', 'TIPO_DOCUMENTO'];
const CATALOGO_ROL_MODO = 'ROL_MODO';
const CATALOGO_ALCANCE = 'ADM_ALCANCE';
const BLOQUES = ['USUARIOS', 'PROYECTOS', 'CONFIGURACION', 'DOCUMENTAL'];

// ── Resultados independientes de las instancias otorgantes ──
const RESULTADOS = {
  PENDIENTE: 'Pendiente',
  ENTREGADO: 'Expediente entregado',
  OTORGADO: 'Otorgado',
  NO_OTORGADO: 'No otorgado'
};
const MODOS = ['CLIENTE', 'EJECUTIVO'];        // sin modo asignado = OPERACION

// Fechas del expediente y de sus renglones (días).
const DIA_MS = 86400000;
const DIAS_ANTES_REQ = 15;          // renglón: fecha del expediente − 15 días (piso: hoy)
const DIAS_ALERTA_EXPEDIENTE = 15;  // expediente: alerta a 15 días del vencimiento

const CATEGORIAS = [1, 2, 3];   // 1 otorga · 2 intermedia · 3 gestora
function categoriaValida(v, mensaje = 'Elige la categoría del requerimiento (1, 2 o 3).') {
  const n = Number(v);
  if (!CATEGORIAS.includes(n)) throw new Error(mensaje);
  return n;
}
function categoriaDeRequerimiento(req) {
  const n = Number(req.categoria);
  if (!CATEGORIAS.includes(n)) throw new Error('El requerimiento no tiene categoría. Edítalo en la biblioteca.');
  return n;
}

// Catálogo inicial sugerido (editable; sólo se carga si el catálogo está vacío).
const SEMILLA = {
  TIPO_PROYECTO: [
    'Obra pública', 'Programa', 'Servicio', 'Evento',
    'Convenio o instrumento jurídico', 'Adquisición', 'Otro'
  ],
  TIPO_DOCUMENTO: [
    'Oficio', 'Dictamen técnico', 'Suficiencia presupuestal', 'Permiso o licencia',
    'Proyecto ejecutivo', 'Estudio o diagnóstico', 'Acta', 'Convenio',
    'Padrón o listado', 'Otro'
  ]
};

// ── Utilidades ───────────────────────────────────────────────
function clean(v) { return String(v ?? '').trim(); }
function upper(v, max = 30) { return clean(v).toUpperCase().slice(0, max); }
function texto(v, max) { return clean(v).slice(0, max); }
function entero(v, min, max, porDefecto = 0) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return porDefecto;
  return Math.min(max, Math.max(min, n));
}
// El valor del proyecto es la suma de las aportaciones de las instancias otorgantes.
// Sin aportaciones, el valor es null. El valor que mande el panel se ignora.
function valorDeOtorgantes(otorgantes) {
  const ap = (otorgantes || []).map(o => o.aportacion).filter(a => Number.isFinite(a));
  return ap.length ? Math.round(ap.reduce((t, a) => t + a, 0) * 100) / 100 : null;
}

function monto(v) {
  if (v === null || v === undefined || clean(v) === '') return null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) throw new Error('El valor del proyecto debe ser una cantidad positiva en pesos.');
  return Math.round(n * 100) / 100;
}
// Fecha compromiso obligatoria (yyyy-mm-dd del panel). Devuelve Date a mediodía local.
function fechaObligatoria(v, mensaje = 'La fecha compromiso del expediente es obligatoria.') {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(v));
  if (!m) throw new Error(mensaje);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  if (Number.isNaN(d.getTime())) throw new Error(mensaje);
  return d;
}
function inicioDia(d = new Date()) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
const fechaLarga = d => new Date(d).toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'long', year: 'numeric' });
const pesos = n => (n === null || n === undefined) ? 'sin valor' : `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function rolesDe(v) { return (Array.isArray(v) ? v : []).map(r => upper(r)).filter(Boolean); }
function claveDesde(etiqueta) {
  return clean(etiqueta)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'ITEM';
}
function respuestaError(error, porDefecto) {
  console.error(VERSION, error?.code || '', error?.message || error);
  return { ok: false, code: error?.code || 'GESTION_ADMIN_ERROR', mensaje: error?.message || porDefecto };
}

async function todos(query) {
  let r = await query.limit(1000).find(OPT);
  const items = [...r.items];
  while (r.hasNext()) { r = await r.next(); items.push(...r.items); }
  return items;
}

// opciones = { soloPrincipal?: true, bloque?: 'USUARIOS'|'PROYECTOS'|'CONFIGURACION' }
async function contexto(codigoEO, opciones = /** @type {any} */ ({})) {
  let member = null;
  try { member = await currentMember.getMember(); } catch (_) { member = null; }
  const memberId = clean(member?._id);
  if (!memberId) throw new Error('Debes iniciar sesión.');
  const ctx = /** @type {any} */ (await sysDriveResolverAdmin(APP, codigoEO, memberId, { soloPrincipal: opciones.soloPrincipal === true }));
  const base = { ...ctx, memberId, eoId: clean(ctx.eo._id), codigoEO: clean(ctx.eo.codigoEO) };
  const esAdmSys = refIdDe(ctx.eo.admSys) === clean(ctx.usr._id);
  const bloques = ctx.esPrincipal ? [...BLOQUES] : esAdmSys ? [...BLOQUES.filter(b=>b!=='DOCUMENTAL'), ...(await alcanceDe(base.eoId,clean(ctx.usr._id))).filter(b=>b==='DOCUMENTAL')] : await alcanceDe(base.eoId, clean(ctx.usr._id));
  if (opciones.bloque && !bloques.includes(opciones.bloque)) {
    const e = /** @type {any} */ (new Error('No tienes habilitado este bloque del panel. Solicítalo al administrador principal.'));
    e.code = 'SIN_ALCANCE';
    throw e;
  }
  return { ...base, esAdmSys, bloques };
}

function refIdDe(v) {
  if (!v) return '';
  if (typeof v === 'object') return clean(v._id || v.id);
  return clean(v);
}

async function alcanceDe(eoId, usrId) {
  const r = await wixData.query(C.CAT).eq('eoId', eoId).eq('catalogo', CATALOGO_ALCANCE).eq('clave', usrId).limit(1).find(OPT);
  const it = r.items[0];
  if (!it || it.activo === false) return [];
  return clean(it.etiqueta).split(',').map(x => upper(x)).filter(x => BLOQUES.includes(x));
}

async function alcancesDeEO(eoId) {
  const items = await todos(wixData.query(C.CAT).eq('eoId', eoId).eq('catalogo', CATALOGO_ALCANCE));
  const mapa = {};
  for (const it of items) {
    mapa[clean(it.clave)] = it.activo === false ? [] : clean(it.etiqueta).split(',').map(x => upper(x)).filter(x => BLOQUES.includes(x));
  }
  return mapa;
}

function nombreUsr(u) { return clean(u?.nombreCompleto || u?.nombreVisible || u?.nombre || u?.email); }

async function seguimiento(ctx, { entidadId, folio, tipo, nota, estadoAnterior = '', estadoNuevo = '', visibleCliente = false, referenciaId = '', referenciaEtiqueta = '' }) {
  await wixData.insert(C.SEG, {
    app: APP,
    eoId: ctx.eoId,
    codigoEO: ctx.codigoEO,
    entidad: 'PROYECTO',
    entidadId: clean(entidadId),
    folioEntidad: clean(folio),
    referenciaId: clean(referenciaId),
    referenciaEtiqueta: clean(referenciaEtiqueta),
    tipo,
    estadoAnterior,
    estadoNuevo,
    nota: texto(nota, 2000),
    visibleCliente: visibleCliente === true,
    autorUsrId: clean(ctx.usr._id),
    autorMemberId: ctx.memberId,
    autorNombre: nombreUsr(ctx.usr),
    autorTipo: 'STAFF',
    registradoEnNombreDe: '',
    archivoIds: [],
    fechaRegistro: new Date(),
    activo: true
  }, OPT);
}

async function itemDeEO(coleccion, id, ctx) {
  const item = id ? await wixData.get(coleccion, clean(id), OPT) : null;
  if (!item || clean(item.eoId) !== ctx.eoId) {
    const e = /** @type {any} */ (new Error('El registro no existe o no pertenece a esta Empresa Operadora.'));
    e.code = 'FUERA_DE_EO';
    throw e;
  }
  return item;
}

async function claveUnica(coleccion, ctx, base, filtroExtra = /** @type {any} */ ({})) {
  let q = wixData.query(coleccion).eq('eoId', ctx.eoId);
  for (const [k, v] of Object.entries(filtroExtra)) q = q.eq(k, v);
  const existentes = new Set((await todos(q)).map(x => clean(x.clave)));
  let clave = base;
  let n = 2;
  while (existentes.has(clave)) clave = `${base.slice(0, 36)}_${n++}`;
  return clave;
}

// ── Roles y modos ────────────────────────────────────────────
async function rolesConfigurables(ctx) {
  const r = /** @type {any} */ (await sysGetEORoleLabels({ app: APP, codigoEO: ctx.codigoEO }));
  if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible leer los roles de la EO.');
  const letras = Array.isArray(r.roles) ? r.roles.map(x => upper(x)) : [];
  const fuente = [r.etiquetas, r.labels, r.etiquetasRoles].find(x => x && typeof x === 'object' && !Array.isArray(x));
  const etiquetas = fuente || {};
  return letras.map(rol => ({ rol, etiqueta: clean(etiquetas[rol]) || `Rol ${rol}` }));
}

async function modosPorRol(ctx) {
  const items = await todos(wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', CATALOGO_ROL_MODO));
  const modos = {};
  for (const it of items) {
    if (it.activo !== false && MODOS.includes(upper(it.etiqueta))) modos[upper(it.clave)] = upper(it.etiqueta);
  }
  return modos; // { A: 'EJECUTIVO', B: 'CLIENTE' }
}

// Modo de un usuario según sus roles (misma regla de NEXUS).
export function gestionModoDeRoles(roles, modos) {
  const rs = rolesDe(roles);
  if (rs.includes('ADM')) return 'ADM';
  if (rs.some(r => modos[r] === 'CLIENTE')) return 'CLIENTE';
  if (rs.some(r => modos[r] === 'EJECUTIVO')) return 'EJECUTIVO';
  return 'OPERACION';
}

// ── Mapas de salida ──────────────────────────────────────────
const mapCatalogo = x => ({ id: x._id, catalogo: upper(x.catalogo), clave: clean(x.clave), etiqueta: clean(x.etiqueta), orden: Number(x.orden) || 0, activo: x.activo !== false });
const mapInstancia = x => ({
  id: x._id, clave: clean(x.clave), nombre: clean(x.nombre), siglas: clean(x.siglas),
  // Registros previos a v0.2.1 sin papeles: se tratan como instancia de integración.
  otorga: x.otorga === true,
  integra: x.integra === true || (x.otorga !== true && x.integra !== false),
  enlaceFormal: {
    nombre: clean(x.enlaceFormalNombre), cargo: clean(x.enlaceFormalCargo),
    telefono: clean(x.enlaceFormalTelefono), email: clean(x.enlaceFormalEmail)
  },
  enlacesUsrIds: Array.isArray(x.enlacesUsrIds) ? x.enlacesUsrIds : [],
  categoria: CATEGORIAS.includes(Number(x.categoria)) ? Number(x.categoria) : null,
  activo: x.activo !== false
});
const mapRequerimiento = x => ({ id: x._id, clave: clean(x.clave), etiqueta: clean(x.etiqueta), descripcion: clean(x.descripcion), tipoDocumentoClave: clean(x.tipoDocumentoClave), instanciaId: clean(x.instanciaId), categoria: CATEGORIAS.includes(Number(x.categoria)) ? Number(x.categoria) : null, activo: x.activo !== false });
// Otorgantes del proyecto (registros previos a v0.2.4: sólo instanciaOtorganteId).
function otorgantesDe(p) {
  const lista = Array.isArray(p?.otorgantes) && p.otorgantes.length
    ? p.otorgantes
    : (clean(p?.instanciaOtorganteId) ? [{ instanciaId: clean(p.instanciaOtorganteId) }] : []);
  return lista.map(o => ({
    instanciaId: clean(o?.instanciaId),
    aportacion: Number.isFinite(o?.aportacion) ? o.aportacion : null,
    resultado: RESULTADOS[upper(o?.resultado)] ? upper(o.resultado) : 'PENDIENTE',
    fechaResultado: o?.fechaResultado || null,
    nota: clean(o?.nota)
  })).filter(o => o.instanciaId);
}

// Valida la lista que manda el panel: [{ instanciaId, aportacion }]. Conserva
// el resultado de los otorgantes que ya estaban.
async function otorgantesValidos(ctx, entrada, anteriores = []) {
  const lista = Array.isArray(entrada) ? entrada.slice(0, 20) : [];
  const vistos = new Set();
  const salida = [];
  const instancias = await todos(wixData.query(C.INS).eq('eoId', ctx.eoId));
  for (const o of lista) {
    const id = clean(o?.instanciaId);
    if (!id || vistos.has(id)) continue;
    const ins = instancias.find(x => clean(x._id) === id);
    if (!ins || ins.activo === false || !mapInstancia(ins).otorga) throw new Error('Cada instancia otorgante debe estar activa y marcada como "otorga el beneficio".');
    vistos.add(id);
    const previo = anteriores.find(a => a.instanciaId === id);
    salida.push({
      instanciaId: id,
      aportacion: monto(o?.aportacion),
      resultado: previo ? previo.resultado : 'PENDIENTE',
      fechaResultado: previo ? previo.fechaResultado : null,
      nota: previo ? previo.nota : ''
    });
  }
  if (!salida.length) throw new Error('Elige al menos una instancia que otorga el beneficio.');
  return salida;
}

function mapProyecto(p, r, eventoEstatus, consultaIds) {
  const resumen = r || { total: 0, aplicables: 0, validados: 0, entregados: 0, observados: 0 };
  const estatus = estatusActual(p, eventoEstatus);
  const pendientes = [];
  if (!clean(p.responsableUsrId)) pendientes.push('Sin responsable asignado.');
  const otorgantes = otorgantesDe(p);
  // Alerta del expediente: a 15 días o menos de su fecha compromiso, mientras no esté completo.
  const completo = resumen.aplicables > 0 && resumen.validados === resumen.aplicables;
  if (p.fechaCompromiso && !completo) {
    const dias = Math.round((inicioDia(new Date(p.fechaCompromiso)) - inicioDia()) / DIA_MS);
    if (dias < 0) pendientes.push(`Expediente vencido desde ${fechaLarga(p.fechaCompromiso)}: revisar avance.`);
    else if (dias <= DIAS_ALERTA_EXPEDIENTE) pendientes.push(`Faltan ${dias} día(s) para integrar el expediente (${fechaLarga(p.fechaCompromiso)}): revisar avance.`);
  }
  const conAportacion = otorgantes.filter(o => o.aportacion !== null);
  return {
    id: p._id,
    folio: clean(p.folio),
    nombre: clean(p.nombre),
    descripcion: clean(p.descripcion),
    tipoProyectoClave: clean(p.tipoProyectoClave),
    responsableUsrId: clean(p.responsableUsrId),
    responsableNombre: clean(p.responsableNombre),
    instanciaOtorganteId: otorgantes[0]?.instanciaId || '',
    otorgantes,
    instanciasConsultaIds: consultaIds || [],
    consultaProyectoDefinida:p.consultaProyectoDefinida===true,
    aportaciones: conAportacion.length ? conAportacion.reduce((t, o) => t + o.aportacion, 0) : null,
    valor: Number.isFinite(p.valor) ? p.valor : null,
    fechaCompromiso: p.fechaCompromiso || null,
    estatus,
    driveFolderId: clean(p.driveFolderId),
    driveFolderNombre: clean(p.driveFolderNombre),
    driveRepositorioId: clean(p.driveRepositorioId),
    driveFolderSeleccionada: p.driveFolderSeleccionada === true,
    fechaAlta: p.fechaAlta || null,
    fechaActualizacion: p.fechaActualizacion || null,
    activo: p.activo !== false,
    checklist: resumen,
    pendientes
  };
}

// =====================================================
// ESTADO COMPLETO DEL PANEL
// =====================================================
// datos = { codigoEO } → todo lo que el panel necesita para pintar
export const gestionAdminEstado = webMethod(Permissions.SiteMember, async ({ codigoEO = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO);
    /** @type {any[]} */
    const resultados = await Promise.all([
      todos(wixData.query(C.CAT).eq('eoId', ctx.eoId).ascending('orden')),
      todos(wixData.query(C.INS).eq('eoId', ctx.eoId).ascending('nombre')),
      todos(wixData.query(C.REQ).eq('eoId', ctx.eoId).ascending('etiqueta')),
      todos(wixData.query(C.USR).eq('app', APP).eq('enteOperador', clean(ctx.eo.codigoContexto))),
      rolesConfigurables(ctx),
      modosPorRol(ctx),
      alcancesDeEO(ctx.eoId),
      todos(wixData.query(C.PRY).eq('eoId', ctx.eoId).descending('fechaAlta')),
      todos(wixData.query(C.PRQ).eq('eoId', ctx.eoId).eq('activo', true)),
      sysDriveEstado(ctx.eoId).catch(() => ({ conectado: false }))
    ]);
    const [catalogos, instancias, requerimientos, usrs, roles, modos, alcances, proyectos, checklist, drive] = resultados;
    const principalId = refIdDe(ctx.eo.admPrincipal);
    const admSysId = refIdDe(ctx.eo.admSys);
    const usuarios = usrs.filter(u => !(clean(u._id) === admSysId && clean(u._id) !== principalId)).map(u => {
      const rs = rolesDe(u.roles);
      const esPrincipal = clean(u._id) === principalId;
      return {
        id: u._id,
        nombre: nombreUsr(u),
        email: clean(u.email).toLowerCase(),
        roles: rs,
        activo: u.activo === true,
        modo: gestionModoDeRoles(u.roles, modos),
        esPrincipal,
        bloques: rs.includes('ADM') ? (esPrincipal ? [...BLOQUES] : (alcances[clean(u._id)] || [])) : []
      };
    });
    const resumen = {};
    for (const it of checklist) {
      const k = clean(it.proyectoId);
      const r = resumen[k] || (resumen[k] = { total: 0, aplicables: 0, validados: 0, entregados: 0, observados: 0 });
      r.total++;
      const est = upper(it.estado);
      if (est !== 'NO_APLICA') r.aplicables++;
      if (est === 'VALIDADO') r.validados++;
      if (est === 'ENTREGADO') r.entregados++;
      if (est === 'OBSERVADO') r.observados++;
    }
    const estatus = await estatusPorProyecto(ctx.eoId);
    const consultaPorProyecto=new Map(await Promise.all(proyectos.map(async p=>[clean(p._id),await instanciasConsultaProyecto(ctx,p,checklist.filter(r=>clean(r.proyectoId)===clean(p._id)))])));
    return {
      ok: true,
      version: VERSION,
      eo: {
        codigoEO: ctx.codigoEO,
        nombre: clean(ctx.eo.nombreVisible || ctx.eo.nombre),
        limiteProyectos: Number.isInteger(ctx.eo.limiteProyectos) ? ctx.eo.limiteProyectos : null
      },
      yo: { usrId: clean(ctx.usr._id), nombre: nombreUsr(ctx.usr), email: clean(ctx.usr.email).toLowerCase(), esPrincipal: ctx.esPrincipal === true, esAdmSys: ctx.esAdmSys === true, bloques: ctx.bloques },
      estatusProyecto: ESTATUS_PROYECTO, resultadosOtorgante: RESULTADOS,
      roles: roles.map(r => ({ ...r, modo: modos[r.rol] || 'OPERACION' })),
      catalogos: catalogos.filter(x => CATALOGOS_EDITABLES.includes(upper(x.catalogo))).map(mapCatalogo),
      instancias: instancias.map(mapInstancia),
      requerimientos: requerimientos.map(mapRequerimiento),
      proyectos: proyectos.filter(p => p.activo !== false)
        .map(p => mapProyecto(p, resumen[clean(p._id)], estatus.get(clean(p._id)),consultaPorProyecto.get(clean(p._id)))),
      proyectosInactivos: proyectos.filter(p => p.activo === false)
        .map(p => ({ id: p._id, folio: clean(p.folio), nombre: clean(p.nombre), activo: false })),
      driveConectado: drive?.conectado === true,
      usuarios
    };
  } catch (error) {
    return respuestaError(error, 'No fue posible cargar el panel de GESTION.');
  }
});

// =====================================================
// ROLES · modo por rol y asignación (atribuciones de dueño)
// =====================================================
// datos = { codigoEO, etiquetas?: { A: 'Directivo', B: 'Enlace' }, modos: { A: 'EJECUTIVO', B: 'CLIENTE', C: '' } }
// Sólo admPrincipal. Las etiquetas se guardan con la función existente de SYS.
export const gestionAdminGuardarModosRol = webMethod(Permissions.SiteMember, async ({ codigoEO = '', etiquetas = /** @type {any} */ (null), modos = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { soloPrincipal: true });
    if (etiquetas && typeof etiquetas === 'object' && !Array.isArray(etiquetas)) {
      const r = /** @type {any} */ (await sysSaveEORoleLabels({ app: APP, codigoEO: ctx.codigoEO, etiquetas }));
      if (!r?.ok) return { ok: false, code: r?.code || 'ETIQUETAS', mensaje: r?.mensaje || 'SYS rechazó las etiquetas de los roles.' };
    }
    const validos = new Set((await rolesConfigurables(ctx)).map(r => r.rol));
    const actuales = await todos(wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', CATALOGO_ROL_MODO));
    const ahora = new Date();
    for (const [rolRaw, modoRaw] of Object.entries(modos || {})) {
      const rol = upper(rolRaw);
      const modo = upper(modoRaw);
      if (!validos.has(rol)) continue;
      if (modo && !MODOS.includes(modo)) throw new Error(`Modo no válido para el rol ${rol}.`);
      const existente = actuales.find(x => upper(x.clave) === rol);
      if (existente) {
        await wixData.update(C.CAT, { ...existente, etiqueta: modo, activo: !!modo, fechaActualizacion: ahora }, OPT);
      } else if (modo) {
        await wixData.insert(C.CAT, {
          eoId: ctx.eoId, codigoEO: ctx.codigoEO, catalogo: CATALOGO_ROL_MODO,
          clave: rol, etiqueta: modo, orden: 0, activo: true, fechaCreacion: ahora, fechaActualizacion: ahora
        }, OPT);
      }
    }
    return { ok: true, mensaje: 'Roles actualizados.', modos: await modosPorRol(ctx) };
  } catch (error) {
    return respuestaError(error, 'No fue posible guardar los modos por rol.');
  }
});

// datos = { codigoEO, usrId, roles: ['USU','A', ...] }
// Bloque USUARIOS. Dar o quitar ADM: sólo admPrincipal. Al quitar ADM se
// retira su alcance; un ADM nuevo empieza sin bloques.
export const gestionAdminAsignarRoles = webMethod(Permissions.SiteMember, async ({ codigoEO = '', usrId = '', roles = /** @type {any} */ ([]) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'USUARIOS' });
    const usr = await wixData.get(C.USR, clean(usrId), OPT);
    if (!usr || upper(usr.app) !== APP || clean(usr.enteOperador) !== clean(ctx.eo.codigoContexto)) {
      throw new Error('El usuario no pertenece a esta Empresa Operadora.');
    }
    const teniaAdm = rolesDe(usr.roles).includes('ADM');
    const tendraAdm = rolesDe(roles).includes('ADM');
    if (teniaAdm !== tendraAdm && ctx.esPrincipal !== true) {
      const e = /** @type {any} */ (new Error('Sólo el administrador principal (dueño de la app) puede asignar o quitar el rol ADM.'));
      e.code = 'SOLO_PRINCIPAL';
      throw e;
    }
    const r = /** @type {any} */ (await sysSetEOUserRoles({ app: APP, codigoEO: ctx.codigoEO, usrId: clean(usrId), roles: rolesDe(roles) }));
    if (!r?.ok) return { ok: false, code: r?.code || 'ROLES', mensaje: r?.mensaje || 'SYS rechazó la asignación de roles.' };
    if (teniaAdm !== tendraAdm) await guardarAlcance(ctx, clean(usrId), []);
    const extra = (!teniaAdm && tendraAdm) ? ' El nuevo ADM no tiene bloques habilitados; asígnalos en su alcance.' : '';
    return { ok: true, mensaje: (r.mensaje || 'Roles actualizados.') + extra };
  } catch (error) {
    return respuestaError(error, 'No fue posible asignar los roles.');
  }
});

async function guardarAlcance(ctx, usrId, bloques) {
  const lista = [...new Set((bloques || []).map(b => upper(b)).filter(b => BLOQUES.includes(b)))];
  const r = await wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', CATALOGO_ALCANCE).eq('clave', usrId).limit(1).find(OPT);
  const ahora = new Date();
  if (r.items[0]) {
    await wixData.update(C.CAT, { ...r.items[0], etiqueta: lista.join(','), activo: lista.length > 0, fechaActualizacion: ahora }, OPT);
  } else if (lista.length) {
    await wixData.insert(C.CAT, {
      eoId: ctx.eoId, codigoEO: ctx.codigoEO, catalogo: CATALOGO_ALCANCE,
      clave: usrId, etiqueta: lista.join(','), orden: 0, activo: true, fechaCreacion: ahora, fechaActualizacion: ahora
    }, OPT);
  }
  return lista;
}

// datos = { codigoEO, usrId, bloques: ['USUARIOS','PROYECTOS','CONFIGURACION'] }  (sólo admPrincipal)
export const gestionAdminGuardarAlcance = webMethod(Permissions.SiteMember, async ({ codigoEO = '', usrId = '', bloques = /** @type {any} */ ([]) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { soloPrincipal: true });
    const usr = await wixData.get(C.USR, clean(usrId), OPT);
    if (!usr || upper(usr.app) !== APP || clean(usr.enteOperador) !== clean(ctx.eo.codigoContexto)) {
      throw new Error('El usuario no pertenece a esta Empresa Operadora.');
    }
    if (!rolesDe(usr.roles).includes('ADM')) throw new Error('El alcance sólo aplica a usuarios con rol ADM.');
    if (clean(usr._id) === refIdDe(ctx.eo.admPrincipal)) throw new Error('El administrador principal siempre tiene los tres bloques.');
    const lista = await guardarAlcance(ctx, clean(usr._id), bloques);
    return { ok: true, mensaje: lista.length ? 'Alcance actualizado.' : 'El ADM quedó sin bloques habilitados.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible guardar el alcance.');
  }
});

// =====================================================
// CATÁLOGOS · tipos de proyecto y tipos de documento
// =====================================================
// datos = { codigoEO, item: { id?, catalogo, etiqueta, orden? } }
// Renombrar sí; la clave no cambia (no se altera el significado).
export const gestionAdminGuardarCatalogo = webMethod(Permissions.SiteMember, async ({ codigoEO = '', item = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'CONFIGURACION' });
    const etiqueta = texto(item.etiqueta, 120);
    if (!etiqueta) throw new Error('Escribe la etiqueta.');
    const ahora = new Date();
    if (item.id) {
      const actual = await itemDeEO(C.CAT, item.id, ctx);
      if (!CATALOGOS_EDITABLES.includes(upper(actual.catalogo))) throw new Error('Ese catálogo no se edita aquí.');
      const saved = await wixData.update(C.CAT, { ...actual, etiqueta, orden: entero(item.orden, 0, 9999, actual.orden || 0), fechaActualizacion: ahora }, OPT);
      return { ok: true, mensaje: 'Catálogo actualizado.', item: mapCatalogo(saved) };
    }
    const catalogo = upper(item.catalogo);
    if (!CATALOGOS_EDITABLES.includes(catalogo)) throw new Error('Catálogo no válido.');
    const clave = await claveUnica(C.CAT, ctx, claveDesde(etiqueta), { catalogo });
    const saved = await wixData.insert(C.CAT, {
      eoId: ctx.eoId, codigoEO: ctx.codigoEO, catalogo, clave, etiqueta,
      orden: entero(item.orden, 0, 9999, 0), activo: true, fechaCreacion: ahora, fechaActualizacion: ahora
    }, OPT);
    return { ok: true, mensaje: 'Elemento agregado.', item: mapCatalogo(saved) };
  } catch (error) {
    return respuestaError(error, 'No fue posible guardar el catálogo.');
  }
});

// datos = { codigoEO }  → carga el catálogo inicial sugerido sólo en los catálogos vacíos
export const gestionAdminCargarCatalogoInicial = webMethod(Permissions.SiteMember, async ({ codigoEO = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'CONFIGURACION' });
    const ahora = new Date();
    let agregados = 0;
    for (const catalogo of CATALOGOS_EDITABLES) {
      const existentes = await todos(wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', catalogo));
      if (existentes.length) continue;
      const items = SEMILLA[catalogo].map((etiqueta, i) => ({
        eoId: ctx.eoId, codigoEO: ctx.codigoEO, catalogo, clave: claveDesde(etiqueta), etiqueta,
        orden: (i + 1) * 10, activo: true, fechaCreacion: ahora, fechaActualizacion: ahora
      }));
      await wixData.bulkInsert(C.CAT, items, OPT);
      agregados += items.length;
    }
    return { ok: true, agregados, mensaje: agregados ? `Se cargaron ${agregados} elementos sugeridos.` : 'Los catálogos ya tenían elementos; no se cargó nada.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible cargar el catálogo inicial.');
  }
});

// =====================================================
// INSTANCIAS · dependencias y sus enlaces
// =====================================================
// datos = { codigoEO, item: { id?, nombre, siglas?, enlacesUsrIds: [] } }
// Los enlaces deben ser usuarios activos de la EO con un rol en modo CLIENTE.
export const gestionAdminGuardarInstancia = webMethod(Permissions.SiteMember, async ({ codigoEO = '', item = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'CONFIGURACION' });
    const nombre = texto(item.nombre, 160);
    if (!nombre) throw new Error('Escribe el nombre de la instancia.');
    const siglas = texto(item.siglas, 30);
    const categoria = categoriaValida(item.categoria, 'Elige la categoría de la instancia (1, 2 o 3).');
    const otorga = item.otorga === true;
    const integra = item.integra === true;
    if (!otorga && !integra) throw new Error('Marca al menos un papel: otorga el beneficio o participa en la integración del expediente.');
    const ef = item.enlaceFormal || {};
    const formal = otorga ? {
      enlaceFormalNombre: texto(ef.nombre, 160),
      enlaceFormalCargo: texto(ef.cargo, 160),
      enlaceFormalTelefono: texto(ef.telefono, 40),
      enlaceFormalEmail: texto(ef.email, 160).toLowerCase()
    } : { enlaceFormalNombre: '', enlaceFormalCargo: '', enlaceFormalTelefono: '', enlaceFormalEmail: '' };
    if (formal.enlaceFormalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formal.enlaceFormalEmail)) throw new Error('El correo del enlace formal no es válido.');
    const pedidos = integra ? [...new Set((Array.isArray(item.enlacesUsrIds) ? item.enlacesUsrIds : []).map(clean).filter(Boolean))] : [];
    let enlacesUsrIds = [];
    if (pedidos.length) {
      const modos = await modosPorRol(ctx);
      const usrs = await todos(wixData.query(C.USR).eq('app', APP).eq('enteOperador', clean(ctx.eo.codigoContexto)).hasSome('_id', pedidos));
      const validos = usrs.filter(u => u.activo === true && gestionModoDeRoles(u.roles, modos) === 'CLIENTE').map(u => clean(u._id));
      const rechazados = pedidos.filter(id => !validos.includes(id));
      if (rechazados.length) throw new Error('Algún enlace no es un usuario activo de la EO con un rol en modo Cliente.');
      enlacesUsrIds = validos;
    }
    const ahora = new Date();
    if (item.id) {
      const actual = await itemDeEO(C.INS, item.id, ctx);
      const saved = await wixData.update(C.INS, { ...actual, nombre, siglas, categoria, otorga, integra, ...formal, enlacesUsrIds, fechaActualizacion: ahora }, OPT);
      return { ok: true, mensaje: 'Instancia actualizada.', item: mapInstancia(saved) };
    }
    const clave = await claveUnica(C.INS, ctx, claveDesde(siglas || nombre));
    const saved = await wixData.insert(C.INS, {
      eoId: ctx.eoId, codigoEO: ctx.codigoEO, clave, nombre, siglas, categoria, otorga, integra, ...formal, enlacesUsrIds,
      activo: true, fechaCreacion: ahora, fechaActualizacion: ahora
    }, OPT);
    return { ok: true, mensaje: 'Instancia agregada.', item: mapInstancia(saved) };
  } catch (error) {
    return respuestaError(error, 'No fue posible guardar la instancia.');
  }
});

// =====================================================
// BIBLIOTECA DE REQUERIMIENTOS (común a todos los proyectos)
// =====================================================
// datos = { codigoEO, item: { id?, etiqueta, descripcion?, tipoDocumentoClave? } }
export const gestionAdminGuardarRequerimiento = webMethod(Permissions.SiteMember, async ({ codigoEO = '', item = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'CONFIGURACION' });
    const etiqueta = texto(item.etiqueta, 160);
    if (!etiqueta) throw new Error('Escribe el nombre del requerimiento.');
    const tipoDocumentoClave = clean(item.tipoDocumentoClave);
    if (tipoDocumentoClave) {
      const tipo = await wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', 'TIPO_DOCUMENTO').eq('clave', tipoDocumentoClave).limit(1).find(OPT);
      if (!tipo.items.length) throw new Error('El tipo de documento no existe en el catálogo.');
    }
    // La biblioteca no define instancia ni categoría: eso se decide en cada renglón de la parrilla.
    const datos = {
      etiqueta,
      descripcion: texto(item.descripcion, 1000),
      tipoDocumentoClave
    };
    const ahora = new Date();
    if (item.id) {
      const actual = await itemDeEO(C.REQ, item.id, ctx);
      const saved = await wixData.update(C.REQ, { ...actual, ...datos, fechaActualizacion: ahora }, OPT);
      return { ok: true, mensaje: 'Requerimiento actualizado.', item: mapRequerimiento(saved) };
    }
    const clave = await claveUnica(C.REQ, ctx, claveDesde(etiqueta));
    const saved = await wixData.insert(C.REQ, {
      eoId: ctx.eoId, codigoEO: ctx.codigoEO, clave, ...datos,
      activo: true, fechaCreacion: ahora, fechaActualizacion: ahora
    }, OPT);
    return { ok: true, mensaje: 'Requerimiento agregado.', item: mapRequerimiento(saved) };
  } catch (error) {
    return respuestaError(error, 'No fue posible guardar el requerimiento.');
  }
});

// =====================================================
// ACTIVAR / DESACTIVAR (nunca se borra)
// =====================================================
// datos = { codigoEO, tipo: 'CATALOGO'|'INSTANCIA'|'REQUERIMIENTO', id, activo }
// Revisa todos los renglones, incluidos inactivos e históricos, antes de permitir el borrado.
export const gestionAdminEliminarRequerimiento = webMethod(Permissions.SiteMember, async ({ codigoEO = '', id = '', confirmar = false } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'CONFIGURACION' });
    const req = await itemDeEO(C.REQ, id, ctx);
    const usos = await wixData.query(C.PRQ).eq('requerimientoId', clean(req._id)).limit(1).find({ ...OPT, consistentRead: true });
    if (usos.items.length) {
      throw new Error('No se puede eliminar: este requerimiento está vinculado a registros de proyectos, incluidos los históricos. Puedes desactivarlo.');
    }
    if (confirmar !== true) return { ok: true, id: clean(req._id), etiqueta: clean(req.etiqueta) };
    await wixData.remove(C.REQ, clean(req._id), OPT);
    return { ok: true, mensaje: 'Requerimiento eliminado definitivamente de la biblioteca.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible eliminar el requerimiento.');
  }
});

export const gestionAdminActivar = webMethod(Permissions.SiteMember, async ({ codigoEO = '', tipo = '', id = '', activo = true } = {}) => {
  try {
    const tipoRegistro = upper(tipo);
    const esProyecto = tipoRegistro === 'PROYECTO';
    const ctx = await contexto(codigoEO, { bloque: esProyecto ? 'PROYECTOS' : 'CONFIGURACION' });
    const coleccion = { CATALOGO: C.CAT, INSTANCIA: C.INS, REQUERIMIENTO: C.REQ, PROYECTO: C.PRY }[tipoRegistro];
    if (!coleccion) throw new Error('Tipo de registro no válido.');
    const actual = await itemDeEO(coleccion, id, ctx);
    if (esProyecto) {
      const activar = activo === true;
      const mensaje = activar ? 'Proyecto activado.' : 'Proyecto desactivado.';
      if ((actual.activo !== false) === activar) return { ok: true, mensaje };
      if (activar && Number.isInteger(ctx.eo.limiteProyectos)) {
        const { total } = await siguienteFolio(ctx);
        if (total >= ctx.eo.limiteProyectos) {
          throw new Error(`Se alcanzó el límite de ${ctx.eo.limiteProyectos} proyectos de la Empresa Operadora.`);
        }
      }
      await wixData.update(coleccion, { ...actual, activo: activar, fechaActualizacion: new Date() }, OPT);
      return { ok: true, mensaje };
    }
    if (coleccion === C.CAT && !CATALOGOS_EDITABLES.includes(upper(actual.catalogo))) throw new Error('Ese catálogo no se edita aquí.');
    await wixData.update(coleccion, { ...actual, activo: activo === true, fechaActualizacion: new Date() }, OPT);
    return { ok: true, mensaje: activo === true ? 'Registro activado.' : 'Registro desactivado. Se conserva en lo histórico.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible cambiar el estado del registro.');
  }
});

// =====================================================
// USUARIOS · alta y activación (bloque USUARIOS; reutiliza SYS)
// =====================================================
// datos = { codigoEO, usuario: { nombre, apellidoPaterno, apellidoMaterno, nombreVisible, telefono, email } }
export const gestionAdminPrealtaUsuario = webMethod(Permissions.SiteMember, async ({ codigoEO = '', usuario = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'USUARIOS' });
    const r = /** @type {any} */ (await sysPreRegisterEOUser({
      app: APP,
      codigoEO: ctx.codigoEO,
      nombre: texto(usuario.nombre, 120),
      apellidoPaterno: texto(usuario.apellidoPaterno, 120),
      apellidoMaterno: texto(usuario.apellidoMaterno, 120),
      nombreVisible: texto(usuario.nombreVisible, 160),
      telefono: texto(usuario.telefono, 40),
      email: texto(usuario.email, 200)
    }));
    if (!r?.ok) return { ok: false, code: r?.code || 'PREALTA', mensaje: r?.mensaje || 'SYS rechazó el pre-registro.' };
    return { ok: true, mensaje: r.mensaje || 'Usuario pre-registrado.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible pre-registrar al usuario.');
  }
});

// datos = { codigoEO, usrId, activo }
export const gestionAdminActivarUsuario = webMethod(Permissions.SiteMember, async ({ codigoEO = '', usrId = '', activo = false } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'USUARIOS' });
    if (clean(usrId) === refIdDe(ctx.eo.admPrincipal)) throw new Error('El administrador principal no puede desactivarse aquí.');
    const r = /** @type {any} */ (await sysSetEOUserActive({ app: APP, codigoEO: ctx.codigoEO, usrId: clean(usrId), activo: activo === true }));
    if (!r?.ok) return { ok: false, code: r?.code || 'ACTIVO', mensaje: r?.mensaje || 'SYS rechazó el cambio.' };
    return { ok: true, mensaje: r.mensaje || (activo ? 'Usuario activado.' : 'Usuario desactivado.') };
  } catch (error) {
    return respuestaError(error, 'No fue posible cambiar el estado del usuario.');
  }
});

// =====================================================
// PROYECTOS · crear, asignar responsable, gestionar estatus e hitos (bloque PROYECTOS)
// =====================================================
async function responsableValido(ctx, usrId) {
  const id = clean(usrId);
  if (!id) throw new Error('Elige al colaborador responsable.');
  const u = await wixData.get(C.USR, id, OPT);
  if (!u || upper(u.app) !== APP || clean(u.enteOperador) !== clean(ctx.eo.codigoContexto) || u.activo !== true) {
    throw new Error('El responsable debe ser un usuario activo de la Empresa Operadora.');
  }
  const modo = gestionModoDeRoles(u.roles, await modosPorRol(ctx));
  if (modo !== 'OPERACION' && modo !== 'ADM') {
    throw new Error('El responsable debe ser un colaborador del staff (modo Operación) o un ADM.');
  }
  return u;
}

async function siguienteFolio(ctx) {
  const items = await todos(wixData.query(C.PRY).eq('eoId', ctx.eoId));
  let max = 0;
  for (const p of items) {
    const m = /(\d+)$/.exec(clean(p.folio));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return { folio: `GES-${String(max + 1).padStart(4, '0')}`, total: items.filter(p => p.activo !== false).length };
}

async function carpetaProyecto(ctx, folio, nombre) {
  try {
    const estado = /** @type {any} */ (await sysDriveEstado(ctx.eoId));
    if (!estado?.conectado || !estado.repositorioId) return {};
    const c = /** @type {any} */ (await sysDriveAsegurarCarpeta(ctx.eoId, `${folio} · ${nombre}`.slice(0, 180), '', estado.repositorioId));
    return {driveFolderId:clean(c?.id),driveRepositorioId:estado.repositorioId};
  } catch (error) {
    console.warn(VERSION, 'carpeta Drive', error?.message || error);
    return {};
  }
}

// datos = { codigoEO, proyecto: { nombre, descripcion?, tipoProyectoClave, otorgantes: [{ instanciaId, aportacion? }], fechaCompromiso, responsableUsrId, anotacion? } }  (valor = suma de aportaciones)
async function idsConsultaValidos(ctx,ids){
  if(!Array.isArray(ids)) throw new Error('Seleccione instancias válidas.');
  const unicas=[...new Set(ids.map(clean).filter(Boolean))];
  for(const id of unicas){const i=await itemDeEO(C.INS,id,ctx);if(i.activo===false)throw new Error('Selecciona instancias activas.');}
  return unicas;
}
export const gestionAdminCrearProyecto = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyecto = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const nombre = texto(proyecto.nombre, 200);
    if (!nombre) throw new Error('Escribe el nombre del proyecto.');
    const tipoProyectoClave = clean(proyecto.tipoProyectoClave);
    const tipo = await wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', 'TIPO_PROYECTO').eq('clave', tipoProyectoClave).eq('activo', true).limit(1).find(OPT);
    if (!tipo.items.length) throw new Error('Elige un tipo de proyecto activo.');
    const entrada = Array.isArray(proyecto.otorgantes) ? proyecto.otorgantes : [{ instanciaId: proyecto.instanciaOtorganteId }];
    const otorgantes = await otorgantesValidos(ctx, entrada);
    const instanciaOtorganteId = otorgantes[0].instanciaId;
    const valor = valorDeOtorgantes(otorgantes);
    const fechaCompromiso = fechaObligatoria(proyecto.fechaCompromiso);
    const resp = clean(proyecto.responsableUsrId) ? await responsableValido(ctx, proyecto.responsableUsrId) : null;

    const { folio, total } = await siguienteFolio(ctx);
    if (Number.isInteger(ctx.eo.limiteProyectos) && total >= ctx.eo.limiteProyectos) {
      throw new Error(`Se alcanzó el límite de ${ctx.eo.limiteProyectos} proyectos de la Empresa Operadora.`);
    }
    const ahora = new Date();
    const saved = await wixData.insert(C.PRY, {
      eoId: ctx.eoId,
      codigoEO: ctx.codigoEO,
      folio,
      nombre,
      descripcion: texto(proyecto.descripcion, 2000),
      tipoProyectoClave,
      responsableUsrId: clean(resp?._id),
      responsableNombre: resp ? nombreUsr(resp) : '',
      instanciaOtorganteId,
      instanciasIds: otorgantes.map(o => o.instanciaId),
      consultaProyectoDefinida:true,
      instanciasConsultaIds:await idsConsultaValidos(ctx,[...(proyecto.instanciasConsultaIds||[]),...otorgantes.map(o=>o.instanciaId)]),
      otorgantes,
      valor,
      fechaCompromiso,
      estatus: 'PREVISION',
      driveFolderId: '',
      fechaAlta: ahora,
      fechaActualizacion: ahora,
      activo: true
    }, OPT);
    await seguimiento(ctx, {
      entidadId: saved._id, folio, tipo: 'CAMBIO_ESTADO', estadoAnterior: '', estadoNuevo: 'PREVISION',
      nota: `Proyecto creado en Previsión${resp ? ' y asignado a ' + nombreUsr(resp) : ''}.`
    });
    if (clean(proyecto.anotacion)) {
      await seguimiento(ctx, { entidadId: saved._id, folio, tipo: 'ANOTACION', nota: texto(proyecto.anotacion, 2000) });
    }
    const vinculo = await carpetaProyecto(ctx, folio, nombre);
    const driveFolderId = vinculo.driveFolderId;
    if (driveFolderId) await wixData.update(C.PRY, { ...saved, ...vinculo }, OPT);
    return {
      ok: true,
      mensaje: `Proyecto ${folio} creado${resp ? ' y asignado a ' + nombreUsr(resp) : ''}.` + (driveFolderId ? '' : ' La carpeta de Drive se creará cuando Drive esté conectado.'),
      id: saved._id
    };
  } catch (error) {
    return respuestaError(error, 'No fue posible crear el proyecto.');
  }
});

// datos = { codigoEO, proyectoId, proyecto: { nombre?, descripcion?, fechaCompromiso?, otorgantes?, anotacion?, tipoProyectoClave? (sólo en Previsión) } }  (valor = suma de aportaciones)
// Un cambio de valor, de fecha o de instancias queda anotado en Seguimiento.
export const gestionAdminEditarProyecto = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', proyecto = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const actual = await proyectoEditable(ctx, proyectoId);
    const nombre = texto(proyecto.nombre ?? actual.nombre, 200);
    if (!nombre) throw new Error('Escribe el nombre del proyecto.');
    let tipoProyectoClave = clean(actual.tipoProyectoClave);
    const nuevoTipo = clean(proyecto.tipoProyectoClave);
    if (nuevoTipo && nuevoTipo !== tipoProyectoClave) {
      const tipo = await wixData.query(C.CAT).eq('eoId', ctx.eoId).eq('catalogo', 'TIPO_PROYECTO').eq('clave', nuevoTipo).eq('activo', true).limit(1).find(OPT);
      if (!tipo.items.length) throw new Error('Elige un tipo de proyecto activo.');
      tipoProyectoClave = nuevoTipo;
    }
    const valorAnterior = Number.isFinite(actual.valor) ? actual.valor : null;
    const fechaAnteriorProy = actual.fechaCompromiso || null;
    const fechaCompromiso = ('fechaCompromiso' in proyecto) ? fechaObligatoria(proyecto.fechaCompromiso) : fechaAnteriorProy;
    const otorgantesAntes = otorgantesDe(actual);
    let otorgantes = otorgantesAntes;
    const cambiosOtorgantes = [];
    if (Array.isArray(proyecto.otorgantes)) {
      otorgantes = await otorgantesValidos(ctx, proyecto.otorgantes, otorgantesAntes);
      const insNombre = await nombresInstancias(ctx);
      for (const o of otorgantes) {
        const a = otorgantesAntes.find(x => x.instanciaId === o.instanciaId);
        if (!a) cambiosOtorgantes.push(`se agrega ${insNombre(o.instanciaId)}${o.aportacion !== null ? ` (aportación ${pesos(o.aportacion)})` : ''}`);
        else if (a.aportacion !== o.aportacion) cambiosOtorgantes.push(`aportación de ${insNombre(o.instanciaId)}: ${pesos(a.aportacion)} → ${pesos(o.aportacion)}`);
      }
      for (const a of otorgantesAntes) {
        if (!otorgantes.some(o => o.instanciaId === a.instanciaId)) cambiosOtorgantes.push(`se retira ${insNombre(a.instanciaId)}${a.resultado !== 'PENDIENTE' ? ` (tenía resultado: ${RESULTADOS[a.resultado]})` : ''}`);
      }
    }
    const valor = valorDeOtorgantes(otorgantes);
    const vinculo = clean(actual.driveFolderId) ? {} : await carpetaProyecto(ctx, clean(actual.folio), nombre);
    await wixData.update(C.PRY, {
      ...actual, ...vinculo, nombre, tipoProyectoClave, valor, fechaCompromiso,
      otorgantes, instanciaOtorganteId: otorgantes[0]?.instanciaId || '',
      instanciasIds: otorgantes.map(o => o.instanciaId),
      consultaProyectoDefinida:true,
      instanciasConsultaIds:await idsConsultaValidos(ctx,[...(proyecto.instanciasConsultaIds!==undefined?proyecto.instanciasConsultaIds:await instanciasConsultaProyecto(ctx,actual)),...otorgantes.map(o=>o.instanciaId)]),
      descripcion: texto(proyecto.descripcion ?? actual.descripcion, 2000),
      fechaActualizacion: new Date()
    }, OPT);
    if (valor !== valorAnterior) {
      await seguimiento(ctx, {
        entidadId: actual._id, folio: actual.folio, tipo: 'ANOTACION',
        nota: `Valor del proyecto: ${pesos(valorAnterior)} → ${pesos(valor)}.`
      });
    }
    const cambioFecha = !!fechaCompromiso && (!fechaAnteriorProy || inicioDia(new Date(fechaAnteriorProy)) !== inicioDia(fechaCompromiso));
    if (cambioFecha) {
      await seguimiento(ctx, {
        entidadId: actual._id, folio: actual.folio, tipo: 'ANOTACION',
        nota: `Fecha compromiso del expediente: ${fechaAnteriorProy ? fechaLarga(fechaAnteriorProy) : 'sin fecha'} → ${fechaLarga(fechaCompromiso)}.`
      });
    }
    if (cambiosOtorgantes.length) {
      await seguimiento(ctx, {
        entidadId: actual._id, folio: actual.folio, tipo: 'ANOTACION',
        nota: `Instancias otorgantes: ${cambiosOtorgantes.join('; ')}.`
      });
    }
    if (clean(proyecto.anotacion)) {
      await seguimiento(ctx, { entidadId: actual._id, folio: actual.folio, tipo: 'ANOTACION', nota: texto(proyecto.anotacion, 2000) });
    }
    return { ok: true, mensaje: 'Proyecto actualizado.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible actualizar el proyecto.');
  }
});

async function nombresInstancias(ctx) {
  const items = await todos(wixData.query(C.INS).eq('eoId', ctx.eoId));
  return id => {
    const i = items.find(x => clean(x._id) === clean(id));
    return i ? (clean(i.siglas) || clean(i.nombre)) : 'instancia';
  };
}

// datos = { codigoEO, proyectoId, instanciaId, resultado, nota }
//   resultado: PENDIENTE · ENTREGADO · OTORGADO · NO_OTORGADO (nota obligatoria)
export const gestionAdminResultadoOtorgante = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', instanciaId = '', resultado = '', nota = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const p = await proyectoEditable(ctx, proyectoId);
    const r = upper(resultado);
    if (!RESULTADOS[r]) throw new Error('Resultado no válido.');
    const justificacion = texto(nota, 2000);
    if (!justificacion) throw new Error('Escribe la anotación del resultado (acuse, oficio, fecha de respuesta…).');
    const otorgantes = otorgantesDe(p);
    const o = otorgantes.find(x => x.instanciaId === clean(instanciaId));
    if (!o) throw new Error('La instancia no es otorgante de este proyecto.');
    if (o.resultado === r) return { ok: true, mensaje: 'Sin cambios.' };
    if (['OTORGADO', 'NO_OTORGADO'].includes(r) && o.resultado === 'PENDIENTE') {
      throw new Error('Primero registra la entrega del expediente a esta instancia.');
    }
    const anterior = o.resultado;
    o.resultado = r;
    o.fechaResultado = new Date();
    o.nota = justificacion;
    await wixData.update(C.PRY, { ...p, otorgantes, fechaActualizacion: new Date() }, OPT);
    const insNombre = await nombresInstancias(ctx);
    await seguimiento(ctx, {
      entidadId: p._id, folio: p.folio, tipo: 'RESULTADO_OTORGANTE',
      estadoAnterior: anterior, estadoNuevo: r,
      referenciaId: o.instanciaId, referenciaEtiqueta: insNombre(o.instanciaId),
      nota: `${insNombre(o.instanciaId)}: ${RESULTADOS[r]}. ${justificacion}`
    });
    return { ok: true, mensaje: `${insNombre(o.instanciaId)}: ${RESULTADOS[r]}.` };
  } catch (error) {
    return respuestaError(error, 'No fue posible registrar el resultado.');
  }
});

// datos = { codigoEO, proyectoId, responsableUsrId, nota? }
export const gestionAdminAsignarResponsable = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', responsableUsrId = '', nota = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const actual = await proyectoEditable(ctx, proyectoId);
    const resp = await responsableValido(ctx, responsableUsrId);
    if (clean(resp._id) === clean(actual.responsableUsrId)) return { ok: true, mensaje: 'Sin cambios: ya es el responsable.' };
    const anterior = clean(actual.responsableNombre) || 'sin responsable';
    await wixData.update(C.PRY, { ...actual, responsableUsrId: clean(resp._id), responsableNombre: nombreUsr(resp), fechaActualizacion: new Date() }, OPT);
    await seguimiento(ctx, {
      entidadId: actual._id, folio: actual.folio, tipo: 'ANOTACION',
      nota: `Responsable reasignado de ${anterior} a ${nombreUsr(resp)}.` + (clean(nota) ? ` ${texto(nota, 1500)}` : '')
    });
    return { ok: true, mensaje: `Responsable asignado: ${nombreUsr(resp)}.` };
  } catch (error) {
    return respuestaError(error, 'No fue posible asignar el responsable.');
  }
});

// =====================================================
// PARRILLA DE REQUERIMIENTOS DEL PROYECTO (v0.4.0)
// =====================================================
// Cada proyecto arma su parrilla desde la biblioteca; no hay plantillas.
// Sólo el ADM con bloque PROYECTOS la edita, en cualquier momento.
async function renglonesDeProyecto(ctx, proyectoId) {
  return todos(wixData.query(C.PRQ).eq('proyectoId', clean(proyectoId)).eq('activo', true).ascending('orden'));
}
// Fecha por omisión del renglón: fecha del expediente − 15 días, sin pasar de hoy.
function fechaRenglonDefault(p) {
  if (!p.fechaCompromiso) return null;
  return new Date(Math.max(Date.now(), new Date(p.fechaCompromiso).getTime() - DIAS_ANTES_REQ * DIA_MS));
}
async function instanciaIntegraValida(ctx, id) {
  if (!clean(id)) throw new Error('Elige la instancia que integra el requerimiento.');
  const ins = await itemDeEO(C.INS, id, ctx);
  if (ins.activo === false || !mapInstancia(ins).integra) throw new Error('La instancia debe estar activa y participar en la integración del expediente.');
  return clean(ins._id);
}
// Instancia solicitante: obligatoria en cada renglón; puede ser la misma que cumple.
async function instanciaSolicitanteValida(ctx, id) {
  if (!clean(id)) throw new Error('Elige la instancia solicitante.');
  const ins = await itemDeEO(C.INS, id, ctx);
  if (ins.activo === false) throw new Error('La instancia solicitante debe estar activa.');
  return clean(ins._id);
}
async function proyectoEditable(ctx, proyectoId) {
  const p = await itemDeEO(C.PRY, proyectoId, ctx);
  if (p.activo === false) throw new Error('El proyecto no está disponible.');
  return p;
}
async function renglonDeProyecto(ctx, renglonId, proyectoId) {
  const r = await itemDeEO(C.PRQ, renglonId, ctx);
  if (clean(r.proyectoId) !== clean(proyectoId)) throw new Error('El renglón no pertenece a este proyecto.');
  return r;
}

// datos = { codigoEO, proyectoId, item: { requerimientoId, instanciaId, fechaCompromiso? } }
export const gestionAdminRenglonAgregar = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', item = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const p = await proyectoEditable(ctx, proyectoId);
    const req = await itemDeEO(C.REQ, item.requerimientoId, ctx);
    if (req.activo === false) throw new Error('Ese requerimiento está inactivo en la biblioteca.');
    const actuales = await renglonesDeProyecto(ctx, p._id);
    const instanciaId = await instanciaIntegraValida(ctx, item.instanciaId);
    const instanciaSolicitanteId = await instanciaSolicitanteValida(ctx, item.instanciaSolicitanteId);
    // Sin categoría en la biblioteca, el renglón queda sin categoría hasta que se elija en la parrilla.
    const categoriaReq = CATEGORIAS.includes(Number(req.categoria)) ? Number(req.categoria) : null;
    const categoria = clean(item.categoria) ? categoriaValida(item.categoria) : categoriaReq;
    const fecha = clean(item.fechaCompromiso)
      ? fechaObligatoria(item.fechaCompromiso, 'La fecha compromiso del requerimiento es obligatoria.')
      : fechaRenglonDefault(p);
    if (!fecha) throw new Error('Define primero la fecha compromiso del expediente.');
    const orden = actuales.reduce((m, r) => Math.max(m, Number(r.orden) || 0), 0) + 10;
    const refs=await idsConsultaValidos(ctx,item.instanciasVinculadasIds||[]);
    await congelarConsultaProyecto(ctx,p);
    const todosRenglones = await todos(wixData.query(C.PRQ).eq('proyectoId', clean(p._id)));
    const folio = `${clean(p.folio)}-R${String(todosRenglones.length + 1).padStart(3, '0')}`;
    await wixData.insert(C.PRQ, {
      eoId: ctx.eoId, codigoEO: ctx.codigoEO, proyectoId: clean(p._id), requerimientoId: clean(req._id), folio,
      etiqueta: clean(req.etiqueta), descripcion: clean(req.descripcion), especificaciones: clean(item.especificaciones), extraordinario: false,
      tipoDocumentoClave: clean(req.tipoDocumentoClave), instanciaId, instanciaSolicitanteId, instanciasVinculadasIds:refs,restringirConsultaReq:item.restringirConsultaReq===true,categoria, orden, fechaCompromiso: fecha,
      estado: 'PENDIENTE', archivoVigenteId: '', observaciones: 0,
      ultimaActualizacion: new Date(), ultimaActualizacionPorNombre: nombreUsr(ctx.usr), ultimaActualizacionPorTipo: 'STAFF',
      activo: true
    }, OPT);
    return { ok: true, mensaje: 'Requerimiento agregado a la parrilla.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible agregar el requerimiento.');
  }
});

// datos = { codigoEO, proyectoId, renglonId, item: { instanciaId?, fechaCompromiso? } }
export const gestionAdminRenglonEditar = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', renglonId = '', item = /** @type {any} */ ({}) } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const p = await proyectoEditable(ctx, proyectoId);
    const r = await renglonDeProyecto(ctx, renglonId, p._id);
    const cambios = {};
    if (item.especificaciones !== undefined) cambios.especificaciones = clean(item.especificaciones);
    if (item.instanciaId !== undefined) cambios.instanciaId = await instanciaIntegraValida(ctx, item.instanciaId);
    if (item.fechaCompromiso !== undefined) cambios.fechaCompromiso = fechaObligatoria(item.fechaCompromiso, 'La fecha compromiso del requerimiento es obligatoria.');
    if (item.instanciaSolicitanteId !== undefined) cambios.instanciaSolicitanteId = await instanciaSolicitanteValida(ctx, item.instanciaSolicitanteId);
    if (item.categoria !== undefined) cambios.categoria = categoriaValida(item.categoria);
    if(item.instanciasVinculadasIds!==undefined)cambios.instanciasVinculadasIds=await idsConsultaValidos(ctx,item.instanciasVinculadasIds);
    if(typeof item.restringirConsultaReq==='boolean')cambios.restringirConsultaReq=item.restringirConsultaReq;
    if (!Object.keys(cambios).length) return { ok: true, mensaje: 'Sin cambios.' };
    if(item.instanciaId!==undefined)await congelarConsultaProyecto(ctx,p);
    await wixData.update(C.PRQ, {
      ...r, ...cambios,
      ultimaActualizacion: new Date(), ultimaActualizacionPorNombre: nombreUsr(ctx.usr), ultimaActualizacionPorTipo: 'STAFF'
    }, OPT);
    return { ok: true, mensaje: 'Renglón actualizado.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible actualizar el renglón.');
  }
});

// datos = { codigoEO, proyectoId, renglonId }  (baja lógica; sólo renglones PENDIENTE)
export const gestionAdminRenglonQuitar = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', renglonId = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const p = await proyectoEditable(ctx, proyectoId);
    const r = await renglonDeProyecto(ctx, renglonId, p._id);
    if (upper(r.estado) !== 'PENDIENTE') throw new Error('Sólo se quita un requerimiento pendiente. Los que ya tienen avance se conservan.');
    await congelarConsultaProyecto(ctx,p);
    await wixData.update(C.PRQ, {
      ...r, activo: false,
      ultimaActualizacion: new Date(), ultimaActualizacionPorNombre: nombreUsr(ctx.usr), ultimaActualizacionPorTipo: 'STAFF'
    }, OPT);
    await seguimiento(ctx, {
      entidadId: p._id, folio: p.folio, tipo: 'ANOTACION',
      nota: `Requerimiento quitado de la parrilla: ${clean(r.etiqueta)}.`
    });
    return { ok: true, mensaje: 'Requerimiento quitado de la parrilla.' };
  } catch (error) {
    return respuestaError(error, 'No fue posible quitar el requerimiento.');
  }
});

export const gestionAdminCambiarModelo = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', datos = {} } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const proyecto = await proyectoEditable(ctx, proyectoId);
    const resultado = await gestionCambiarModelo({ ...ctx, usrId: clean(ctx.usr._id), modo: 'ADM' }, proyecto, datos);
    return { ok: true, ...resultado };
  } catch (error) {
    return respuestaError(error, 'No fue posible guardar el cambio del proyecto.');
  }
});

export const gestionAdminDrivePicker = webMethod(Permissions.SiteMember, async ({codigoEO='',bloque='PROYECTOS'}={})=>{
  try {
    const ctx=await contexto(codigoEO,{bloque});
    return {ok:true,permiteCuentaDistinta:!ctx.esPrincipal,...await sysDrivePickerGestion({codigoEO:ctx.codigoEO,memberId:ctx.memberId,bloque})};
  }catch(error){return respuestaError(error,'No fue posible preparar el selector de Drive.');}
});
export const gestionAdminVincularCarpetaProyecto = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '', carpetaId = '', repositorioId = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const p = await proyectoEditable(ctx, proyectoId);
    const carpeta = await sysDriveCarpetaGestion({ codigoEO: ctx.codigoEO, memberId: ctx.memberId, bloque:'PROYECTOS', carpetaId, repositorioId });
    // SYS valida AdmPrincipal, EO y permiso de escritura con el token de esa EO.
    // El contrato actual devuelve { id, nombre }; eoId no es un campo obligatorio.
    if (!clean(carpeta?.id) || clean(carpeta.id) !== clean(carpetaId)) throw new Error('Google Drive no confirmó la carpeta seleccionada.');
    if (clean(carpeta.eoId) && clean(carpeta.eoId) !== ctx.eoId) throw new Error('La carpeta no pertenece a la conexión de esta EO.');
    const actual = await proyectoEditable(ctx, proyectoId);
    const vigente=await sysDriveEstado(ctx.eoId);
    if(!vigente.conectado || vigente.repositorioId!==carpeta.repositorioId) throw new Error('La conexión cambió. Vuelve a elegir la carpeta.');
    await wixData.update(C.PRY, { ...actual, driveFolderId: carpeta.id, driveFolderNombre: carpeta.nombre, driveFolderSeleccionada: true, driveRepositorioId:carpeta.repositorioId, fechaActualizacion: new Date() }, OPT);
    return { ok: true, mensaje: 'Carpeta vinculada. Las cargas nuevas se guardarán ahí; los documentos anteriores conservan su ubicación.', proyectoId:clean(actual._id), carpeta: { id: carpeta.id, nombre: carpeta.nombre, repositorioId:carpeta.repositorioId } };
  } catch (error) { return respuestaError(error, 'No fue posible vincular la carpeta del proyecto.'); }
});

export const gestionAdminCargarDocumento = webMethod(Permissions.SiteMember, async ({ codigoEO = '', accion = '', datos = {}, origen = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const origenCarga = ['https://www-scad-mx.filesusr.com', 'https://e9c5ce53-8342-4146-acd9-3468abb10cb0.filesusr.com'].includes(origen) ? origen : '';
    if (['PREPARAR','SEG_PREPARAR'].includes(accion) && !origenCarga) throw new Error('El origen del panel no es válido.');
    const resultado = await gestionCargaDesdePanel({ ...ctx, usrId: clean(ctx.usr._id), modo: 'ADM', origenCarga }, accion, datos);
    return { ...resultado, ok: true };
  } catch (error) { return respuestaError(error, 'No fue posible cargar el documento.'); }
});

export const gestionAdminReporteHitos = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectosIds = [] } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const ids = Array.isArray(proyectosIds) ? [...new Set(proyectosIds.map(clean).filter(Boolean))] : [];
    const proyectos = [];
    for (let i = 0; i < ids.length; i += 50) {
      const lote = await todos(wixData.query(C.PRY).eq('eoId', ctx.eoId).hasSome('_id', ids.slice(i, i + 50)));
      proyectos.push(...lote.filter(p => p.activo !== false));
    }
    return { ok: true, proyectos: await hitosPorProyectos(ctx, proyectos) };
  } catch (error) {
    return respuestaError(error, 'No fue posible consultar el reporte por hitos.');
  }
});

export const gestionAdminDetalleProyecto = webMethod(Permissions.SiteMember, async ({ codigoEO = '', proyectoId = '' } = {}) => {
  try {
    const ctx = await contexto(codigoEO, { bloque: 'PROYECTOS' });
    const p = await proyectoEditable(ctx, proyectoId);
    const [items, hist, documentos, modelo, adjuntosSeg] = await Promise.all([
      renglonesDeProyecto(ctx, p._id),
      todos(wixData.query(C.SEG).eq('app',APP).eq('eoId',ctx.eoId).eq('entidad', 'PROYECTO').eq('entidadId', clean(p._id)).descending('fechaRegistro')),
      todos(wixData.query('SCaD_Archivos').eq('app', APP).eq('eoId', ctx.eoId).eq('entidad', 'PROYECTO_REQUERIMIENTO').eq('proyectoId', clean(p._id)).eq('activo', true)),
      modeloProyecto(ctx, p),
      todos(wixData.query('SCaD_Archivos').eq('app',APP).eq('eoId',ctx.eoId).eq('entidad','SEGUIMIENTO').eq('proyectoId',clean(p._id)).eq('activo',true))
    ]);
    return {
      ok: true,
      modelo,
      checklist: items.map(x => ({
        id: x._id, archivos: documentos.filter(a => clean(a.entidadId) === clean(x._id)).map(a => ({ id: clean(a._id), nombre: clean(a.nombreArchivo || a.nombre), nombreOriginal: clean(a.nombreOriginal), tamano: Number(a.tamano) || 0, fechaCarga: a.fechaCarga || null })), documentos: documentos.filter(a => clean(a.entidadId) === clean(x._id)).length, requerimientoId: clean(x.requerimientoId), etiqueta: clean(x.etiqueta), especificaciones: clean(x.especificaciones), instanciaId: clean(x.instanciaId), instanciaSolicitanteId: clean(x.instanciaSolicitanteId), instanciasVinculadasIds:Array.isArray(x.instanciasVinculadasIds)?x.instanciasVinculadasIds:[],restringirConsultaReq:x.restringirConsultaReq===true,categoria: CATEGORIAS.includes(Number(x.categoria)) ? Number(x.categoria) : null, estado: upper(x.estado),
        fechaCompromiso: x.fechaCompromiso || null, extraordinario: x.extraordinario === true,
        ultimaActualizacion: x.ultimaActualizacion || null, ultimaActualizacionPorNombre: clean(x.ultimaActualizacionPorNombre)
      })),
      seguimiento: gestionMapSeguimientosPanel(hist,adjuntosSeg),
      instanciasConsultaIds:await instanciasConsultaProyecto(ctx,p,items),
      modeloConsultaSeg:2
    };
  } catch (error) {
    return respuestaError(error, 'No fue posible cargar el detalle del proyecto.');
  }
});
// El contexto y bloque de administración se verifican en cada operación.
export const gestionAdminSeguimiento = webMethod(Permissions.SiteMember, async ({codigoEO='',accion='',datos=/** @type {any} */ ({})}={})=>{
  try{
    const ctx=await contexto(codigoEO,{bloque:'PROYECTOS'});
    await proyectoEditable(ctx,datos.proyectoId);
    const r=await gestionSegDesdePanel(ctx,accion,datos);
    return {ok:true,...r};
  }catch(error){return respuestaError(error,'No se pudo guardar el seguimiento.');}
});

export const gestionAdminDriveProgramacion = webMethod(Permissions.SiteMember, async ({codigoEO='',accion='',datos={},origen=''}={})=>{
  try{
    const ctx=await contexto(codigoEO,{bloque:'CONFIGURACION'});
    if(accion==='ESTADO')return {ok:true,...await gestionDriveProgramacion(ctx),esPrincipal:ctx.esPrincipal===true,puedeConfigurar:ctx.bloques.includes('DOCUMENTAL')};
    if(accion==='VINCULAR'){
      const carpeta=await sysDriveCarpetaGestion({codigoEO:ctx.codigoEO,memberId:ctx.memberId,bloque:'CONFIGURACION',carpetaId:clean(datos.carpetaId),repositorioId:clean(datos.repositorioId)});
      if(!carpeta?.id || (carpeta.eoId && clean(carpeta.eoId)!==ctx.eoId))throw new Error('La carpeta no pertenece al Drive autorizado.');
      return {ok:true,...await gestionGuardarDriveProgramacion(ctx,carpeta),esPrincipal:ctx.esPrincipal,puedeConfigurar:true};
    }
    const origenCarga=['https://www-scad-mx.filesusr.com','https://e9c5ce53-8342-4146-acd9-3468abb10cb0.filesusr.com'].includes(origen)?origen:'';
    if(accion==='MIN_CARGA_PREPARAR'&&!origenCarga)throw new Error('El origen del panel no es válido.');
    return {ok:true,...await gestionMinutaDesdePanel({...ctx,usrId:clean(ctx.usr._id),modo:'ADM',origenCarga},accion,datos)};
  }catch(error){return respuestaError(error,'No fue posible completar la operación de Drive de Programación.');}
});
