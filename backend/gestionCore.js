// v0.12.0: ACL de consulta PRY independiente; REQ/SEG visibles por defecto en nuevos registros; hilos SEG. Documentos conservan permiso por instancia responsable.
// =====================================================
// backend/gestionCore.js · v0.12.4
// v0.12.4: consulta parcial por referencia explícita REQ/SEG; sin ampliación de edición ni consulta general.
// v0.11.6: fecha compromiso opcional para seguimientos que requieren acción.
// v0.11.5: reporte por lote, filtros y alcance de lectura en backend.
// v0.11.4: permisos de seguimiento por rol, proyecto y autoría; consulta ADM completa.
// SCaD GESTIÓN · App operativa (gestion.scad.mx) · Núcleo
// v0.5.3: la instancia lleva su categoría (1 otorga · 2 intermedia · 3 gestora) para indicar a qué instancia se hace visible una anotación.
// v0.5.2: el ADM puede registrar seguimiento en cualquier proyecto y requerimiento de su EO (antes sólo el responsable).
// v0.5.6: banderita de relevancia en el registro de seguimiento (sin acuse ni efecto en el avance).
// v0.5.5: el responsable crea y edita requerimientos de categoría 2 y 3 (extraordinarios); la categoría 1 y los validados los administra el administrador.
// v0.5.4: VALIDADO (cumplido) no requiere documento; se puede marcar desde Pendiente, Solicitado u Observado. Indicador esperaDocumento (sólo informativo).
// v0.5.1: la categoría del checklist sale del renglón; si el renglón no la trae (renglones anteriores), se toma del requerimiento de la biblioteca.
// v0.5.0: el checklist expone el folio de registro (R-001 dentro del folio del proyecto) y la categoría del requerimiento (1 otorga · 2 intermedia · 3 gestora) para la tabla y los reportes de la app.
// v0.4.0: el ADM define los requerimientos (alta e instancia) desde el panel; OPERACIÓN
//         sólo ajusta la fecha compromiso, que es obligatoria. Se quitan REQ_AGREGAR y el
//         cambio de instancia. En vista INSTANCIA, el resumen del proyecto cuenta sólo los
//         requerimientos de su instancia (no se filtran totales de otras instancias).
// v0.3.0: PROGRAMACIÓN con el núcleo SYS (backend/sysProgramacionCore): las
//         actividades son eventos SCaD_Programacion de la app GESTION.
//         Requeridas = fuente ADM/MODULO · Propias = fuente USR (tipos
//         autorizados por rol, configurados por el ADM). Vínculo al proyecto
//         (entidad PROYECTO), cumplimiento (deja anotación en Seguimiento) y
//         promoción de propia a requerida. Vista INSTANCIA: el usuario CLIENTE
//         ve los proyectos donde su instancia tiene requerimientos
//         (GES_Instancias.enlacesUsrIds), en consulta. Avatar por
//         sysPerfilCore. El admPrincipal / admSys entran como ADM (regla SYS).
// v0.2.0: vistas de la app (app v0.2.0+). DIRECCION (ADM, EJECUTIVO): consulta de
//         toda la cartera de la EO con su responsable. OPERACION (staff, ADM): sin
//         cambios. INSTANCIA (CLIENTE, ADM): pendiente, responde VISTA_PENDIENTE.
//         Las acciones de escritura siguen siendo sólo del responsable.
//         El contexto agrega memberId, nombre a mostrar, teléfono y avatar.
// v0.1.1: el proyecto puede tener varias instancias otorgantes (otorgantes[]
//         con aportación y resultado); la ficha de la app las muestra.
// v0.1.0: Modo Operación. El colaborador responsable ve sólo sus
//         proyectos, trabaja el checklist (solicitar, validar, observar,
//         no aplica, extraordinarios, fechas), sube documentos al Drive
//         de la EO (también en nombre de una instancia) y anota el
//         Seguimiento. Los momentos del proyecto los valida el ADM en
//         el panel; aquí son de sólo lectura.
// =====================================================
// IMPORTANTE: archivo .js (NO .web.js). Sólo lo usa http-functions.js.
// Identidad: exclusivamente el token SYS firmado (backend/nexusAuth),
// emitido por sys-autenticacion con app=GESTION. Nunca memberId del body.
//
// Endpoints (se declaran en http-functions.js y delegan aquí):
//   GET  /_functions/gestionPwaContext   contexto de la app
//   POST /_functions/gestionTokenRefresh renovación silenciosa (30 días)
//   POST /_functions/gestionApi          { accion, datos }
//   POST /_functions/gestionArchivo      { archivoId } → contenido binario
//
// Colecciones: SCaD_USR, SCaD_EO (lectura) · GES_Catalogos, GES_Instancias
// (lectura) · GES_Proyectos (lectura + carpeta Drive) ·
// GES_ProyectoRequerimientos · SCaD_Archivos · SCaD_Seguimiento
// =====================================================

import wixData from 'wix-data';
import { createHash } from 'crypto';
import { response } from 'wix-http-functions';
import { secrets as gestionGcalSecrets } from 'wix-secrets-backend.v2';
import { elevate as gestionGcalElevate } from 'wix-auth';
import { fetch as gestionGcalFetch } from 'wix-fetch';
import { crearGoogleCalendarOAuth } from 'backend/sysGoogleCalendarOAuth';
import {
  gestionGcalLeerConexion,
  gestionGcalEstaConectado,
  gestionGcalDesconectarConexion
} from 'backend/sysGoogleCalendarConexion';
import { nexusAuth, signNexusToken, verifyNexusToken } from 'backend/nexusAuth';
import {
  sysDriveEstado,
  sysDriveAsegurarCarpeta,
  sysDriveCrearSesionCarga,
  sysDriveInfoArchivo,
  sysDriveLeerArchivo,
  sysDriveLeerBloque
} from 'backend/sysGoogleDrive';
import { sysPerfilParaMostrar } from 'backend/sysPerfilCore';
import {
  sysPrgGetContext,
  sysPrgGetEventos,
  sysPrgSaveEvento,
  sysPrgDeleteEvento,
  sysPrgCumplirEvento,
  sysPrgPromoverEvento
} from 'backend/sysProgramacionCore';
import { enviarActividadPilotoGoogle, enviarLotePilotoGoogle, procesarGoogleCalendarGestion } from 'backend/sysGoogleCalendarPiloto';

const VERSION = 'GESTION_CORE_v0.12.4';
const APP = 'GESTION';
const OPT = { suppressAuth: true };
const ORIGENES = ['https://gestion.scad.mx', 'https://audj670702.github.io'];
const ORIGEN_CARGA = 'https://gestion.scad.mx';
const SESION_MAX_SEC = 30 * 24 * 60 * 60;
const DIAS_RIESGO = 3;
const MAX_CARGA_BYTES = 1024 * 1024 * 1024;
const MAX_BLOQUE_BYTES = 4 * 1024 * 1024;
const MAX_LECTURA_BYTES = 8 * 1024 * 1024;

const C = {
  USR: 'SCaD_USR',
  EO: 'SCaD_EO',
  CAT: 'GES_Catalogos',
  INS: 'GES_Instancias',
  PRY: 'GES_Proyectos',
  REQ: 'GES_Requerimientos',
  PRQ: 'GES_ProyectoRequerimientos',
  ARC: 'SCaD_Archivos',
  SEG: 'SCaD_Seguimiento',
  PRG: 'SCaD_Programacion'
};
const MODOS = ['CLIENTE', 'EJECUTIVO'];
// Vistas de la app por modo (misma regla que app.js · modosDisponibles). La primera es la de entrada.
const VISTAS = {
  ADM: ['DIRECCION', 'OPERACION', 'INSTANCIA'],
  EJECUTIVO: ['DIRECCION'],
  OPERACION: ['OPERACION'],
  CLIENTE: ['INSTANCIA']
};
// Estas acciones validan su propio alcance según la vista solicitada.
const ACCIONES_POR_VISTA = ['PROYECTOS', 'PROYECTO', 'SEG_REPORTE', 'ANOTAR', 'SEG_GUARDAR', 'SEG_CUMPLIR', 'SEG_RELEVANCIA', 'SEG_CARGA_PREPARAR', 'SEG_CARGA_CONFIRMAR', 'ACT_GUARDAR', 'ACT_ELIMINAR', 'ACT_CUMPLIR', 'ACT_MINUTA', 'MIN_DOC_LISTAR', 'MIN_CARGA_PREPARAR', 'MIN_CARGA_CONFIRMAR'];
const BANDERAS_SEGUIMIENTO = ['NORMAL', 'ATENCION', 'DIFICULTAD'];
// Ventana de actividades que viaja en el contexto de la app.
const PRG_DIAS_ATRAS = 90;
const PRG_DIAS_ADELANTE = 365;
const MEDIOS = ['OFICIO', 'CORREO', 'EN_MANO', 'OTRO'];

// Ciclo del requerimiento (diseño: "3. Ciclo del requerimiento").
// Lo que puede marcar el responsable desde cada estado.
const TRANSICIONES_REQ = {
  PENDIENTE: ['SOLICITADO', 'VALIDADO', 'NO_APLICA'],
  SOLICITADO: ['VALIDADO', 'NO_APLICA'],
  ENTREGADO: ['VALIDADO', 'OBSERVADO'],
  OBSERVADO: ['VALIDADO', 'NO_APLICA'],
  VALIDADO: ['OBSERVADO'],
  NO_APLICA: ['PENDIENTE']
};
const NOTA_OBLIGATORIA = ['OBSERVADO', 'NO_APLICA'];

// ── Utilidades ───────────────────────────────────────────────
function clean(v) { return String(v ?? '').trim(); }
function upper(v, max = 40) { return clean(v).toUpperCase().slice(0, max); }
function texto(v, max) { return clean(v).slice(0, max); }
function refIdDe(v) {
  if (!v) return '';
  if (typeof v === 'object') return clean(v._id || v.id);
  return clean(v);
}
function rolesDe(v) { return (Array.isArray(v) ? v : []).map(r => upper(r, 30)).filter(Boolean); }
function nombreUsr(u) { return clean(u?.nombreCompleto || u?.nombreVisible || u?.nombre || u?.email); }
function falla(code, mensaje, status = 400) {
  const e = /** @type {any} */ (new Error(mensaje));
  e.code = code;
  e.status = status;
  return e;
}
async function todos(query, opciones = OPT) {
  let r = await query.limit(1000).find(opciones);
  const items = [...r.items];
  while (r.hasNext()) { r = await r.next(); items.push(...r.items); }
  return items;
}
function inicioDia(d = new Date()) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
function fechaValida(v) {
  if (!clean(v)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(v));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : new Date(v);
  if (Number.isNaN(d.getTime())) throw falla('FECHA', 'La fecha no es válida.');
  return d;
}
function semaforoReq(it, hoy) {
  const est = upper(it.estado);
  if (['VALIDADO', 'NO_APLICA'].includes(est) || !it.fechaCompromiso) return '';
  const f = new Date(it.fechaCompromiso).getTime();
  if (Number.isNaN(f)) return '';
  if (f < hoy) return 'VENCIDO';
  if (f < hoy + (DIAS_RIESGO + 1) * 86400000) return 'POR_VENCER';
  return '';
}

// ── HTTP ─────────────────────────────────────────────────────
function cabeceras(request, metodos = 'GET, POST, OPTIONS') {
  const origen = clean(request?.headers?.origin || request?.headers?.Origin);
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': ORIGENES.includes(origen) ? origen : ORIGENES[0],
    'Access-Control-Allow-Methods': metodos,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Cache-Control',
    'Access-Control-Expose-Headers': 'Content-Disposition, X-Archivo-Nombre, X-Archivo-Inicio, X-Archivo-Total',
    Vary: 'Origin'
  };
}
function json(request, status, body) {
  return response({ status, headers: cabeceras(request), body: JSON.stringify(body) });
}
export function gestionOpciones(request) {
  const h = cabeceras(request);
  delete h['Content-Type'];
  return response({ status: 204, headers: { ...h, 'Access-Control-Max-Age': '86400' }, body: '' });
}
async function leerCuerpo(request) {
  try { return (await request.body.json()) || {}; } catch (_) { return {}; }
}
function respuestaError(request, error) {
  const status = Number(error?.status) || 500;
  if (status >= 500) console.error(VERSION, error);
  return json(request, status, {
    ok: false,
    code: error?.code || 'GESTION_ERROR',
    mensaje: status >= 500 ? 'Ocurrió un error en el servidor. Intenta de nuevo.' : (error?.message || 'No fue posible completar la operación.')
  });
}

// ── Identidad y contexto ─────────────────────────────────────
// eoToken: el "eo" del token (contexto del usuario o código de la EO).
async function identidad(memberId, eoToken) {
  const usrs = await todos(wixData.query(C.USR).eq('memberId', clean(memberId)).eq('app', APP));
  const activos = usrs.filter(u => u.activo === true);
  if (!activos.length) throw falla('USR_NOT_FOUND', 'No tienes un registro activo en SCaD Gestión.', 401);
  const eos = await todos(wixData.query(C.EO).eq('app', APP).hasSome('codigoContexto', activos.map(u => clean(u.enteOperador))));
  const eoT = clean(eoToken);
  const candidatos = activos
    .map(u => ({ usr: u, eo: eos.find(e => clean(e.codigoContexto) === clean(u.enteOperador)) }))
    .filter(x => x.eo && x.eo.activo === true);
  const elegido = candidatos.find(x => clean(x.usr.enteOperador) === eoT || clean(x.eo.codigoEO) === eoT)
    || (candidatos.length === 1 ? candidatos[0] : null);
  if (!elegido) throw falla('EO_NOT_FOUND', 'No fue posible resolver tu Empresa Operadora.', 401);
  const { usr, eo } = elegido;
  const modos = await modosPorRol(clean(eo._id));
  const roles = rolesDe(usr.roles);
  // Regla SYS: el admPrincipal y el admSys son ADM aunque no tengan el rol.
  const esAdmPrincipal = refIdDe(eo.admPrincipal) === clean(usr._id);
  const esAdmSys = refIdDe(eo.admSys) === clean(usr._id);
  return {
    memberId: clean(memberId),
    usr,
    eo,
    eoId: clean(eo._id),
    codigoEO: clean(eo.codigoEO),
    usrId: clean(usr._id),
    roles,
    esAdmPrincipal,
    modo: (esAdmPrincipal || esAdmSys) ? 'ADM' : modoDeRoles(roles, modos)
  };
}

async function modosPorRol(eoId) {
  const items = await todos(wixData.query(C.CAT).eq('eoId', eoId).eq('catalogo', 'ROL_MODO'));
  const modos = {};
  for (const it of items) {
    if (it.activo !== false && MODOS.includes(upper(it.etiqueta))) modos[upper(it.clave)] = upper(it.etiqueta);
  }
  return modos;
}

// Misma regla que el panel (gestionAdmin.web.js · gestionModoDeRoles).
function modoDeRoles(roles, modos) {
  if (roles.includes('ADM')) return 'ADM';
  if (roles.some(r => modos[r] === 'CLIENTE')) return 'CLIENTE';
  if (roles.some(r => modos[r] === 'EJECUTIVO')) return 'EJECUTIVO';
  return 'OPERACION';
}

async function autenticar(request) {
  const auth = /** @type {any} */ (await nexusAuth(request, { app: APP, headers: cabeceras(request) }));
  if (!auth.ok) return { ok: false, response: auth.response };
  try {
    const ctx = await identidad(auth.memberId, auth.eo);
    return { ok: true, ctx };
  } catch (error) {
    return { ok: false, response: respuestaError(request, error) };
  }
}

function puedeOperar(ctx) {
  if (!['OPERACION', 'ADM'].includes(ctx.modo)) {
    throw falla('MODO_NO_DISPONIBLE', 'Tu modo de acceso no permite esta operación.', 403);
  }
}

// Vista pedida por la app (datos.vista); si no llega, la de entrada de su modo.
function vistaDe(ctx, datos) {
  const permitidas = VISTAS[ctx.modo] || [];
  const v = upper(datos?.vista) || permitidas[0] || '';
  if (!permitidas.includes(v)) throw falla('VISTA_NO_PERMITIDA', 'Tu acceso no incluye esa vista.', 403);
  return v;
}

async function catalogo(eoId, nombre) {
  const items = await todos(wixData.query(C.CAT).eq('eoId', eoId).eq('catalogo', nombre).ascending('orden'));
  return items.filter(x => x.activo !== false).map(x => ({ clave: clean(x.clave), etiqueta: clean(x.etiqueta) }));
}

const mapInstancia = x => ({
  id: clean(x._id),
  nombre: clean(x.nombre),
  siglas: clean(x.siglas),
  categoria: [1, 2, 3].includes(Number(x.categoria)) ? Number(x.categoria) : null,
  otorga: x.otorga === true,
  integra: x.integra === true || (x.otorga !== true && x.integra !== false),
  activo: x.activo !== false,
  enlaceFormal: x.otorga === true ? {
    nombre: clean(x.enlaceFormalNombre), cargo: clean(x.enlaceFormalCargo),
    telefono: clean(x.enlaceFormalTelefono), email: clean(x.enlaceFormalEmail)
  } : null
});

// GET gestionPwaContext
export async function gestionContexto(request) {
  try {
    const a = await autenticar(request);
    if (!a.ok) return a.response;
    const { ctx } = a;
    const [drive, tiposProyecto, tiposDocumento, instancias, perfil, programacion] = await Promise.all([
      sysDriveEstado(ctx.eoId).catch(() => ({ conectado: false })),
      catalogo(ctx.eoId, 'TIPO_PROYECTO'),
      catalogo(ctx.eoId, 'TIPO_DOCUMENTO'),
      todos(wixData.query(C.INS).eq('eoId', ctx.eoId).ascending('nombre')),
      sysPerfilParaMostrar({ usrId: ctx.usrId, memberId: ctx.memberId, app: APP }).catch(() => null),
      programacionContexto(ctx).catch(error => {
        console.error(VERSION, 'PROGRAMACION_CONTEXTO', error);
        return { actividades: [], tiposActividad: [], gestionOpciones: null, puedeProgramar: false, puedeProgramarEnInstancia: false };
      })
    ]);
    return json(request, 200, {
      ok: true,
      version: VERSION,
      usuario: {
        usrId: ctx.usrId,
        memberId: ctx.memberId,
        nombre: nombreUsr(ctx.usr),
        nombreVisible: clean(perfil?.nombreVisible || ctx.usr.nombreVisible),
        email: clean(ctx.usr.email),
        telefono: clean(perfil?.telefono || ctx.usr.telefono),
        avatar: clean(perfil?.avatarUrl),
        roles: ctx.roles,
        modo: ctx.modo,
        admPrincipal: ctx.esAdmPrincipal === true,
        vistas: VISTAS[ctx.modo] || []
      },
      eo: { codigoEO: ctx.codigoEO, nombre: clean(ctx.eo.nombreVisible || ctx.eo.nombre) },
      drive: { conectado: /** @type {any} */ (drive)?.conectado === true },
      catalogos: { tiposProyecto, tiposDocumento, tiposActividad: programacion.tiposActividad },
      actividades: programacion.actividades,
      programacion: {
        gestionOpciones: programacion.gestionOpciones,
        puedeProgramar: programacion.puedeProgramar,
        puedeProgramarEnInstancia: programacion.puedeProgramarEnInstancia === true
      },
      instancias: instancias.map(mapInstancia),
      reglas: { diasRiesgo: DIAS_RIESGO, transiciones: TRANSICIONES_REQ, medios: MEDIOS, maxCargaMB: MAX_CARGA_BYTES / 1048576, cargaSeguimiento: true }
    });
  } catch (error) {
    return respuestaError(request, error);
  }
}

// POST gestionTokenRefresh (mismo esquema que NEXUS y REDES)
export async function gestionRenovarToken(request) {
  const denegado = () => json(request, 401, { ok: false, code: 'AUTH_REQUIRED' });
  try {
    const raw = clean(request?.headers?.authorization || request?.headers?.Authorization);
    const m = /^Bearer\s+(.+)$/i.exec(raw);
    if (!m) return denegado();
    const v = /** @type {any} */ (await verifyNexusToken(m[1].trim(), { app: APP, allowExpiredSec: SESION_MAX_SEC }));
    if (!v.ok) return denegado();
    const ahora = Math.floor(Date.now() / 1000);
    if (!v.auth || ahora - v.auth > SESION_MAX_SEC) return denegado();
    try { await identidad(v.memberId, v.eo); } catch (_) { return denegado(); }
    const firmado = await signNexusToken({ memberId: v.memberId, app: APP, eo: v.eo, authAt: v.auth });
    return json(request, 200, { ok: true, token: firmado.token, exp: firmado.exp });
  } catch (error) {
    console.error(VERSION, 'TOKEN_REFRESH', error);
    return json(request, 500, { ok: false, code: 'TOKEN_REFRESH_ERROR' });
  }
}

// ── Proyectos del responsable ────────────────────────────────
async function proyectoPropio(ctx, proyectoId, opciones = OPT) {
  const p = clean(proyectoId) ? await wixData.get(C.PRY, clean(proyectoId), opciones) : null;
  if (!p || clean(p.eoId) !== ctx.eoId || p.activo === false || (ctx.modo !== 'ADM' && clean(p.responsableUsrId) !== ctx.usrId)) {
    throw falla('PROYECTO_AJENO', 'El proyecto no existe o no estás asignado como responsable.', 403);
  }
  return p;
}
// Proyecto visible: OPERACION exige responsable salvo ADM; DIRECCION, cualquiera de
// la EO; INSTANCIA, donde la instancia del usuario tiene requerimientos (el ADM, cualquiera).
async function proyectoVisible(ctx, proyectoId, vista) {
  if (vista === 'OPERACION') return proyectoPropio(ctx, proyectoId);
  const p = clean(proyectoId) ? await wixData.get(C.PRY, clean(proyectoId), OPT) : null;
  if (!p || clean(p.eoId) !== ctx.eoId || p.activo === false) throw falla('PROYECTO_NO_EXISTE', 'El proyecto no existe.', 404);
  if (vista === 'INSTANCIA' && ctx.modo !== 'ADM') {
    const ids = await proyectosDeInstancia(ctx);
    if (!ids.includes(clean(p._id))) throw falla('PROYECTO_AJENO', 'Tu instancia no participa en este proyecto.', 403);
  }
  return p;
}

// ── Instancia del usuario CLIENTE (enlace operativo) ─────────
async function misInstancias(ctx) {
  if (ctx._instancias) return ctx._instancias;
  const ins = await todos(wixData.query(C.INS).eq('eoId', ctx.eoId).hasSome('enlacesUsrIds', [ctx.usrId]));
  ctx._instancias = ins.filter(i => i.activo !== false).map(i => clean(i._id));
  return ctx._instancias;
}
const idsUnicos = v => Array.isArray(v) ? [...new Set(v.map(clean).filter(Boolean))] : [];
const idsOtorgantes = p => otorgantesDe(p).map(o => o.instanciaId);

// Los proyectos anteriores mantienen el acceso por REQ existente + otorgantes ya vinculados,
// hasta que se confirme explícitamente la lista de consulta o se congele antes de modificar la parrilla.
export async function instanciasConsultaProyecto(ctx, p, requerimientos = null) {
  if (p.consultaProyectoDefinida === true) return idsUnicos(p.instanciasConsultaIds);
  const reqs = requerimientos || await todos(wixData.query(C.PRQ).eq('eoId',ctx.eoId).eq('proyectoId', clean(p._id)).eq('activo',true));
  return idsUnicos([...idsOtorgantes(p), ...reqs.filter(r=>r.activo!==false && clean(r.eoId)===ctx.eoId && clean(r.proyectoId)===clean(p._id)).map(r=>r.instanciaId)]);
}
export async function congelarConsultaProyecto(ctx, p) {
  if (p.consultaProyectoDefinida === true) return p;
  const ids = await instanciasConsultaProyecto(ctx,p);
  // Releer para evitar sobrescribir una definición explícita ya guardada.
  const actual = await wixData.get(C.PRY,clean(p._id),{...OPT,consistentRead:true});
  if (!actual || clean(actual.eoId)!==ctx.eoId || actual.activo===false) throw falla('PROYECTO_AJENO','El proyecto no está disponible.',403);
  if (actual.consultaProyectoDefinida === true) return actual;
  return wixData.update(C.PRY,{...actual,consultaProyectoDefinida:true,instanciasConsultaIds:ids},OPT);
}
// ACL de proyecto: un enrolamiento completo prevalece sobre toda referencia.
const refReq = (r, propias) => instanciasReferenciaReq(r).some(id=>propias.has(id));
const refSeg = (s, propias) => s.activo!==false && esSegOperativo(s) && idsUnicos(s.instanciasIds).some(id=>propias.has(id));
async function alcancesInstancia(ctx) {
  if (ctx._alcancesInstancia) return ctx._alcancesInstancia;
  const propias = new Set(await misInstancias(ctx)), alcance = new Map();
  if (!propias.size) return alcance;
  const ids = [...propias], lectura = {...OPT,consistentRead:true};
  const reqQ=()=>wixData.query(C.PRQ).eq('eoId',ctx.eoId).eq('activo',true);
  const [proyectos, responsables, solicitantes, referencias, segs] = await Promise.all([
    todos(wixData.query(C.PRY).eq('eoId',ctx.eoId),lectura),
    todos(reqQ().hasSome('instanciaId',ids),lectura),
    todos(reqQ().hasSome('instanciaSolicitanteId',ids),lectura),
    todos(reqQ().hasSome('instanciasVinculadasIds',ids),lectura),
    todos(wixData.query(C.SEG).eq('eoId',ctx.eoId).eq('app',APP).eq('entidad','PROYECTO').hasSome('instanciasIds',ids),lectura)
  ]);
  const previos = new Set(responsables.map(r=>clean(r.proyectoId)));
  const referenciados = new Set([...responsables,...solicitantes,...referencias].filter(r=>refReq(r,propias)).map(r=>clean(r.proyectoId)));
  for(const seg of segs) if(refSeg(seg,propias)) referenciados.add(clean(seg.entidadId));
  for(const p of proyectos) {
    if(p.activo===false) continue;
    const id=clean(p._id);
    const completo=p.consultaProyectoDefinida===true ? idsUnicos(p.instanciasConsultaIds).some(i=>propias.has(i))
      : previos.has(id)||idsOtorgantes(p).some(i=>propias.has(i));
    if(completo) alcance.set(id,'VINCULADO');
    else if(referenciados.has(id)) alcance.set(id,'REFERENCIADO');
  }
  ctx._alcancesInstancia=alcance;
  return alcance;
}
async function proyectosDeInstancia(ctx) { return [...(await alcancesInstancia(ctx)).keys()]; }
async function alcanceProyecto(ctx,p,vista) {
  return vista==='INSTANCIA' && ctx.modo!=='ADM' ? (await alcancesInstancia(ctx)).get(clean(p._id)) : 'VINCULADO';
}
async function exigirEnrolamiento(ctx,p,vista) {
  if(await alcanceProyecto(ctx,p,vista)!=='VINCULADO') throw falla('PROYECTO_REFERENCIADO','El acceso por referencia es únicamente de consulta.',403);
}
function reqVisibleEnAlcance(req,propias,alcance) {
  return req.activo!==false && (alcance==='REFERENCIADO'?refReq(req,propias):alcance==='VINCULADO'&&reqVisibleParaInstancia(req,propias));
}
function segVisibleEnAlcance(ctx,seg,legados,propias,permitidos,alcance) {
  if(seg.activo===false) return false;
  if(refSeg(seg,propias)) return true; // mención explícita; no hereda acceso al REQ padre
  if(alcance!=='VINCULADO') return false;
  return esAutorSeguimiento(ctx,seg)||seguimientoVisibleParaInstancia(seg,legados,propias,permitidos);
}
// Programación conserva su alcance anterior; el cambio de consulta documental no amplía automáticamente agendas.
async function proyectosDeInstanciaProgramacion(ctx) {
  const ins=await misInstancias(ctx);
  const reqs=ins.length?await todos(wixData.query(C.PRQ).eq('eoId',ctx.eoId).hasSome('instanciaId',ins).eq('activo',true)):[];
  return idsUnicos(reqs.map(r=>r.proyectoId));
}
export function instanciasReferenciaReq(req) {
  return idsUnicos([req.instanciaId,req.instanciaSolicitanteId,...idsUnicos(req.instanciasVinculadasIds)]);
}
function reqVisibleParaInstancia(req, propias) {
  return req.activo !== false && (req.restringirConsultaReq!==true || instanciasReferenciaReq(req).some(id=>propias.has(id)));
}
async function validarRefsInstancias(ctx,ids) {
  if (!Array.isArray(ids)) throw falla('INSTANCIAS','La selección de instancias es inválida.');
  const unicas=idsUnicos(ids);
  const items=await Promise.all(unicas.map(id=>wixData.get(C.INS,id,OPT).catch(()=>null)));
  if(items.some(i=>!i||clean(i.eoId)!==ctx.eoId||i.activo===false)) throw falla('INSTANCIAS','Selecciona instancias activas de tu organización.');
  return unicas;
}
async function nombresUsr(ids) {
  const unicos = [...new Set(ids.map(clean).filter(Boolean))];
  if (!unicos.length) return {};
  const us = await todos(wixData.query(C.USR).hasSome('_id', unicos));
  return Object.fromEntries(us.map(u => [clean(u._id), clean(u.nombreVisible) || nombreUsr(u)]));
}
async function requerimientoPropio(ctx, prqId) {
  const it = clean(prqId) ? await wixData.get(C.PRQ, clean(prqId), OPT) : null;
  if (!it || clean(it.eoId) !== ctx.eoId || it.activo === false) throw falla('REQ_NO_EXISTE', 'El requerimiento no existe.', 404);
  const p = await proyectoPropio(ctx, it.proyectoId);
  return { it, p };
}
// Carga: el ADM puede adjuntar en su EO; los demás conservan la regla de responsable.
async function requerimientoParaCarga(ctx, prqId) {
  if (ctx.modo !== 'ADM') return requerimientoPropio(ctx, prqId);
  const it = clean(prqId) ? await wixData.get(C.PRQ, clean(prqId), OPT) : null;
  if (!it || clean(it.eoId) !== ctx.eoId || it.activo === false) throw falla('REQ_NO_EXISTE', 'El requerimiento no existe.', 404);
  const p = await proyectoVisible(ctx, it.proyectoId, 'DIRECCION');
  return { it, p };
}

// Sólo se invoca desde el backend del panel tras validar el bloque PROYECTOS.
export async function gestionCargaDesdePanel(ctx, accion, datos) {
  if (ctx.modo !== 'ADM') throw falla('SIN_PERMISO', 'No tienes permiso para cargar desde el panel.', 403);
  if (accion === 'PREPARAR') return accionPrepararCarga(ctx, datos);
  if (accion === 'CONFIRMAR') return accionConfirmarCarga(ctx, datos);
  if (accion === 'SEG_PREPARAR') return accionPrepararCargaSeg(ctx,{...datos,vista:'DIRECCION'});
  if (accion === 'SEG_CONFIRMAR') return accionConfirmarCargaSeg(ctx,{...datos,vista:'DIRECCION'});
  throw falla('ACCION', 'Acción de carga no válida.');
}

function resumenChecklist(items, hoy) {
  const r = { total: 0, aplicables: 0, validados: 0, entregados: 0, observados: 0, vencidos: 0, porVencer: 0 };
  for (const it of items) {
    r.total++;
    const est = upper(it.estado);
    if (est !== 'NO_APLICA') r.aplicables++;
    if (est === 'VALIDADO') r.validados++;
    if (est === 'ENTREGADO') r.entregados++;
    if (est === 'OBSERVADO') r.observados++;
    const s = semaforoReq(it, hoy);
    if (s === 'VENCIDO') r.vencidos++;
    if (s === 'POR_VENCER') r.porVencer++;
  }
  return r;
}

// Misma regla que el panel (gestionAdmin.web.js · otorgantesDe).
const RESULTADOS = ['PENDIENTE', 'ENTREGADO', 'OTORGADO', 'NO_OTORGADO'];
function otorgantesDe(p) {
  const lista = Array.isArray(p?.otorgantes) && p.otorgantes.length
    ? p.otorgantes
    : (clean(p?.instanciaOtorganteId) ? [{ instanciaId: clean(p.instanciaOtorganteId) }] : []);
  return lista.map(o => ({
    instanciaId: clean(o?.instanciaId),
    aportacion: Number.isFinite(o?.aportacion) ? o.aportacion : null,
    resultado: RESULTADOS.includes(upper(o?.resultado)) ? upper(o.resultado) : 'PENDIENTE',
    fechaResultado: o?.fechaResultado || null
  })).filter(o => o.instanciaId);
}

function mapProyecto(p, resumen, responsableNombre = '', eventoEstatus = '') {
  const s = resumen || resumenChecklist([], inicioDia());
  return {
    id: clean(p._id),
    responsableUsrId: clean(p.responsableUsrId),
    responsableNombre,
    folio: clean(p.folio),
    nombre: clean(p.nombre),
    descripcion: clean(p.descripcion),
    tipoProyectoClave: clean(p.tipoProyectoClave),
    instanciaOtorganteId: clean(p.instanciaOtorganteId),
    otorgantes: otorgantesDe(p),
    valor: Number.isFinite(p.valor) ? p.valor : null,
    fechaCompromiso: p.fechaCompromiso || null,
    estatus: estatusActual(p, eventoEstatus),
    fechaAlta: p.fechaAlta || null,
    fechaActualizacion: p.fechaActualizacion || null,
    checklist: s,
    semaforo: s.vencidos ? 'ROJO' : (s.porVencer ? 'AMARILLO' : 'VERDE')
  };
}

function mapProyectoConAlcance(p,resumen,responsable,estatus,alcance='VINCULADO'){
  const base=mapProyecto(p,resumen,responsable,estatus);
  if(alcance==='REFERENCIADO') return {id:base.id,folio:base.folio,nombre:base.nombre,estatus:base.estatus,
    alcanceConsulta:alcance,checklist:base.checklist,semaforo:base.semaforo,otorgantes:[]};
  return {...base,alcanceConsulta:alcance};
}
async function listarProyectos(ctx, datos = {}) {
  const vista = vistaDe(ctx, datos);
  let q = wixData.query(C.PRY).eq('eoId', ctx.eoId);
  if (vista === 'OPERACION' && ctx.modo !== 'ADM') q = q.eq('responsableUsrId', ctx.usrId);
  if (vista === 'INSTANCIA' && ctx.modo !== 'ADM') {
    const ids = await proyectosDeInstancia(ctx);
    if (!ids.length) return { proyectos: [] };
    q = q.hasSome('_id', ids);
  }
  const proyectos = (await todos(q.descending('fechaActualizacion'))).filter(p => p.activo !== false);
  const responsables = vista !== 'OPERACION' || ctx.modo === 'ADM' ? await nombresUsr(proyectos.map(p => p.responsableUsrId)) : {};
  const ids = proyectos.map(p => clean(p._id));
  const propias = vista === 'INSTANCIA' && ctx.modo !== 'ADM' ? await misInstancias(ctx) : null;
  const alcances=propias?await alcancesInstancia(ctx):null;
  const items = (ids.length ? await todos(wixData.query(C.PRQ).eq('eoId',ctx.eoId).hasSome('proyectoId', ids).eq('activo', true)) : [])
    .filter(it => !propias || reqVisibleEnAlcance(it,new Set(propias),alcances.get(clean(it.proyectoId))));
  const hoy = inicioDia();
  const porProyecto = {};
  for (const it of items) (porProyecto[clean(it.proyectoId)] ||= []).push(it);
  const estatus = await estatusPorProyecto(ctx.eoId);
  return { proyectos: proyectos.map(p => mapProyectoConAlcance(p, resumenChecklist(porProyecto[clean(p._id)] || [], hoy),
    vista === 'OPERACION' && ctx.modo !== 'ADM' ? nombreUsr(ctx.usr) : (responsables[clean(p.responsableUsrId)] || ''), estatus.get(clean(p._id)),alcances?.get(clean(p._id))||'VINCULADO')) };
}

// Categoría por requerimiento de la biblioteca (respaldo para renglones sin categoría).
const catValida = v => [1, 2, 3].includes(Number(v)) ? Number(v) : null;
async function categoriasDeBiblioteca(items) {
  const ids = [...new Set(items.map(it => clean(it.requerimientoId)).filter(Boolean))];
  if (!ids.length) return {};
  const reqs = await todos(wixData.query(C.REQ).hasSome('_id', ids));
  return Object.fromEntries(reqs.map(r => [clean(r._id), catValida(r.categoria)]));
}

// Los SEG anteriores se consultan con su política anterior hasta revisión expresa.
function seguimientoVisibleParaInstancia(registro, requerimientosLegados, instanciasPropias, reqPermitidos=null) {
  if(registro.referenciaId && reqPermitidos && !reqPermitidos.has(clean(registro.referenciaId)))return false;
  if (registro.visibilidadSeg === 'GENERAL') return !registro.referenciaId || !reqPermitidos || reqPermitidos.has(clean(registro.referenciaId));
  if (registro.visibilidadSeg === 'RESTRINGIDA') return (!registro.referenciaId || !reqPermitidos || reqPermitidos.has(clean(registro.referenciaId))) &&
    idsUnicos(registro.instanciasIds).some(id=>instanciasPropias.has(id));
  if (registro.alcancePorInstancias === true) {
    return idsUnicos(registro.instanciasIds).some(id => instanciasPropias.has(id));
  }
  const referencia = clean(registro.referenciaId);
  return registro.visibleCliente === true && (!referencia || requerimientosLegados.has(referencia));
}
function visibilidadSegDe(s) {
  return ['GENERAL','RESTRINGIDA'].includes(s.visibilidadSeg) ? s.visibilidadSeg : 'LEGADO';
}
function esSegOperativo(s){
  const nota=clean(s.nota);
  if(upper(s.tipo)==='ACTIVIDAD_CUMPLIDA')return !!nota&&nota!==`Actividad cumplida: ${clean(s.actividadEtiqueta)}.`;
  if(upper(s.tipo)!=='ANOTACION')return false;
  if(s.referenciaEtiqueta&&nota.startsWith(`${s.referenciaEtiqueta}: se actualizó `))return false;
  return !/^(?:Valor del proyecto: .* → |Fecha compromiso del expediente: .* → |Instancias otorgantes: (?:se agrega |se retira |aportación de )|Responsable reasignado de .* a |Requerimiento quitado de la parrilla: |Requerimiento extraordinario agregado por el responsable: |Actividad convertida en requerida: )/.test(nota);
}
function metadatosHilos(registros) {
  const activos=registros.filter(s=>s.activo!==false && esSegOperativo(s));
  const ids=new Set(activos.map(s=>clean(s._id))), grupos=new Map(), salida=new Map();
  for(const s of activos) {
    const k=clean(s.segHiloId)||clean(s._id);
    if(!grupos.has(k)) grupos.set(k,[]);
    grupos.get(k).push(s);
  }
  for(const g of grupos.values()){
    if(g.length<2) continue;
    g.sort((a,b)=>new Date(a.fechaRegistro||0)-new Date(b.fechaRegistro||0)||clean(a._id).localeCompare(clean(b._id)));
    const hiloId=clean(g[0]._id); // nunca exponer la ID de un antecesor no visible
    for(const s of g) salida.set(clean(s._id),{hiloId,segPadreId:ids.has(clean(s.segPadreId))?clean(s.segPadreId):'',tieneHilo:true});
  }
  return salida;
}
function datosHilo(s,hilos){return hilos.get(clean(s._id))||{hiloId:'',segPadreId:'',tieneHilo:false};}
function esAutorSeguimiento(ctx, registro) {
  return Boolean(ctx.usrId) && clean(registro.autorUsrId) === ctx.usrId;
}

// Se invoca únicamente después de comprobar el alcance del proyecto.
function puedeRegistrarSeguimiento(ctx, proyecto) {
  return ctx.modo === 'ADM' || ctx.modo === 'CLIENTE' ||
    (ctx.modo === 'OPERACION' && Boolean(ctx.usrId) && clean(proyecto.responsableUsrId) === ctx.usrId);
}

function puedeActualizarSeguimiento(ctx, proyecto, registro) {
  return !registro.fechaCumplimiento && (ctx.modo === 'ADM' ||
    (['OPERACION', 'CLIENTE'].includes(ctx.modo) && esAutorSeguimiento(ctx, registro)) ||
    (ctx.modo === 'OPERACION' && Boolean(ctx.usrId) && clean(proyecto.responsableUsrId) === ctx.usrId));
}

const tipoAutorSeguimiento = ctx => ctx.modo === 'CLIENTE' ? 'CLIENTE' : 'STAFF';

function banderaSeguimiento(registro) {
  if (BANDERAS_SEGUIMIENTO.includes(registro.banderaSeguimiento)) return registro.banderaSeguimiento;
  return registro.relevante === true ? 'DIFICULTAD' : 'NORMAL';
}

async function detalleProyecto(ctx, datos = {}) {
  const vista = vistaDe(ctx, datos);
  const p = await proyectoVisible(ctx, datos.proyectoId, vista);
  const alcance=await alcanceProyecto(ctx,p,vista), parcial=alcance==='REFERENCIADO';
  const responsable = vista === 'OPERACION' && ctx.modo !== 'ADM' ? nombreUsr(ctx.usr) : (await nombresUsr([p.responsableUsrId]))[clean(p.responsableUsrId)] || '';
  const [items, archivos, hist, modelo, adjuntosSeg] = await Promise.all([
    todos(wixData.query(C.PRQ).eq('eoId',ctx.eoId).eq('proyectoId', clean(p._id)).eq('activo', true).ascending('orden')),
    todos(wixData.query(C.ARC).eq('app', APP).eq('eoId', ctx.eoId).eq('entidad', 'PROYECTO_REQUERIMIENTO').eq('activo', true).eq('proyectoId', clean(p._id))).catch(() => []),
    todos(wixData.query(C.SEG).eq('app', APP).eq('eoId', ctx.eoId).eq('entidad', 'PROYECTO').eq('entidadId', clean(p._id)).descending('fechaRegistro'), { ...OPT, consistentRead: true }),
    modeloProyecto(ctx, p),
    todos(wixData.query(C.ARC).eq('app', APP).eq('eoId', ctx.eoId).eq('entidad', 'SEGUIMIENTO').eq('activo', true).eq('proyectoId', clean(p._id)), DRIVE_READ)
  ]);
  const hoy = inicioDia();
  const catBiblioteca = await categoriasDeBiblioteca(items);
  const versiones = {};
  for (const a of archivos) (versiones[clean(a.entidadId)] ||= []).push(a);
  // Vista INSTANCIA: sólo los requerimientos de su instancia (el ADM ve todos) y
  // sólo las anotaciones marcadas como visibles para la instancia.
  const deInstancia = vista === 'INSTANCIA';
  const insPropias = deInstancia && ctx.modo !== 'ADM' ? await misInstancias(ctx) : null;
  const idsInstancia = new Set(insPropias || []);
  const itemsVista = insPropias ? items.filter(it => reqVisibleEnAlcance(it,idsInstancia,alcance)) : items;
  const requerimientosLegados = new Set(items.filter(it=>idsInstancia.has(clean(it.instanciaId))).map(it=>clean(it._id)));
  const reqPermitidos = new Set(itemsVista.map(it=>clean(it._id)));
  const histActivos=hist.filter(s=>clean(s.app)===APP && clean(s.eoId)===ctx.eoId && s.activo!==false);
  const histVista = insPropias
    ? histActivos.filter(s => segVisibleEnAlcance(ctx,s,requerimientosLegados,idsInstancia,reqPermitidos,alcance))
    : histActivos;
  const hilos=metadatosHilos(histVista);
  return {
    proyecto: mapProyectoConAlcance(p, resumenChecklist(itemsVista, hoy), responsable, modelo.estatus,alcance),
    seguimientoPorInstancias: true,
    modeloConsultaSeg: 2,
    instanciasConsultaIds: parcial?[]:await instanciasConsultaProyecto(ctx,p,items),
    puedeRegistrarSeguimiento: !parcial&&puedeRegistrarSeguimiento(ctx, p),
    hitos: parcial?[]:modelo.hitos,
    puedeMarcarHitos: !parcial&&puedeMarcarHito(ctx, p, modelo),
    checklist: itemsVista.map(it => {
      const puedeConsultarArchivos = !insPropias || idsInstancia.has(clean(it.instanciaId));
      const vs = (puedeConsultarArchivos ? versiones[clean(it._id)] || [] : []).sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
      return {
        id: clean(it._id),
        folio: clean(it.folio),
        requerimientoId: clean(it.requerimientoId),
        categoria: catValida(it.categoria) ?? catValida(catBiblioteca[clean(it.requerimientoId)]),
        etiqueta: clean(it.etiqueta),
        descripcion: clean(it.descripcion),
        especificaciones: clean(it.especificaciones),
        extraordinario: it.extraordinario === true,
        tipoDocumentoClave: clean(it.tipoDocumentoClave),
        instanciaId: clean(it.instanciaId),
        instanciaSolicitanteId: clean(it.instanciaSolicitanteId),
        instanciasVinculadasIds: idsUnicos(it.instanciasVinculadasIds),
        restringirConsultaReq: it.restringirConsultaReq === true,
        puedeConsultarArchivos,
        fechaCompromiso: it.fechaCompromiso || null,
        estado: upper(it.estado),
        semaforo: semaforoReq(it, hoy),
        observaciones: Number(it.observaciones) || 0,
        justificacionNoAplica: clean(it.justificacionNoAplica),
        esperaDocumento: it.esperaDocumento === true,
        fechaSolicitud: it.fechaSolicitud || null,
        fechaEntrega: it.fechaEntrega || null,
        fechaValidacion: it.fechaValidacion || null,
        ultimaActualizacion: it.ultimaActualizacion || null,
        ultimaActualizacionPorNombre: clean(it.ultimaActualizacionPorNombre),
        ultimaActualizacionPorTipo: upper(it.ultimaActualizacionPorTipo),
        archivos: vs.map(a => ({
          id: clean(a._id),
          nombre: clean(a.nombreArchivo),
          nombreOriginal: clean(a.nombreOriginal),
          secuencia: Number(a.secuencia) || Number(a.version) || 1,
          mimeType: clean(a.mimeType),
          tamano: Number(a.tamano) || 0,
          version: Number(a.version) || 1,
          vigente: a.vigente === true,
          cargadoPorNombre: clean(a.cargadoPorNombre),
          cargadoEnNombreDe: clean(a.cargadoEnNombreDe),
          medioRecepcion: clean(a.medioRecepcion),
          fechaCarga: a.fechaCarga || null
        }))
      };
    }),
    seguimiento: histVista.filter(s => clean(s.app) === APP && clean(s.eoId) === ctx.eoId && s.activo !== false).map(s => ({
      id: clean(s._id),
      ...datosHilo(s,hilos),
      archivos: adjuntosSeg.filter(a=>clean(a.entidadId)===clean(s._id)).sort((a,b)=>Number(a.version)-Number(b.version)).map(mapAdjuntoSeg),
      puedeAdjuntar: !parcial && s.tipo==='ANOTACION' && esSegOperativo(s) && puedeRegistrarSeguimiento(ctx,p) && puedeActualizarSeguimiento(ctx,p,s),
      visibilidadSeg: visibilidadSegDe(s),
      legadoRestringido:s.alcancePorInstancias===true, legadoVisible:s.visibleCliente===true,
      tipo: upper(s.tipo),
      nota: clean(s.nota),
      estadoAnterior: upper(s.estadoAnterior),
      estadoNuevo: upper(s.estadoNuevo),
      referenciaId: insPropias&&s.referenciaId&&!reqPermitidos.has(clean(s.referenciaId))?'':clean(s.referenciaId),
      referenciaEtiqueta: insPropias&&s.referenciaId&&!reqPermitidos.has(clean(s.referenciaId))?'':clean(s.referenciaEtiqueta),
      instanciasIds: Array.isArray(s.instanciasIds) ? s.instanciasIds.map(clean).filter(Boolean) : [],
      requiereCumplimiento: s.requiereCumplimiento === true,
      fechaCompromisoSeguimiento: s.requiereCumplimiento === true ? clean(s.fechaCompromisoSeguimiento) : '',
      fechaCumplimiento: s.fechaCumplimiento || null,
      visibleCliente: s.visibilidadSeg==='GENERAL'||s.visibilidadSeg==='RESTRINGIDA'||(s.alcancePorInstancias === true ? Boolean(s.instanciasIds?.length) : s.visibleCliente === true),
      puedeActualizar: !parcial&&puedeActualizarSeguimiento(ctx, p, s),
      bandera: banderaSeguimiento(s),
      relevante: banderaSeguimiento(s) === 'DIFICULTAD',
      autorNombre: clean(s.autorNombre),
      autorTipo: upper(s.autorTipo),
      registradoEnNombreDe: clean(s.registradoEnNombreDe),
      actividadId: parcial?'':clean(s.actividadId),
      actividadEtiqueta: parcial?'':clean(s.actividadEtiqueta),
      fechaRegistro: s.fechaRegistro || null
    }))
  };
}

// ── Seguimiento ──────────────────────────────────────────────
async function anotar(ctx, p, { tipo = 'ANOTACION', nota = '', estadoAnterior = '', estadoNuevo = '', req = null, visibleCliente = false, enNombreDe = '', archivoIds = [], actividad = null, alcancePorInstancias = false, instanciasIds = [], seguimientoAccion = {}, datosConsulta = {} }) {
  return wixData.insert(C.SEG, {
    ...seguimientoAccion,
    app: APP,
    eoId: ctx.eoId,
    codigoEO: ctx.codigoEO,
    entidad: 'PROYECTO',
    entidadId: clean(p._id),
    folioEntidad: clean(p.folio),
    referenciaId: req ? clean(req._id) : '',
    referenciaEtiqueta: req ? clean(req.etiqueta) : '',
    tipo,
    estadoAnterior,
    estadoNuevo,
    nota: texto(nota, 2000),
    visibleCliente: !alcancePorInstancias && visibleCliente === true,
    ...(alcancePorInstancias ? { alcancePorInstancias, instanciasIds } : {}),
    ...datosConsulta,
    autorUsrId: ctx.usrId,
    autorMemberId: ctx.memberId,
    autorNombre: nombreUsr(ctx.usr),
    autorTipo: tipoAutorSeguimiento(ctx),
    registradoEnNombreDe: clean(enNombreDe),
    archivoIds,
    actividadId: actividad ? clean(actividad._id) : '',
    actividadEtiqueta: actividad ? clean(actividad.titulo) : '',
    fechaRegistro: new Date(),
    activo: true
  }, OPT);
}

async function accionAnotar(ctx, { proyectoId, prqId = '', nota = '', visibleCliente = false, actividadId = '', cumpleActividad = false, instanciasIds = [], seguimientoId = '', requiereCumplimiento = false, fechaCompromisoSeguimiento, alcancePorInstancias = false, restringirConsulta, segPadreId = '', vista }, autoguardado = false) {
  // ADM: toda su EO; Operación: proyectos propios; Cliente: proyectos vinculados.
  const opciones = { ...OPT, consistentRead: true };
  let existente = null;
  if (autoguardado) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(seguimientoId)) {
      throw falla('SEG_ID', 'El identificador de seguimiento es inválido.');
    }
    const { items } = await wixData.query(C.SEG).eq('_id', seguimientoId).limit(1).find(opciones);
    existente = items[0];
  }
  const vistaAutorizada = vistaDe(ctx, { vista });
  const p = await proyectoVisible(ctx, proyectoId, vistaAutorizada);
  await exigirEnrolamiento(ctx,p,vistaAutorizada);
  if (!puedeRegistrarSeguimiento(ctx, p)) throw falla('SEG_REGISTRO', 'No puedes registrar seguimientos en este proyecto.', 403);
  const cliente = ctx.modo === 'CLIENTE';
  const propias = cliente ? await misInstancias(ctx) : [];
  if (existente) {
    validarSeguimientoEditable(ctx, p, existente);
    if (!puedeActualizarSeguimiento(ctx, p, existente) || existente.fechaCumplimiento) {
      throw falla('SEG_EDICION', 'Este seguimiento no se puede editar.', 403);
    }
  }
  const n = texto(nota, 2000);
  if (!n) throw falla('NOTA', 'Escribe la anotación.');
  let req = null;
  if (clean(prqId)) {
    req = await wixData.get(C.PRQ, clean(prqId), OPT).catch(() => null);
    if (!req || clean(req.eoId) !== ctx.eoId || req.activo === false) throw falla('REQ_NO_EXISTE', 'El requerimiento no existe.', 404);
    if (clean(req.proyectoId) !== clean(p._id)) throw falla('REQ_AJENO', 'El requerimiento no pertenece al proyecto.');
    if (cliente && !reqVisibleParaInstancia(req,new Set(propias))) throw falla('REQ_AJENO', 'El requerimiento no está disponible para tu instancia.', 403);
  }
  let actividad = null;
  if (cliente && cumpleActividad === true) throw falla('SEG_ACTIVIDAD', 'Registrar seguimiento no autoriza cerrar actividades.', 403);
  if (clean(actividadId)) {
    actividad = await actividadDeEO(ctx, actividadId);
    if (!proyectosDeActividad(actividad).includes(clean(p._id))) {
      throw falla('ACTIVIDAD_AJENA', 'La actividad no pertenece al proyecto.');
    }
    if (cliente) {
      const { actividades } = await programacionContexto(ctx);
      if (!actividades.some(a => clean(a.id) === clean(actividadId) && a.proyectosIds.includes(clean(p._id)))) throw falla('ACTIVIDAD_AJENA', 'La actividad no está disponible para tu instancia.', 403);
    }
  }
  const usaInstancias = cliente || (existente ? existente.alcancePorInstancias === true : alcancePorInstancias === true);
  const seleccion = (autoguardado || usaInstancias || typeof restringirConsulta==='boolean' || (Array.isArray(instanciasIds) && instanciasIds.length))
    ? await validarInstanciasSeguimiento(ctx, instanciasIds) : [];
  // La autoría garantiza la consulta propia; no se comparte automáticamente con otras instancias.
  // Una selección explícita conserva el alcance de consulta establecido.
  const alcanceEfectivo = usaInstancias || seleccion.length > 0;
  // Campo explícito sólo en los clientes nuevos; llamadas anteriores conservan su política.
  const nuevaPolitica = typeof restringirConsulta==='boolean';
  if(nuevaPolitica && restringirConsulta && !seleccion.length) throw falla('SEG_RESTRINGIDO','Selecciona las instancias que podrán consultar el registro.');
  const datosConsulta=nuevaPolitica ? {visibilidadSeg:restringirConsulta?'RESTRINGIDA':'GENERAL',instanciasIds:seleccion} : {};
  if(clean(segPadreId)){
    if(!nuevaPolitica)throw falla('SEG_HILO','Define expresamente la consulta del nuevo seguimiento.');
    if(existente) throw falla('SEG_HILO','No se puede cambiar el hilo de un registro existente.');
    const padre=await wixData.get(C.SEG,clean(segPadreId),opciones).catch(()=>null);
    if(!padre || padre.app!==APP || clean(padre.eoId)!==ctx.eoId || clean(padre.entidadId)!==clean(p._id) || padre.entidad!=='PROYECTO' ||
      padre.activo===false || !esSegOperativo(padre)) throw falla('SEG_HILO','El seguimiento de origen no está disponible.',403);
    if(cliente && !esAutorSeguimiento(ctx,padre)){
      const items=await todos(wixData.query(C.PRQ).eq('eoId',ctx.eoId).eq('proyectoId',clean(p._id)).eq('activo',true));
      const ips=new Set(propias), anteriores=new Set(items.filter(r=>ips.has(clean(r.instanciaId))).map(r=>clean(r._id)));
      const permitidos=new Set(items.filter(r=>reqVisibleParaInstancia(r,ips)).map(r=>clean(r._id)));
      if(!seguimientoVisibleParaInstancia(padre,anteriores,ips,permitidos))throw falla('SEG_HILO','El seguimiento de origen no está disponible.',403);
    }
    datosConsulta.segPadreId=clean(padre._id);
    datosConsulta.segHiloId=clean(padre.segHiloId)||clean(padre._id);
  }
  const requiereAccion = requiereCumplimiento === true;
  const fechaSolicitada = fechaCompromisoSeguimiento ?? existente?.fechaCompromisoSeguimiento ?? '';
  const seguimientoAccion = requiereAccion
    ? { requiereCumplimiento: true, fechaCompromisoSeguimiento: fechaCompromisoHito(fechaSolicitada) }
    : {};
  if (autoguardado) {
    const cambios = {
      nota: n,
      referenciaId: req ? clean(req._id) : '',
      referenciaEtiqueta: req ? clean(req.etiqueta) : '',
      actividadId: actividad ? clean(actividad._id) : '',
      actividadEtiqueta: actividad ? clean(actividad.titulo) : '',
      visibleCliente: !alcanceEfectivo && visibleCliente === true,
      alcancePorInstancias: alcanceEfectivo,
      instanciasIds: seleccion,
      ...datosConsulta,
      requiereCumplimiento: requiereAccion,
      fechaCompromisoSeguimiento: seguimientoAccion.fechaCompromisoSeguimiento || ''
    };
    if (existente) {
      await wixData.update(C.SEG, { ...existente, ...cambios }, OPT);
    } else {
      await wixData.insert(C.SEG, {
        _id: seguimientoId, app: APP, eoId: ctx.eoId, codigoEO: ctx.codigoEO,
        entidad: 'PROYECTO', entidadId: clean(p._id), folioEntidad: clean(p.folio),
        tipo: 'ANOTACION', autorUsrId: ctx.usrId, autorMemberId: ctx.memberId,
        autorNombre: nombreUsr(ctx.usr), autorTipo: tipoAutorSeguimiento(ctx), fechaRegistro: new Date(),
        activo: true, ...cambios
      }, OPT);
    }
    return { seguimientoId, mensaje: 'Seguimiento guardado.' };
  }
  const visibilidad = { visibleCliente, alcancePorInstancias: alcanceEfectivo, instanciasIds: seleccion, datosConsulta };
  if (actividad && cumpleActividad === true) {
    await cumplirActividad(ctx, actividad, p, { nota: n, req, ...visibilidad });
    return { mensaje: 'Anotación registrada y actividad cumplida.' };
  }
  const registro=await anotar(ctx,p,{nota:n,req,actividad,...visibilidad,seguimientoAccion});
  return {seguimientoId:clean(registro?._id),mensaje:'Anotación registrada.'};
}

async function validarInstanciasSeguimiento(ctx, ids) {
  if (!Array.isArray(ids)) throw falla('SEG_INSTANCIAS', 'La selección de instancias es inválida.');
  const unicas = [...new Set(ids.map(clean).filter(Boolean))];
  const instancias = await Promise.all(unicas.map(id => wixData.get(C.INS, id, OPT)));
  if (instancias.some(i => !i || clean(i.eoId) !== ctx.eoId || i.activo === false)) {
    throw falla('SEG_INSTANCIAS', 'Selecciona instancias activas de tu organización.');
  }
  return unicas;
}

function validarSeguimientoEditable(ctx, p, registro) {
  if (!registro || registro.app !== APP || clean(registro.eoId) !== ctx.eoId ||
      registro.entidad !== 'PROYECTO' || clean(registro.entidadId) !== clean(p._id) ||
      registro.activo === false || registro.tipo !== 'ANOTACION') {
    throw falla('SEG_NO_EXISTE', 'El seguimiento no pertenece al proyecto.', 404);
  }
}

async function accionCumplirSeguimiento(ctx, { proyectoId, seguimientoId, vista }) {
  const v=vistaDe(ctx,{vista});
  const p = await proyectoVisible(ctx, proyectoId, v);
  await exigirEnrolamiento(ctx,p,v);
  if (!clean(seguimientoId)) throw falla('SEG_ID', 'Selecciona un seguimiento.');
  const registro = await wixData.get(C.SEG, clean(seguimientoId), { ...OPT, consistentRead: true });
  validarSeguimientoEditable(ctx, p, registro);
  if (!puedeActualizarSeguimiento(ctx, p, { ...registro, fechaCumplimiento: null })) throw falla('SEG_EDICION', 'No puedes actualizar este seguimiento.', 403);
  if (registro.requiereCumplimiento !== true) throw falla('SEG_CUMPLIMIENTO', 'El seguimiento no requiere cumplimiento.');
  if (!registro.fechaCumplimiento) {
    await wixData.update(C.SEG, { ...registro, fechaCumplimiento: new Date(), cumplidoPorUsrId: ctx.usrId }, OPT);
  }
  return { seguimientoId, mensaje: 'Seguimiento cumplido.' };
}

// ── Checklist ────────────────────────────────────────────────
async function actualizarReq(ctx, it, cambios) {
  return wixData.update(C.PRQ, {
    ...it,
    ...cambios,
    ultimaActualizacion: new Date(),
    ultimaActualizacionPorNombre: nombreUsr(ctx.usr),
    ultimaActualizacionPorTipo: 'STAFF'
  }, OPT);
}

const ETIQUETA_ESTADO = {
  PENDIENTE: 'Pendiente', SOLICITADO: 'Solicitado', ENTREGADO: 'Entregado',
  OBSERVADO: 'Observado', VALIDADO: 'Validado', NO_APLICA: 'No aplica'
};

async function accionEstadoReq(ctx, { prqId, estado, nota = '', visibleCliente }) {
  const { it, p } = await requerimientoPropio(ctx, prqId);
  const desde = upper(it.estado) || 'PENDIENTE';
  const hacia = upper(estado);
  if (!(TRANSICIONES_REQ[desde] || []).includes(hacia)) {
    throw falla('TRANSICION', `No se puede pasar de ${ETIQUETA_ESTADO[desde] || desde} a ${ETIQUETA_ESTADO[hacia] || hacia}.`, 409);
  }
  const n = texto(nota, 2000);
  if (NOTA_OBLIGATORIA.includes(hacia) && !n) {
    throw falla('NOTA', hacia === 'OBSERVADO' ? 'Escribe lo que falta o se debe corregir.' : 'Escribe la justificación de No aplica.');
  }
  const ahora = new Date();
  const cambios = { estado: hacia };
  if (hacia === 'SOLICITADO') cambios.fechaSolicitud = ahora;
  if (hacia === 'VALIDADO') { cambios.fechaValidacion = ahora; cambios.validadoPorUsrId = ctx.usrId; }
  if (hacia === 'OBSERVADO') { cambios.observaciones = (Number(it.observaciones) || 0) + 1; cambios.fechaValidacion = null; cambios.validadoPorUsrId = ''; }
  if (hacia === 'NO_APLICA') cambios.justificacionNoAplica = n;
  if (hacia === 'PENDIENTE') cambios.justificacionNoAplica = '';
  await actualizarReq(ctx, it, cambios);
  // La observación es, por diseño, visible para la instancia.
  const visible = hacia === 'OBSERVADO' ? true : visibleCliente === true;
  await anotar(ctx, p, {
    tipo: 'CAMBIO_ESTADO', req: it, estadoAnterior: desde, estadoNuevo: hacia, visibleCliente: visible,
    nota: n || `${clean(it.etiqueta)}: ${ETIQUETA_ESTADO[hacia]}.`
  });
  return { mensaje: `${clean(it.etiqueta)}: ${ETIQUETA_ESTADO[hacia]}.` };
}

// Indicador para el responsable: el requerimiento espera carga de documentos.
// No cambia el estado ni el avance; la carga es opcional.
async function accionEsperaDocumento(ctx, { prqId, espera }) {
  const { it } = await requerimientoPropio(ctx, prqId);
  const valor = espera === true;
  if (!!it.esperaDocumento === valor) return { mensaje: 'Sin cambios.' };
  await actualizarReq(ctx, it, { esperaDocumento: valor });
  return { mensaje: valor ? `${clean(it.etiqueta)}: se espera carga de documento.` : `${clean(it.etiqueta)}: ya no se espera documento.` };
}

// Instancia activa para responsable o solicitante del requerimiento.
async function instanciaActivaReq(ctx, id, msg) {
  if (!clean(id)) throw falla('INSTANCIA', msg, 400);
  const ins = await wixData.get(C.INS, clean(id), OPT).catch(() => null);
  if (!ins || clean(ins.eoId)!==ctx.eoId || ins.activo === false) throw falla('INSTANCIA', 'La instancia debe estar activa en tu organización.', 400);
  return clean(ins._id);
}

// La bandera se puede alternar en un registro visible en la vista del usuario.
async function accionSegRelevancia(ctx, datos) {
  const vista = vistaDe(ctx, datos);
  const { segId, relevante } = datos;
  const bandera = datos.bandera === undefined && typeof relevante === 'boolean'
    ? (relevante ? 'DIFICULTAD' : 'NORMAL')
    : upper(datos.bandera);
  if (!BANDERAS_SEGUIMIENTO.includes(bandera)) throw falla('BANDERA_VALOR', 'Elige Normal, Atención o Dificultad.');
  const opciones = { ...OPT, consistentRead: true };
  const s = clean(segId) ? await wixData.get(C.SEG, clean(segId), opciones).catch(() => null) : null;
  if (!s || clean(s.app) !== APP || clean(s.eoId) !== ctx.eoId || s.activo === false || upper(s.entidad) !== 'PROYECTO') {
    throw falla('SEG_NO_EXISTE', 'El registro no existe.', 404);
  }
  const p = await proyectoVisible(ctx, s.entidadId, vista);
  await exigirEnrolamiento(ctx,p,vista);
  if (!puedeActualizarSeguimiento(ctx, p, s)) throw falla('SEG_EDICION', 'No puedes cambiar la bandera de este seguimiento.', 403);
  if (banderaSeguimiento(s) === bandera) return { bandera, mensaje: 'Sin cambios.' };
  await wixData.update(C.SEG, { ...s, banderaSeguimiento: bandera, relevante: bandera === 'DIFICULTAD', historialBanderas:{eventos:[...(Array.isArray(s.historialBanderas?.eventos)?s.historialBanderas.eventos:Array.isArray(s.historialBanderas)?s.historialBanderas:[]),{anterior:banderaSeguimiento(s),nueva:bandera,usrId:ctx.usrId,fecha:new Date().toISOString()}]} }, OPT);
  return { bandera, mensaje: 'Bandera actualizada.' };
}

// Edición del responsable: fecha, instancias y categoría 2 o 3. La categoría 1 y los validados no se editan aquí.
async function accionEditarReq(ctx, { prqId, fechaCompromiso, instanciaId, instanciaSolicitanteId, categoria, instanciasVinculadasIds, restringirConsultaReq }) {
  const { it, p } = await requerimientoPropio(ctx, prqId);
  if (catValida(it.categoria) === 1) throw falla('CAT_1', 'Los requerimientos de categoría 1 los administra el administrador.', 403);
  if (upper(it.estado) === 'VALIDADO') throw falla('VALIDADO', 'El requerimiento ya está validado. Márcalo como Observado para corregirlo.', 409);
  const cambios = {};
  const partes = [];
  if (fechaCompromiso !== undefined) {
    // La fecha compromiso es obligatoria: no se puede dejar vacía.
    const f = fechaValida(fechaCompromiso);
    if (!f) throw falla('FECHA', 'La fecha compromiso es obligatoria.');
    if (!(it.fechaCompromiso && inicioDia(new Date(it.fechaCompromiso)) === inicioDia(f))) {
      cambios.fechaCompromiso = f;
      partes.push(`fecha compromiso ${f.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' })}`);
    }
  }
  if (instanciaId !== undefined) {
    const id = await instanciaActivaReq(ctx,instanciaId, 'Elige la instancia responsable del cumplimiento.');
    if (id !== clean(it.instanciaId)) { cambios.instanciaId = id; partes.push('instancia responsable'); }
  }
  if (instanciaSolicitanteId !== undefined) {
    const id = await instanciaActivaReq(ctx,instanciaSolicitanteId, 'Elige la instancia solicitante.');
    if (id !== clean(it.instanciaSolicitanteId)) { cambios.instanciaSolicitanteId = id; partes.push('instancia solicitante'); }
  }
  if (categoria !== undefined) {
    const c = Number(categoria);
    if (![2, 3].includes(c)) throw falla('CATEGORIA', 'Solo puedes asignar categoría 2 o 3.', 400);
    if (c !== catValida(it.categoria)) { cambios.categoria = c; partes.push(`categoría ${c}`); }
  }
  if(instanciasVinculadasIds!==undefined){cambios.instanciasVinculadasIds=await validarRefsInstancias(ctx,instanciasVinculadasIds);partes.push('instancias vinculadas');}
  if(typeof restringirConsultaReq==='boolean' && restringirConsultaReq!==Boolean(it.restringirConsultaReq)){cambios.restringirConsultaReq=restringirConsultaReq;partes.push('alcance de consulta');}
  if (!Object.keys(cambios).length) return { mensaje: 'Sin cambios.' };
  if(instanciaId!==undefined) await congelarConsultaProyecto(ctx,p);
  await actualizarReq(ctx, it, cambios);
  await anotar(ctx, p, { req: it, nota: `${clean(it.etiqueta)}: se actualizó ${partes.join(', ')}.` });
  return { mensaje: 'Requerimiento actualizado.' };
}

// Alta de un requerimiento extraordinario por el responsable: solo categoría 2 o 3.
async function accionNuevoRequerimiento(ctx, { proyectoId, etiqueta, descripcion, tipoDocumentoClave, instanciaId, instanciaSolicitanteId, categoria, fechaCompromiso, instanciasVinculadasIds=[], restringirConsultaReq=false }) {
  const p = await proyectoPropio(ctx, proyectoId);
  const nombre = texto(etiqueta, 160);
  if (!nombre) throw falla('NOMBRE', 'Escribe el nombre del requerimiento.', 400);
  const cat = Number(categoria);
  if (![2, 3].includes(cat)) throw falla('CATEGORIA', 'Solo puedes agregar requerimientos de categoría 2 o 3.', 400);
  const resp = await instanciaActivaReq(ctx,instanciaId, 'Elige la instancia responsable del cumplimiento.');
  const sol = await instanciaActivaReq(ctx,instanciaSolicitanteId, 'Elige la instancia solicitante.');
  const f = fechaValida(fechaCompromiso);
  if (!f) throw falla('FECHA', 'La fecha compromiso es obligatoria.', 400);
  const existentes = await todos(wixData.query(C.PRQ).eq('proyectoId', clean(p._id)));
  const orden = existentes.reduce((m, r) => Math.max(m, Number(r.orden) || 0), 0) + 10;
  const folio = `${clean(p.folio)}-R${String(existentes.length + 1).padStart(3, '0')}`;
  const ahora = new Date();
  const refs=await validarRefsInstancias(ctx,instanciasVinculadasIds);
  await congelarConsultaProyecto(ctx,p);
  const saved = await wixData.insert(C.PRQ, {
    eoId: ctx.eoId, codigoEO: ctx.codigoEO, proyectoId: clean(p._id), requerimientoId: '', folio,
    instanciasVinculadasIds:refs,restringirConsultaReq:restringirConsultaReq===true,
    etiqueta: nombre, descripcion: texto(descripcion, 1000), extraordinario: true,
    tipoDocumentoClave: clean(tipoDocumentoClave), instanciaId: resp, instanciaSolicitanteId: sol,
    categoria: cat, orden, fechaCompromiso: f, estado: 'PENDIENTE', archivoVigenteId: '', observaciones: 0,
    ultimaActualizacion: ahora, ultimaActualizacionPorNombre: nombreUsr(ctx.usr), ultimaActualizacionPorTipo: 'STAFF', activo: true
  }, OPT);
  await anotar(ctx, p, { req: saved, nota: `Requerimiento extraordinario agregado por el responsable: ${nombre} (categoría ${cat}).` });
  return { mensaje: 'Requerimiento agregado a la parrilla.' };
}

// ── Documentos (Drive de la EO) ──────────────────────────────
// Estructura: Proyecto / Instancia / Requerimiento
async function repositorioActivo(ctx){
  const d=await sysDriveEstado(ctx.eoId);
  if(!d.conectado || !d.repositorioId)throw falla('DRIVE_NO_CONECTADO','La EO no tiene un repositorio Drive conectado.');
  return d.repositorioId;
}
function verificarVinculo(row,repo){
  if(clean(row.driveRepositorioId)!==repo)throw falla('DRIVE_RATIFICAR','La carpeta debe ratificarse en el Panel para el repositorio activo.',409);
}
async function carpetaRequerimiento(ctx, p, it, repo) {
  p=await wixData.get(C.PRY,clean(p._id),DRIVE_READ);
  if(!p||clean(p.eoId)!==ctx.eoId||p.activo===false)throw falla('PROYECTO_AJENO','Proyecto no disponible.',403);
  if(clean(p.driveFolderId))verificarVinculo(p,repo);
  if (p.driveFolderSeleccionada === true) {
    if (!clean(p.driveFolderId)) throw falla('DRIVE_CARPETA', 'El proyecto no tiene una carpeta vinculada.');
    return clean(p.driveFolderId);
  }
  if (clean(it.driveFolderId) && clean(it.driveRepositorioId)===repo) return clean(it.driveFolderId);
  let carpetaProyecto = clean(p.driveFolderId);
  if (!carpetaProyecto) {
    const c = /** @type {any} */ (await sysDriveAsegurarCarpeta(ctx.eoId, `${clean(p.folio)} · ${clean(p.nombre)}`.slice(0, 180), '', repo));
    carpetaProyecto = clean(c?.id);
    const actual=await wixData.get(C.PRY,clean(p._id),DRIVE_READ);
    if(!actual||clean(actual.eoId)!==ctx.eoId||actual.activo===false)throw falla('PROYECTO_AJENO','Proyecto no disponible.',403);
    if(clean(actual.driveFolderId)){verificarVinculo(actual,repo);carpetaProyecto=clean(actual.driveFolderId);if(actual.driveFolderSeleccionada===true)return carpetaProyecto;}
    else await wixData.update(C.PRY, { ...actual, driveFolderId: carpetaProyecto, driveRepositorioId:repo }, OPT);
  }
  let nombreInstancia = 'General';
  if (clean(it.instanciaId)) {
    const ins = await wixData.get(C.INS, clean(it.instanciaId), OPT).catch(() => null);
    if (ins) nombreInstancia = clean(ins.siglas || ins.nombre) || nombreInstancia;
  }
  const ci = /** @type {any} */ (await sysDriveAsegurarCarpeta(ctx.eoId, nombreInstancia.slice(0, 120), carpetaProyecto, repo));
  const cr = /** @type {any} */ (await sysDriveAsegurarCarpeta(ctx.eoId, clean(it.etiqueta).slice(0, 150), clean(ci?.id), repo));
  const id = clean(cr?.id);
  await wixData.update(C.PRQ, { ...it, driveFolderId: id, driveRepositorioId:repo }, OPT);
  return id;
}

function puedeCargar(it) {
  const est = upper(it.estado);
  if (['VALIDADO', 'NO_APLICA'].includes(est)) {
    throw falla('CARGA_NO_PERMITIDA', est === 'VALIDADO'
      ? 'El requerimiento ya está validado. Si hay que reemplazar el documento, márcalo primero como Observado.'
      : 'El requerimiento está marcado como No aplica.', 409);
  }
}

// Reservas persistentes: evitan repetir el consecutivo al cargar en paralelo.
const CARGAS_DRIVE = 'GES_CargasArchivos';
const DRIVE_READ = { suppressAuth: true, consistentRead: true };
async function cargaPorId(id) {
  try { return await wixData.get(CARGAS_DRIVE, clean(id), DRIVE_READ); }
  catch (error) {
    if (/not found|does not exist|no existe/i.test(String(error?.message))) return null;
    throw error;
  }
}
function nombreCarga(p, it, numero, original) {
  const extension = clean(original).match(/\.([A-Za-z0-9]{1,10})$/);
  const folio = clean(it.folio) || `${clean(p.folio)}-R${clean(it._id).replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase()}`;
  return `${folio.replace(/[^A-Za-z0-9_-]/g, '-')}-${String(numero).padStart(3, '0')}${extension ? '.' + extension[1].toLowerCase() : ''}`;
}
async function reservarCarga(ctx, p, it, datos, carpetaId, repo) {
  const [reservas, registrados] = await Promise.all([
    wixData.query(CARGAS_DRIVE).eq('prqId', clean(it._id)).descending('numero').limit(1).find(DRIVE_READ),
    wixData.query(C.ARC).eq('entidad', 'PROYECTO_REQUERIMIENTO').eq('entidadId', clean(it._id)).descending('version').limit(1).find(DRIVE_READ)
  ]);
  let numero = Math.max(Number(reservas.items[0]?.numero) || 0, Number(registrados.items[0]?.version) || 0) + 1;
  for (let intento = 0; intento < 10; intento++, numero++) {
    const id = createHash('sha256').update(`GESTION:CARGA:${clean(it._id)}:${numero}`).digest('hex').slice(0, 32);
    const reserva = {
      _id: id, eoId: ctx.eoId, codigoEO: ctx.codigoEO, proyectoId: clean(p._id), prqId: clean(it._id),
      usrId: ctx.usrId, numero, nombreArchivo: nombreCarga(p, it, numero, datos.nombreArchivo),
      nombreOriginal: texto(datos.nombreArchivo, 200), mimeType: texto(datos.mimeType, 120) || 'application/octet-stream',
      tamano: Number(datos.tamano), carpetaId, driveRepositorioId:repo, estado: 'PREPARADA', fechaCreacion: new Date()
    };
    try { return await wixData.insert(CARGAS_DRIVE, reserva, OPT); }
    catch (error) {
      // Sólo una colisión de ID permite pasar al siguiente número.
      if (!(await cargaPorId(id))) throw error;
    }
  }
  throw falla('CARGA_OCUPADA', 'Hay varias cargas simultáneas. Intenta de nuevo.');
}

async function accionPrepararCarga(ctx, { prqId, nombreArchivo, mimeType, tamano }) {
  const { it, p } = await requerimientoParaCarga(ctx, prqId);
  puedeCargar(it);
  const bytes = Number(tamano);
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > MAX_CARGA_BYTES) {
    throw falla('ARCHIVO', `Selecciona un archivo de hasta ${MAX_CARGA_BYTES / 1048576} MB.`);
  }
  if (!clean(nombreArchivo) || /[\x00-\x1f]/.test(nombreArchivo)) throw falla('ARCHIVO', 'El nombre del archivo no es válido.');
  const repo=await repositorioActivo(ctx);
  const carpetaId = await carpetaRequerimiento(ctx, p, it,repo);
  const reserva = await reservarCarga(ctx, p, it, { nombreArchivo, mimeType, tamano: bytes }, carpetaId,repo);
  const sesion = await sysDriveCrearSesionCarga({
    eoId: ctx.eoId, carpetaId, repositorioId:repo, nombreArchivo: reserva.nombreArchivo,
    mimeType: reserva.mimeType, tamano: bytes, origen: ctx.origenCarga || ORIGEN_CARGA
  });
  return { uploadUrl: sesion.uploadUrl, cargaId: reserva._id, nombreArchivo: reserva.nombreArchivo, numero: reserva.numero };
}

async function accionConfirmarCarga(ctx, { prqId, driveFileId, cargaId = '', enNombreDe = false, medio = '', nota = '' }) {
  const { it, p } = await requerimientoParaCarga(ctx, prqId);
  const repo=await repositorioActivo(ctx);
  const info = await sysDriveInfoArchivo(ctx.eoId, driveFileId,repo);
  if (!info?.id || !Array.isArray(info.parents)) throw falla('CARGA_INVALIDA', 'Drive no confirma el archivo.');
  let reserva = cargaId ? await cargaPorId(cargaId) : null;
  if (!cargaId) {
    const r = await wixData.query(CARGAS_DRIVE).eq('prqId', clean(it._id)).eq('nombreArchivo', clean(info.name)).limit(2).find(DRIVE_READ);
    if (r.items.length === 1) reserva = r.items[0];
  }
  if (cargaId && !reserva) throw falla('CARGA_INVALIDA', 'No existe la reserva de esta carga.');
  if(reserva)verificarVinculo(reserva,repo);else throw falla('CARGA_INVALIDA','Inicia de nuevo la carga para el repositorio actual.');
  const carpetaId = clean(reserva.carpetaId);
  if (!carpetaId || !info.parents.includes(carpetaId)) throw falla('CARGA_INVALIDA', 'El archivo no corresponde a la carpeta autorizada.');
  if (reserva && (reserva.eoId !== ctx.eoId || reserva.prqId !== clean(it._id) || reserva.proyectoId !== clean(p._id) || reserva.usrId !== ctx.usrId || reserva.nombreArchivo !== clean(info.name) || Number(reserva.tamano) !== Number(info.size))) {
    throw falla('CARGA_INVALIDA', 'La carga no coincide con el usuario, proyecto, nombre o tamaño autorizado.');
  }
  if (!(Number(info.size) > 0) || Number(info.size) > MAX_CARGA_BYTES) throw falla('ARCHIVO', 'El tamaño del archivo no está permitido.');
  const repetidos = await wixData.query(C.ARC).eq('entidad', 'PROYECTO_REQUERIMIENTO').eq('entidadId', clean(it._id)).eq('driveFileId', clean(info.id)).limit(1).find(DRIVE_READ);
  if (repetidos.items.length) {
    const existente = repetidos.items[0];
    // Repara la finalización si la respuesta se perdió después de registrar el archivo.
    if (!it.fechaEntrega && !['VALIDADO', 'NO_APLICA'].includes(upper(it.estado))) {
      await actualizarReq(ctx, it, { estado: 'ENTREGADO', fechaEntrega: existente.fechaCarga || new Date(), archivoVigenteId: clean(existente._id) });
    }
    if (reserva && reserva.estado !== 'CONFIRMADA') {
      await wixData.update(CARGAS_DRIVE, { ...reserva, estado: 'CONFIRMADA', driveFileId: clean(info.id), archivoId: clean(existente._id), fechaConfirmacion: new Date() }, OPT);
    }
    return { mensaje: 'Documento ya registrado.', archivoId: clean(existente._id) };
  }
  puedeCargar(it);
  if (reserva?.estado === 'CONFIRMADA') throw falla('CARGA_DUPLICADA', 'La reserva ya fue utilizada con otro archivo.');
  let nombreInstancia = '';
  if (enNombreDe === true) {
    const ins = clean(it.instanciaId) ? await wixData.get(C.INS, clean(it.instanciaId), OPT) : null;
    nombreInstancia = clean(ins?.nombre) || 'Instancia';
  }
  const med = enNombreDe === true ? (MEDIOS.includes(upper(medio)) ? upper(medio) : 'OTRO') : 'APP';
  const ultimos = await wixData.query(C.ARC).eq('entidad', 'PROYECTO_REQUERIMIENTO').eq('entidadId', clean(it._id)).descending('version').limit(1).find(DRIVE_READ);
  const numero = Number(reserva?.numero) || (Number(ultimos.items[0]?.version) || 0) + 1;
  const ahora = new Date();
  const datos = {
    app: APP, eoId: ctx.eoId, codigoEO: ctx.codigoEO,
    entidad: 'PROYECTO_REQUERIMIENTO', entidadId: clean(it._id), proyectoId: clean(p._id),
    driveFileId: clean(info.id), driveFolderId: carpetaId, nombreArchivo: clean(info.name),
    nombreOriginal: clean(reserva?.nombreOriginal) || clean(info.name), cargaId: clean(reserva?._id), secuencia: numero,
    mimeType: clean(info.mimeType), tamano: Number(info.size), version: numero,
    reemplazaArchivoId: '', vigente: true, cargadoPorUsrId: ctx.usrId, cargadoPorNombre: nombreUsr(ctx.usr),
    cargadoEnNombreDe: nombreInstancia, medioRecepcion: med, fechaCarga: ahora, activo: true
  };
  if (reserva) datos._id = createHash('sha256').update(`GESTION:ARCHIVO:${reserva._id}`).digest('hex').slice(0, 32);
  let arc, insertado = true;
  try { arc = await wixData.insert(C.ARC, datos, OPT); }
  catch (error) {
    const existente = datos._id ? await wixData.get(C.ARC, datos._id, DRIVE_READ) : null;
    if (!existente || clean(existente.driveFileId) !== clean(info.id)) throw error;
    arc = existente;
    insertado = false;
  }
  const desde = upper(it.estado);
  // Se conserva la colección completa; archivoVigenteId sólo señala la carga más reciente por compatibilidad.
  await actualizarReq(ctx, it, { estado: 'ENTREGADO', fechaEntrega: ahora, archivoVigenteId: clean(arc._id) });
  if (reserva) await wixData.update(CARGAS_DRIVE, { ...reserva, estado: 'CONFIRMADA', driveFileId: clean(info.id), archivoId: clean(arc._id), fechaConfirmacion: ahora }, OPT);
  if (insertado) await anotar(ctx, p, {
    tipo: 'CAMBIO_ESTADO', req: it, estadoAnterior: desde, estadoNuevo: 'ENTREGADO',
    enNombreDe: nombreInstancia, archivoIds: [clean(arc._id)],
    nota: `${clean(it.etiqueta)}: documento ${clean(info.name)} agregado al expediente (consecutivo ${numero}).` + (clean(nota) ? ` ${texto(nota, 1200)}` : '')
  });
  return { mensaje: 'Documento agregado. Se conservan todos los documentos del requerimiento.', archivoId: clean(arc._id) };
}



// ── Adjuntos de Seguimiento: independientes de los requerimientos ──
function mapAdjuntoSeg(a) {
  return { id: clean(a._id), nombre: clean(a.nombreArchivo), nombreOriginal: clean(a.nombreOriginal),
    tamano: Number(a.tamano)||0, mimeType: clean(a.mimeType), fechaCarga: a.fechaCarga||null,
    cargadoPorNombre: clean(a.cargadoPorNombre), secuencia: Number(a.secuencia)||Number(a.version)||1 };
}
async function seguimientoDocumento(ctx, proyectoId, seguimientoId, vista, escritura=false) {
  const v=vistaDe(ctx,{vista});
  const p=await proyectoVisible(ctx,proyectoId,v);
  const alcance=await alcanceProyecto(ctx,p,v);
  if(escritura) await exigirEnrolamiento(ctx,p,v);
  const seg=clean(seguimientoId)?await wixData.get(C.SEG,clean(seguimientoId),DRIVE_READ).catch(()=>null):null;
  if(!seg || seg.app!==APP || clean(seg.eoId)!==ctx.eoId || seg.entidad!=='PROYECTO' ||
     clean(seg.entidadId)!==clean(p._id) || seg.activo===false || !esSegOperativo(seg))
    throw falla('SEG_NO_EXISTE','El seguimiento no está disponible.',404);
  if(v==='INSTANCIA' && ctx.modo!=='ADM'){
    const propias=new Set(await misInstancias(ctx));
    const reqs=await todos(wixData.query(C.PRQ).eq('eoId',ctx.eoId).eq('proyectoId',clean(p._id)).eq('activo',true),DRIVE_READ);
    const legados=new Set(reqs.filter(r=>propias.has(clean(r.instanciaId))).map(r=>clean(r._id)));
    const permitidos=new Set(reqs.filter(r=>reqVisibleEnAlcance(r,propias,alcance)).map(r=>clean(r._id)));
    if(!segVisibleEnAlcance(ctx,seg,legados,propias,permitidos,alcance))
      throw falla('ARCHIVO','No tienes acceso a este seguimiento.',403);
  }
  if(escritura && (seg.tipo!=='ANOTACION' || !puedeRegistrarSeguimiento(ctx,p) || !puedeActualizarSeguimiento(ctx,p,seg)))
    throw falla('SEG_EDICION','No puedes adjuntar documentos a este seguimiento.',403);
  return {p,seg};
}
async function carpetaSeguimiento(ctx,p,repo) {
  let actual=await wixData.get(C.PRY,clean(p._id),DRIVE_READ);
  if(!actual||clean(actual.eoId)!==ctx.eoId||actual.activo===false)throw falla('PROYECTO_AJENO','Proyecto no disponible.',403);
  let padre=clean(actual.driveFolderId);
  if(padre)verificarVinculo(actual,repo);
  if(!padre){
    if(actual.driveFolderSeleccionada===true)throw falla('DRIVE_CARPETA','El proyecto no tiene carpeta vinculada.');
    const c=await sysDriveAsegurarCarpeta(ctx.eoId,(clean(actual.folio)+' · '+clean(actual.nombre)).slice(0,180),'',repo);
    actual=await wixData.get(C.PRY,clean(p._id),DRIVE_READ);
    if(!actual||clean(actual.eoId)!==ctx.eoId||actual.activo===false)throw falla('PROYECTO_AJENO','Proyecto no disponible.',403);
    padre=clean(actual.driveFolderId);
    if(padre)verificarVinculo(actual,repo);
    if(!padre){
      if(actual.driveFolderSeleccionada===true)throw falla('DRIVE_CARPETA','El proyecto no tiene carpeta vinculada.');
      padre=clean(c?.id);
      if(!padre)throw falla('DRIVE_CARPETA','No se creó la carpeta del proyecto.');
      await wixData.update(C.PRY,{...actual,driveFolderId:padre,driveRepositorioId:repo},OPT);
    }
  }
  const carpeta=await sysDriveAsegurarCarpeta(ctx.eoId,'SEGUIMIENTOS',padre,repo);
  if(!clean(carpeta?.id))throw falla('DRIVE_CARPETA','No se creó la carpeta SEGUIMIENTOS.');
  return clean(carpeta.id);
}
// Reserva SEG: usa el índice existente con un espacio de claves distinto de los requerimientos.
const claveReservaSeg=seg=>'SEG:'+clean(seg._id);
function nombreCargaSeg(p,seg,numero,original){
  const ext=clean(original).match(/\.([A-Za-z0-9]{1,10})$/);
  const folio=clean(seg.folioSeguimiento)||('SEG-'+clean(seg._id));
  return (clean(p.folio)+'-'+folio+'-'+String(numero).padStart(3,'0')+(ext?'.'+ext[1].toLowerCase():'')).replace(/[^A-Za-z0-9_.-]/g,'-');
}
async function accionPrepararCargaSeg(ctx,{proyectoId,seguimientoId,vista,nombreArchivo,mimeType,tamano}){
  const {p,seg}=await seguimientoDocumento(ctx,proyectoId,seguimientoId,vista,true);
  const bytes=Number(tamano);
  if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>MAX_CARGA_BYTES)throw falla('ARCHIVO','Selecciona un archivo de hasta 1 GB.');
  if(!clean(nombreArchivo)||/[\x00-\x1f]/.test(nombreArchivo))throw falla('ARCHIVO','El nombre del archivo no es válido.');
  const repo=await repositorioActivo(ctx);
  const carpetaId=await carpetaSeguimiento(ctx,p,repo);
  const clave=claveReservaSeg(seg);
  const [reservas,registrados]=await Promise.all([
    wixData.query(CARGAS_DRIVE).eq('prqId',clave).descending('numero').limit(1).find(DRIVE_READ),
    wixData.query(C.ARC).eq('entidad','SEGUIMIENTO').eq('entidadId',clean(seg._id)).descending('version').limit(1).find(DRIVE_READ)
  ]);
  let numero=Math.max(Number(reservas.items[0]?.numero)||0,Number(registrados.items[0]?.version)||0)+1;
  for(let intento=0;intento<10;intento++,numero++){
    const id=createHash('sha256').update('GESTION:CARGA:SEG:'+clean(seg._id)+':'+numero).digest('hex').slice(0,32);
    const reserva={_id:id,eoId:ctx.eoId,codigoEO:ctx.codigoEO,proyectoId:clean(p._id),prqId:clave,usrId:ctx.usrId,
      numero,nombreArchivo:nombreCargaSeg(p,seg,numero,nombreArchivo),nombreOriginal:texto(nombreArchivo,200),
      mimeType:texto(mimeType,120)||'application/octet-stream',tamano:bytes,carpetaId,driveRepositorioId:repo,estado:'PREPARADA',fechaCreacion:new Date()};
    try{await wixData.insert(CARGAS_DRIVE,reserva,OPT);}
    catch(e){if(await cargaPorId(id))continue;throw e;}
    const sesion=await sysDriveCrearSesionCarga({eoId:ctx.eoId,carpetaId,repositorioId:repo,nombreArchivo:reserva.nombreArchivo,mimeType:reserva.mimeType,tamano:bytes,origen:ctx.origenCarga||ORIGEN_CARGA});
    return {uploadUrl:sesion.uploadUrl,cargaId:id,nombreArchivo:reserva.nombreArchivo,numero};
  }
  throw falla('CARGA_OCUPADA','Hay varias cargas simultáneas. Intenta nuevamente.');
}
async function accionConfirmarCargaSeg(ctx,{proyectoId,seguimientoId,vista,driveFileId,cargaId}){
  const {p,seg}=await seguimientoDocumento(ctx,proyectoId,seguimientoId,vista,true);
  const reserva=clean(cargaId)?await cargaPorId(cargaId):null;
  if(!reserva||reserva.eoId!==ctx.eoId||reserva.prqId!==claveReservaSeg(seg)||reserva.proyectoId!==clean(p._id)||reserva.usrId!==ctx.usrId)
    throw falla('CARGA_INVALIDA','La reserva no corresponde al seguimiento o al usuario.');
  const repo=await repositorioActivo(ctx);
  verificarVinculo(reserva,repo);
  const info=await sysDriveInfoArchivo(ctx.eoId,driveFileId,repo);
  if(!info?.id||!Array.isArray(info.parents)||!info.parents.includes(reserva.carpetaId)||clean(info.name)!==reserva.nombreArchivo||
    Number(info.size)!==Number(reserva.tamano)||!(Number(info.size)>0)||Number(info.size)>MAX_CARGA_BYTES)
    throw falla('CARGA_INVALIDA','Drive no confirma el archivo autorizado.');
  if(reserva.estado==='CONFIRMADA'&&clean(reserva.driveFileId)!==clean(info.id))throw falla('CARGA_DUPLICADA','La reserva ya se utilizó.');
  const id=createHash('sha256').update('GESTION:ARCHIVO:SEG:'+reserva._id).digest('hex').slice(0,32);
  const datos={_id:id,app:APP,eoId:ctx.eoId,codigoEO:ctx.codigoEO,entidad:'SEGUIMIENTO',entidadId:clean(seg._id),
    proyectoId:clean(p._id),driveFileId:clean(info.id),driveFolderId:reserva.carpetaId,nombreArchivo:clean(info.name),
    nombreOriginal:reserva.nombreOriginal,cargaId:reserva._id,secuencia:Number(reserva.numero),mimeType:clean(info.mimeType),
    tamano:Number(info.size),version:Number(reserva.numero),vigente:true,cargadoPorUsrId:ctx.usrId,
    cargadoPorNombre:nombreUsr(ctx.usr),medioRecepcion:'APP',fechaCarga:new Date(),activo:true};
  try{await wixData.insert(C.ARC,datos,OPT);}
  catch(e){const anterior=await wixData.get(C.ARC,id,DRIVE_READ).catch(()=>null);if(!anterior||clean(anterior.driveFileId)!==clean(info.id))throw e;}
  if(reserva.estado!=='CONFIRMADA')await wixData.update(CARGAS_DRIVE,{...reserva,estado:'CONFIRMADA',driveFileId:clean(info.id),archivoId:id,fechaConfirmacion:new Date()},OPT);
  return {mensaje:'Documento adjuntado al seguimiento.',archivoId:id};
}


// v0.12.3 · Documentos de minuta (sin dependencia de proyecto).
const hashMinuta = v => createHash('sha256').update(v).digest('hex').slice(0,32);
const configPrgId = ctx => hashMinuta('GESTION:DRIVE:PROGRAMACION:'+ctx.eoId);
export async function gestionDriveProgramacion(ctx){
  const id=configPrgId(ctx);
  const row=await wixData.get(C.CAT,id,DRIVE_READ).catch(()=>null);
  const drive=await sysDriveEstado(ctx.eoId);
  return row?.eoId===ctx.eoId && row?.activo!==false && row?.catalogo==='DRIVE_PROGRAMACION'
    ? {configurado:!!clean(row.clave)&&drive.conectado&&!!drive.repositorioId&&row.driveRepositorioId===drive.repositorioId, pendiente:!!clean(row.clave)&&row.driveRepositorioId!==drive.repositorioId,id:clean(row.clave),nombre:clean(row.etiqueta),repositorioId:drive.repositorioId} : {configurado:false,id:'',nombre:''};
}
export async function gestionGuardarDriveProgramacion(ctx,carpeta){
  if(!(ctx.esPrincipal || (ctx.bloques?.includes('DOCUMENTAL')&&ctx.bloques?.includes('CONFIGURACION')))||!clean(carpeta?.id))throw falla('DRIVE_CARPETA','Carpeta no autorizada.',403);
  const repo=await repositorioActivo(ctx);
  if(carpeta.repositorioId!==repo)throw falla('DRIVE_REPOSITORIO','La conexión cambió. Vuelve a elegir la carpeta.');
  await wixData.save(C.CAT,{driveRepositorioId:repo,_id:configPrgId(ctx),eoId:ctx.eoId,codigoEO:ctx.codigoEO,catalogo:'DRIVE_PROGRAMACION',clave:clean(carpeta.id),etiqueta:clean(carpeta.nombre)||'Carpeta de Programación',activo:true},OPT);
  return gestionDriveProgramacion(ctx);
}
function codigoMinuta(it){
  return (clean(it.codigoActividad)||clean(it.folioActividad)||clean(it.folio)||('ACT-'+clean(it._id))).replace(/[^A-Za-z0-9_.-]/g,'-');
}
const claveReservaMinuta=(ctx,it)=>'MINUTA:'+ctx.eoId+':'+clean(it._id);
async function minutaDocumento(ctx,actividadId,escritura=false){
  const it=await actividadDeEO(ctx,actividadId);
  const fecha=new Date(it.inicioConsulta||it.fecha||it.inicio).getTime();
  if(!Number.isFinite(fecha))throw falla('ACTIVIDAD_NO_EXISTE','Actividad sin fecha válida.',404);
  const ev=await sysPrgGetEventos({...prgBase(ctx),lecturaCompleta:true,desde:new Date(fecha-86400000).toISOString(),hasta:new Date(fecha+86400000).toISOString()});
  if(!ev?.ok||ev.lecturaCompleta!==true||!Array.isArray(ev.eventos))throw falla('PROGRAMACION','No fue posible verificar el acceso a la actividad.',409);
  const a=ev.eventos.find(e=>clean(e.id)===clean(it._id));
  if(!a)throw falla('ARCHIVO','No tienes acceso a esta actividad.',403);
  // Conserva el filtro de actividades legadas de programacionContexto.
  if(!a.gestionProgramacion && !a.puedeEditar){
    const ids=upper(a.vinculo?.entidad)==='PROYECTO'?[clean(a.vinculo.entidadId)]:[];
    const propia=clean(a.creadoPorMemberId)===ctx.memberId;
    if(ids.length){
      const proyectos=await todos(wixData.query(C.PRY).eq('eoId',ctx.eoId),DRIVE_READ);
      const alcance=await alcanceActividades(ctx,proyectos.filter(p=>p.activo!==false));
      if(!ids.some(id=>alcance.ids.has(id)))throw falla('ARCHIVO','No tienes acceso a esta actividad.',403);
    }
    if(ctx.modo==='CLIENTE'&&a.fuente==='USR'&&!a.visibleCliente&&!propia)throw falla('ARCHIVO','No tienes acceso a esta actividad.',403);
  }
  const puedeAdjuntar=a.puedeEditar===true&&!esCumplida(it)&&upper(a.cumplimiento?.estado)!=='CUMPLIDO';
  if(escritura&&!puedeAdjuntar)throw falla('ACTIVIDAD_EDICION','No puedes adjuntar documentos a esta minuta.',403);
  return {it,puedeAdjuntar};
}
async function carpetaMinuta(ctx,it,repo){
  const padre=await gestionDriveProgramacion(ctx);
  if(!padre.configurado||padre.repositorioId!==repo)throw falla('DRIVE_CARPETA','Configura primero la carpeta Drive de Programación en el panel.');
  const id=hashMinuta('GESTION:CARPETA:MINUTA:'+ctx.eoId+':'+clean(it._id)+':'+padre.id+':'+repo);
  const anterior=await cargaPorId(id);
  if(anterior?.eoId===ctx.eoId&&anterior.estado==='CARPETA'&&clean(anterior.carpetaId))return clean(anterior.carpetaId);
  const nombre=(codigoMinuta(it)+' · '+clean(it.titulo)).slice(0,180);
  const carpeta=await sysDriveAsegurarCarpeta(ctx.eoId,nombre,padre.id,repo);
  if(!clean(carpeta?.id))throw falla('DRIVE_CARPETA','No se creó la carpeta de la minuta.');
  const row={_id:id,eoId:ctx.eoId,codigoEO:ctx.codigoEO,prqId:'MINUTA_CARPETA:'+clean(it._id),carpetaId:clean(carpeta.id),nombreArchivo:nombre,estado:'CARPETA',fechaCreacion:new Date()};
  try{await wixData.insert(CARGAS_DRIVE,row,OPT);return row.carpetaId;}
  catch(e){const r=await cargaPorId(id);if(r?.eoId===ctx.eoId&&r.estado==='CARPETA'&&r.carpetaId)return clean(r.carpetaId);throw e;}
}
function nombreCargaMinuta(it,numero,original){
  const ext=clean(original).match(/\.([A-Za-z0-9]{1,10})$/);
  return codigoMinuta(it)+'-'+String(numero).padStart(3,'0')+(ext?'.'+ext[1].toLowerCase():'');
}
async function accionListarMinuta(ctx,{actividadId}){
  const {it,puedeAdjuntar}=await minutaDocumento(ctx,actividadId);
  const [docs,config]=await Promise.all([
    todos(wixData.query(C.ARC).eq('app',APP).eq('eoId',ctx.eoId).eq('entidad','MINUTA').eq('entidadId',clean(it._id)).eq('activo',true),DRIVE_READ),
    gestionDriveProgramacion(ctx)
  ]);
  return {archivos:docs.sort((a,b)=>Number(a.version)-Number(b.version)).map(mapAdjuntoSeg),puedeAdjuntar,configurado:config.configurado,codigoActividad:codigoMinuta(it)};
}
export async function gestionMinutaDesdePanel(ctx,accion,datos){
  if(accion==='MIN_DOC_LISTAR')return accionListarMinuta(ctx,datos);
  if(accion==='MIN_CARGA_PREPARAR')return accionPrepararCargaMinuta(ctx,datos);
  if(accion==='MIN_CARGA_CONFIRMAR')return accionConfirmarCargaMinuta(ctx,datos);
  throw falla('ACCION','Acción de minuta no reconocida.');
}
async function accionPrepararCargaMinuta(ctx,{actividadId,nombreArchivo,mimeType,tamano}){
  const {it}=await minutaDocumento(ctx,actividadId,true);
  const bytes=Number(tamano);
  if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>MAX_CARGA_BYTES)throw falla('ARCHIVO','Selecciona un archivo de hasta 1 GB.');
  if(!clean(nombreArchivo)||/[\x00-\x1f]/.test(nombreArchivo))throw falla('ARCHIVO','El nombre del archivo no es válido.');
  const repo=await repositorioActivo(ctx);
  const carpetaId=await carpetaMinuta(ctx,it,repo);
  const clave=claveReservaMinuta(ctx,it);
  const [reservas,registrados]=await Promise.all([
    wixData.query(CARGAS_DRIVE).eq('prqId',clave).descending('numero').limit(1).find(DRIVE_READ),
    wixData.query(C.ARC).eq('eoId',ctx.eoId).eq('entidad','MINUTA').eq('entidadId',clean(it._id)).descending('version').limit(1).find(DRIVE_READ)
  ]);
  let numero=Math.max(Number(reservas.items[0]?.numero)||0,Number(registrados.items[0]?.version)||0)+1;
  for(let intento=0;intento<10;intento++,numero++){
    const id=createHash('sha256').update('GESTION:CARGA:MINUTA:'+ctx.eoId+':'+clean(it._id)+':'+numero).digest('hex').slice(0,32);
    const reserva={_id:id,eoId:ctx.eoId,codigoEO:ctx.codigoEO,proyectoId:'',prqId:clave,usrId:ctx.usrId,
      numero,nombreArchivo:nombreCargaMinuta(it,numero,nombreArchivo),nombreOriginal:texto(nombreArchivo,200),
      mimeType:texto(mimeType,120)||'application/octet-stream',tamano:bytes,carpetaId,driveRepositorioId:repo,estado:'PREPARADA',fechaCreacion:new Date()};
    try{await wixData.insert(CARGAS_DRIVE,reserva,OPT);}
    catch(e){if(await cargaPorId(id))continue;throw e;}
    const sesion=await sysDriveCrearSesionCarga({eoId:ctx.eoId,carpetaId,repositorioId:repo,nombreArchivo:reserva.nombreArchivo,mimeType:reserva.mimeType,tamano:bytes,origen:ctx.origenCarga||ORIGEN_CARGA});
    return {uploadUrl:sesion.uploadUrl,cargaId:id,nombreArchivo:reserva.nombreArchivo,numero};
  }
  throw falla('CARGA_OCUPADA','Hay varias cargas simultáneas. Intenta nuevamente.');
}
async function accionConfirmarCargaMinuta(ctx,{actividadId,driveFileId,cargaId}){
  const {it}=await minutaDocumento(ctx,actividadId,true);
  const reserva=clean(cargaId)?await cargaPorId(cargaId):null;
  if(!reserva||reserva.eoId!==ctx.eoId||reserva.prqId!==claveReservaMinuta(ctx,it)||reserva.usrId!==ctx.usrId)
    throw falla('CARGA_INVALIDA','La reserva no corresponde a la minuta o al usuario.');
  const repo=await repositorioActivo(ctx);
  verificarVinculo(reserva,repo);
  const info=await sysDriveInfoArchivo(ctx.eoId,driveFileId,repo);
  if(!info?.id||!Array.isArray(info.parents)||!info.parents.includes(reserva.carpetaId)||clean(info.name)!==reserva.nombreArchivo||
    Number(info.size)!==Number(reserva.tamano)||!(Number(info.size)>0)||Number(info.size)>MAX_CARGA_BYTES)
    throw falla('CARGA_INVALIDA','Drive no confirma el archivo autorizado.');
  if(reserva.estado==='CONFIRMADA'&&clean(reserva.driveFileId)!==clean(info.id))throw falla('CARGA_DUPLICADA','La reserva ya se utilizó.');
  const id=createHash('sha256').update('GESTION:ARCHIVO:MINUTA:'+reserva._id).digest('hex').slice(0,32);
  const datos={_id:id,app:APP,eoId:ctx.eoId,codigoEO:ctx.codigoEO,entidad:'MINUTA',entidadId:clean(it._id),
    proyectoId:'',driveFileId:clean(info.id),driveFolderId:reserva.carpetaId,nombreArchivo:clean(info.name),
    nombreOriginal:reserva.nombreOriginal,cargaId:reserva._id,secuencia:Number(reserva.numero),mimeType:clean(info.mimeType),
    tamano:Number(info.size),version:Number(reserva.numero),vigente:true,cargadoPorUsrId:ctx.usrId,
    cargadoPorNombre:nombreUsr(ctx.usr),medioRecepcion:ctx.origenCarga?'PANEL':'APP',fechaCarga:new Date(),activo:true};
  try{await wixData.insert(C.ARC,datos,OPT);}
  catch(e){const anterior=await wixData.get(C.ARC,id,DRIVE_READ).catch(()=>null);if(!anterior||clean(anterior.driveFileId)!==clean(info.id))throw e;}
  if(reserva.estado!=='CONFIRMADA')await wixData.update(CARGAS_DRIVE,{...reserva,estado:'CONFIRMADA',driveFileId:clean(info.id),archivoId:id,fechaConfirmacion:new Date()},OPT);
  return {mensaje:'Documento adjuntado a la minuta.',archivoId:id};
}

// ── Programación (núcleo SYS · SCaD_Programacion) ────────────
// Requerida: fuente ADM o MODULO. Propia: fuente USR (tipos autorizados por rol).
const prgBase = ctx => ({ app: APP, codigoEO: ctx.codigoEO, memberId: ctx.memberId });
async function prg(fn, ctx, args = {}) {
  const r = /** @type {any} */ (await fn({ ...prgBase(ctx), ...args }));
  if (!r?.ok) throw falla('PROGRAMACION', r?.mensaje || 'No fue posible completar la operación de Programación.', 409);
  return r;
}
async function actividadDeEO(ctx, actividadId) {
  const it = clean(actividadId) ? await wixData.get(C.PRG, clean(actividadId), OPT).catch(() => null) : null;
  if (!it || upper(it.app) !== APP || clean(it.enteOperador) !== ctx.codigoEO || it.activo !== true) {
    throw falla('ACTIVIDAD_NO_EXISTE', 'La actividad no existe o ya no está activa.', 404);
  }
  return it;
}
const esCumplida = it => upper(it.cumplimientoEstado) === 'CUMPLIDO';
const esPropiaUsr = it => upper(it.fuente) === 'USR';
const proyectosDeActividad = it => it?.gestionProgramacion?.version === 1 ? it.gestionProgramacion.proyectosIds || [] : (upper(it.entidad) === 'PROYECTO' ? [clean(it.entidadId)] : []);
const proyectoDeActividad = it => proyectosDeActividad(it)[0] || '';

async function cumplirActividad(ctx, it, p, { nota = '', req = null, ...visibilidad } = {}) {
  await prg(sysPrgCumplirEvento, ctx, { eventoId: clean(it._id), nota: texto(nota, 2000), autorizado: true });
  if (p) {
    await anotar(ctx, p, {
      tipo: 'ACTIVIDAD_CUMPLIDA', req, actividad: it, ...visibilidad,
      nota: texto(nota, 2000) || `Actividad cumplida: ${clean(it.titulo)}.`
    });
  }
}

// Proyectos cuyas actividades ve el usuario y si sólo ve las marcadas para la instancia.
async function alcanceActividades(ctx, proyectos) {
  if (ctx.modo === 'ADM' || ctx.modo === 'EJECUTIVO') return { ids: new Set(proyectos.map(p => clean(p._id))), soloCliente: false };
  if (ctx.modo === 'CLIENTE') return { ids: new Set(await proyectosDeInstanciaProgramacion(ctx)), soloCliente: true };
  return { ids: new Set(proyectos.filter(p => clean(p.responsableUsrId) === ctx.usrId).map(p => clean(p._id))), soloCliente: false };
}

// Actividades y tipos que viajan en el contexto de la app.
async function programacionContexto(ctx, estricto = false, ahora = Date.now()) {
  const vacio = { actividades: [], tiposActividad: [], gestionOpciones: null, puedeProgramar: false, puedeProgramarEnInstancia: false };
  const [c, ev, proyectos] = await Promise.all([
    sysPrgGetContext(prgBase(ctx)),
    sysPrgGetEventos({
      ...prgBase(ctx),
      lecturaCompleta: estricto,
      desde: new Date(ahora - PRG_DIAS_ATRAS * 86400000).toISOString(),
      hasta: new Date(ahora + PRG_DIAS_ADELANTE * 86400000).toISOString()
    }),
    todos(wixData.query(C.PRY).eq('eoId', ctx.eoId),
      estricto ? { ...OPT, consistentRead: true } : OPT)
  ]);

  const contextoValido = c && 'ok' in c && c.ok;
  const eventosValidos = ev && 'ok' in ev && ev.ok;
  if (!contextoValido || !eventosValidos) {
    if (estricto) throw new Error('GCAL_ORIGEN_INCOMPLETO');
    return vacio;
  }
  if (estricto && (!Array.isArray(ev.eventos) || ev.lecturaCompleta !== true)) {
    throw new Error('GCAL_ORIGEN_INCOMPLETO');
  }
  const tipos = new Map((c.tipos || []).map(t => [t.id, t]));
  const autorizados = new Set(c.tiposAutorizados || []);
  const porId = new Map(proyectos.filter(p => p.activo !== false).map(p => [clean(p._id), p]));
  const alcance = await alcanceActividades(ctx, [...porId.values()]);
  const autores = await nombresUsr((ev.eventos || []).map(e => e.creadoPorUsrId));
  const actividades = [];
  for (const e of ev.eventos || []) {
    const g = e.gestionProgramacion;
    const ids = g?.version === 1 ? g.proyectosIds : (upper(e.vinculo?.entidad) === 'PROYECTO' ? [clean(e.vinculo.entidadId)] : []);
    const visibles = ids.filter(id => porId.has(id) && alcance.ids.has(id));
    const pid = visibles[0] || '', p = porId.get(pid) || null;
    if (!g && ids.length && !visibles.length && !e.puedeEditar) continue;
    const propia = clean(e.creadoPorMemberId) === ctx.memberId;
    if (!g && alcance.soloCliente && e.fuente === 'USR' && !e.visibleCliente && !propia && !e.puedeEditar) continue;
    const t = tipos.get(e.tipoId) || {};
    const cumplida = upper(e.cumplimiento?.estado) === 'CUMPLIDO';
    const it = { _id: e.id, fuente: e.fuente, creadoPorMemberId: e.creadoPorMemberId, cumplimientoEstado: e.cumplimiento?.estado };
    const puntual = upper(e.formaTemporal) === 'PUNTO';
    actividades.push({
      id: e.id,
      ...(estricto ? { recurrente: upper(e.formaTemporal) === 'RECURRENCIA', cumplida } : {}),
      titulo: e.titulo,
      tipoActividad: clean(t.etiqueta || t.nombre) || 'Actividad',
      color: clean(t.color),
      // SYS ya expandió la serie: cada fila debe conservar su propia fecha.
      inicio: e.ocurrenciaInicio || (puntual ? e.fecha : e.inicio),
      fin: e.ocurrenciaInicio ? (e.ocurrenciaFin || e.ocurrenciaInicio) : (puntual ? '' : e.fin),
      todoElDia: upper(e.formaTemporal) === 'PERIODO',
      lugar: e.ubicacion,
      descripcion: e.observaciones,
      enlace: e.enlace,
      origen: e.fuente === 'USR' ? 'USUARIO' : 'ADM',
      gestionProgramacion: g ? { ...g, proyectosIds: visibles } : null,
      proyectosIds: visibles,
      vinculosRestringidos: ids.length !== visibles.length,
      proyectos: visibles.map(id => ({ id, folio: clean(porId.get(id).folio), nombre: clean(porId.get(id).nombre) })),
      participantes: (g?.participantesIds || []).map(id => ({ id, nombre: (c.responsables || []).find(u => u.id === id)?.nombre || 'Usuario' })),
      proyectoId: p ? pid : '',
      proyectoFolio: p ? clean(p.folio) : '',
      proyectoNombre: p ? clean(p.nombre) : '',
      estado: cumplida ? 'CUMPLIDA' : 'PROGRAMADA',
      fechaCumplimiento: e.cumplimiento?.fecha || '',
      cumplidaPorNombre: e.cumplimiento?.porNombre || '',
      notaCumplimiento: e.cumplimiento?.nota || '',
      creadoPorId: e.creadoPorUsrId,
      creadoPorNombre: autores[e.creadoPorUsrId] || '',
      visibleCliente: e.visibleCliente === true,
      responsableId: e.responsableId || '',
      responsableNombre: (c.responsables || []).find(u => u.id === e.responsableId)?.nombre || '',
      revision: e.revision, minuta: e.minuta, minutaFecha: e.minutaFecha, minutaPorNombre: e.minutaPorNombre,
      puedeEditar: !cumplida && e.puedeEditar === true,
      puedeEliminar: !cumplida && e.puedeEliminar === true,
      puedeCumplir: !cumplida && e.puedeCumplir === true,
      puedePromover: !cumplida && ctx.modo === 'ADM' && e.fuente === 'USR'
    });
  }
  return {
    actividades,
    gestionOpciones: c.gestionOpciones,
    tiposActividad: (c.tipos || []).map(t => ({ id: t.id, etiqueta: clean(t.etiqueta || t.nombre), color: clean(t.color), autorizado: autorizados.has(t.id) })),
    puedeProgramar: ['ADM', 'OPERACION'].includes(ctx.modo) && c.puedeProgramar === true,
    puedeProgramarEnInstancia: ['ADM', 'CLIENTE'].includes(ctx.modo) && c.puedeProgramar === true
  };
}

// La app manda: fecha local convertida a ISO (inicio), fin opcional y todoElDia.
function temporalDe(d) {
  const inicio = new Date(d.inicio);
  if (Number.isNaN(inicio.getTime())) throw falla('FECHA', 'Indica la fecha de la actividad.');
  if (d.todoElDia === true) return { formaTemporal: 'PERIODO', inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 86400000).toISOString() };
  const fin = clean(d.fin) ? new Date(d.fin) : null;
  if (fin && !Number.isNaN(fin.getTime())) return { formaTemporal: 'INTERVALO', inicio: inicio.toISOString(), fin: fin.toISOString() };
  return { formaTemporal: 'PUNTO', fecha: inicio.toISOString() };
}

async function accionGuardarActividad(ctx, d = {}) {
  vistaDe(ctx, d);
  const actual = clean(d.actividadId) ? await actividadDeEO(ctx, d.actividadId) : null;
  if (actual && esCumplida(actual)) throw falla('ACTIVIDAD_CUMPLIDA', 'La actividad ya está cumplida y no se puede modificar.', 409);
  const ids = Array.isArray(d.proyectosIds) ? [...new Set(d.proyectosIds.map(clean).filter(Boolean))]
    : actual ? proyectosDeActividad(actual) : (clean(d.proyectoId) ? [clean(d.proyectoId)] : []);
  const c = await prg(sysPrgGetContext, ctx);
  const opciones = c.gestionOpciones;
  if (!opciones) throw falla('PROGRAMACION', 'Actualiza el núcleo de Programación.');
  if (actual && proyectosDeActividad(actual).some(id => !opciones.proyectos.some(p => p.id === id))) {
    ids.splice(0, ids.length, ...proyectosDeActividad(actual));
  }
  const visibilidad = d.visibilidad || actual?.gestionProgramacion?.visibilidad || (ids.length ? { porProyecto: true } : { usuariosIds: [ctx.usrId] });
  const gestionProgramacion = { version: 1, proyectosIds: ids, visibilidad,
    participantesIds: Array.isArray(d.participantesIds) ? d.participantesIds : actual?.gestionProgramacion?.participantesIds || [] };
  const evento = /** @type {any} */ ({
    id: actual ? clean(actual._id) : '',
    titulo: texto(d.titulo, 180),
    tipoId: clean(d.tipoId),
    observaciones: texto(d.descripcion, 5000),
    ...temporalDe(d),
    ubicacion: texto(d.lugar, 240),
    enlace: texto(d.enlace, 500),
    visibleCliente: ctx.modo !== 'CLIENTE' && d.visibleCliente === true,
    gestionProgramacion,
    revision: clean(d.revision),
    // Se conserva la configuración temporal y el responsable.
    responsableId: d.responsableId === undefined ? (actual ? refIdDe(actual.responsable) : '') : clean(d.responsableId),
    segmentacion: actual ? { tipo: actual.segmentacionTipo, roles: actual.segmentosRol, grupos: actual.segmentosGrupo, usuarios: actual.segmentosUsr } : { tipo: 'TODOS' },
    vigenciaVisibilidad: actual ? { desde: actual.visibilidadDesde, hasta: actual.visibilidadHasta } : {}
  });
  evento.vinculo = ids.length ? { entidad: 'PROYECTO', entidadId: ids[0] } : { entidad: '', entidadId: '' };
  const r = await prg(sysPrgSaveEvento, ctx, { evento });
  return { mensaje: actual ? 'Actividad actualizada.' : 'Actividad programada.', id: clean(r.evento?.id) };
}

async function accionEliminarActividad(ctx, { actividadId }) {
  const it = await actividadDeEO(ctx, actividadId);
  if (esCumplida(it)) throw falla('ACTIVIDAD_CUMPLIDA', 'La actividad ya está cumplida y no se puede eliminar.', 409);
  await prg(sysPrgDeleteEvento, ctx, { eventoId: clean(it._id) });
  return { mensaje: 'Actividad eliminada.' };
}

async function accionGuardarMinuta(ctx, d = {}) {
  const it = await actividadDeEO(ctx, d.actividadId);
  const r = await prg(sysPrgSaveEvento, ctx, { evento: { id: clean(it._id), operacionGestion: 'MINUTA', minuta: d.minuta, revision: clean(d.revision) } });
  return { mensaje: r.mensaje, id: clean(it._id) };
}
async function accionCumplirActividad(ctx, d = {}) {
  const it = await actividadDeEO(ctx, d.actividadId);
  const r = await prg(sysPrgSaveEvento, ctx, { evento: { id: clean(it._id), operacionGestion: 'CUMPLIR', minuta: d.minuta, revision: clean(d.revision), nota: texto(d.nota, 2000) } });
  return { mensaje: r.mensaje, id: clean(it._id) };
}

async function accionPromoverActividad(ctx, { actividadId }) {
  if (ctx.modo !== 'ADM') throw falla('SOLO_ADM', 'Sólo un administrador puede convertir una actividad en requerida.', 403);
  const it = await actividadDeEO(ctx, actividadId);
  await prg(sysPrgPromoverEvento, ctx, { eventoId: clean(it._id) });
  const pid = proyectoDeActividad(it);
  const p = pid ? await wixData.get(C.PRY, pid, OPT).catch(() => null) : null;
  if (p) await anotar(ctx, p, { actividad: it, nota: `Actividad convertida en requerida: ${clean(it.titulo)}.` });
  return { mensaje: 'La actividad ahora es requerida.' };
}

// Seguimiento conserva cada cambio del modelo. El estado se lee de esos mismos
// registros, de modo que no hay una segunda escritura que pueda quedar pendiente.
export const ESTATUS_PROYECTO = {
  PREVISION: 'Previsión', AUTORIZADO: 'Autorizado', EN_PROCESO: 'En proceso',
  PAUSADO: 'Pausado', CONCLUIDO: 'Concluido', CANCELADO: 'Cancelado'
};
const CAMBIO_ESTATUS = 'PROYECTO_ESTATUS';
const EVENTOS_HITOS = ['HITO_ALTA', 'HITO_EDICION', 'HITO_BAJA', 'HITO_ORDEN', 'HITO_MARCA'];
const EVENTOS_MODELO = [CAMBIO_ESTATUS, ...EVENTOS_HITOS, 'HITO_PERMISO'];
const LECTURA_MODELO = { ...OPT, consistentRead: true };

export function estatusActual(proyecto, estatus = '') {
  return estatus || (proyecto.estatus === 'PREVISION' ? 'PREVISION' : '');
}

function eventosModelo(eoId) {
  return wixData.query(C.SEG).eq('app', APP).eq('eoId', eoId).eq('entidad', 'PROYECTO').eq('activo', true);
}

export async function estatusPorProyecto(eoId) {
  const eventos = await todos(eventosModelo(eoId).eq('tipo', CAMBIO_ESTATUS).ascending('_createdDate', '_id'), LECTURA_MODELO);
  return new Map(eventos.map(e => [clean(e.entidadId), upper(e.estadoNuevo)]));
}

// El compromiso se guarda como fecha de calendario en estadoNuevo para los
// eventos de alta y edición. La marca usa la fecha del registro de Seguimiento.
const SIN_FECHA_HITO = 'SIN_FECHA';
const DIA_HITO_MX = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });
function fechaCompromisoHito(valor) {
  if (valor === '') return '';
  if (typeof valor === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor)) {
    const fecha = new Date(valor + 'T00:00:00Z');
    if (Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor) return valor;
  }
  throw falla('HITO_FECHA', 'Indica una fecha compromiso válida.');
}

export async function modeloProyecto(ctx, proyecto) {
  const eventos = await todos(eventosModelo(ctx.eoId).eq('entidadId', clean(proyecto._id))
    .hasSome('tipo', EVENTOS_MODELO).ascending('_createdDate', '_id'), LECTURA_MODELO);
  return modeloDesdeEventos(proyecto, eventos);
}

export async function hitosPorProyectos(ctx, proyectos) {
  const resultado = [];
  const ids = proyectos.map(p => clean(p._id));
  for (let i = 0; i < ids.length; i += 50) {
    const lote = ids.slice(i, i + 50);
    const eventos = await todos(eventosModelo(ctx.eoId).hasSome('entidadId', lote)
      .hasSome('tipo', EVENTOS_HITOS).ascending('_createdDate', '_id'), LECTURA_MODELO);
    const porProyecto = new Map(lote.map(id => [id, []]));
    for (const evento of eventos) porProyecto.get(clean(evento.entidadId))?.push(evento);
    lote.forEach((id, indice) => {
      resultado.push({ proyectoId: id, hitos: modeloDesdeEventos(proyectos[i + indice], porProyecto.get(id)).hitos });
    });
  }
  return resultado;
}

function modeloDesdeEventos(proyecto, eventos) {
  let estatus = estatusActual(proyecto);
  let permisoResponsable = false;
  const hitos = [];
  for (const e of eventos) {
    const i = hitos.findIndex(h => h.id === e.referenciaId);
    switch (e.tipo) {
      case CAMBIO_ESTATUS: estatus = upper(e.estadoNuevo); break;
      case 'HITO_PERMISO': permisoResponsable = e.estadoNuevo === 'SI'; break;
      case 'HITO_ALTA':
        hitos.push({ id: e._id, nombre: e.referenciaEtiqueta, cumplido: false, fechaCompromiso: e.estadoNuevo === SIN_FECHA_HITO ? '' : clean(e.estadoNuevo), fechaCumplimiento: '' });
        break;
      case 'HITO_EDICION':
        if (i >= 0) {
          hitos[i].nombre = e.referenciaEtiqueta;
          if (e.estadoNuevo) hitos[i].fechaCompromiso = e.estadoNuevo === SIN_FECHA_HITO ? '' : e.estadoNuevo;
        }
        break;
      case 'HITO_BAJA':
        if (i >= 0) hitos.splice(i, 1);
        break;
      case 'HITO_ORDEN': {
        const destino = hitos.findIndex(h => h.id === e.estadoNuevo);
        if (i >= 0 && destino >= 0) {
          const [hito] = hitos.splice(i, 1);
          hitos.splice(destino, 0, hito);
        }
        break;
      }
      case 'HITO_MARCA': {
        const cumplido = e.estadoNuevo === 'CUMPLIDO';
        if (i >= 0 && hitos[i].cumplido !== cumplido) {
          hitos[i].cumplido = cumplido;
          const fecha = new Date(e.fechaRegistro || e._createdDate);
          hitos[i].fechaCumplimiento = cumplido && Number.isFinite(fecha.getTime()) ? DIA_HITO_MX.format(fecha) : '';
        }
        break;
      }
    }
  }
  return { estatus, permisoResponsable, hitos };
}

function puedeMarcarHito(ctx, proyecto, modelo) {
  return ctx.modo === 'ADM' || (ctx.modo === 'OPERACION' && modelo.permisoResponsable && clean(proyecto.responsableUsrId) === ctx.usrId);
}

async function registrarModelo(ctx, proyecto, evento, solicitudId) {
  const id = clean(solicitudId);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw falla('SOLICITUD', 'La operación requiere un identificador válido.');
  const clave = createHash('sha256').update([ctx.eoId, proyecto._id, ctx.usrId, id].join(':')).digest('hex').slice(0, 36);
  const item = {
    _id: clave, app: APP, eoId: ctx.eoId, codigoEO: ctx.codigoEO,
    entidad: 'PROYECTO', entidadId: clean(proyecto._id), folioEntidad: clean(proyecto.folio),
    autorUsrId: ctx.usrId, autorMemberId: ctx.memberId, autorNombre: nombreUsr(ctx.usr),
    autorTipo: 'STAFF', fechaRegistro: new Date(), visibleCliente: false, activo: true,
    ...evento
  };
  try {
    await wixData.insert(C.SEG, item, OPT);
  } catch (error) {
    const previo = await wixData.get(C.SEG, clave, LECTURA_MODELO).catch(() => null);
    if (!previo || previo.tipo !== item.tipo || clean(previo.referenciaId) !== clean(item.referenciaId)
        || clean(previo.estadoNuevo) !== clean(item.estadoNuevo) || clean(previo.referenciaEtiqueta) !== clean(item.referenciaEtiqueta)) throw error;
  }
}

// El panel valida el bloque PROYECTOS y el ámbito de la EO antes de llamar.
export async function gestionCambiarModelo(ctx, proyecto, datos) {
  const { accion, nombre, estatus, hitoId, destinoId, valor, solicitudId, fechaCompromiso } = datos;
  const modelo = await modeloProyecto(ctx, proyecto);
  if (accion === 'HITO_MARCA') {
    if (!puedeMarcarHito(ctx, proyecto, modelo)) throw falla('SIN_PERMISO', 'No tienes permiso para marcar hitos de este proyecto.', 403);
  } else if (ctx.modo !== 'ADM') {
    throw falla('SOLO_ADM', 'Sólo el administrador configura estatus e hitos.', 403);
  }
  const hito = modelo.hitos.find(h => h.id === clean(hitoId));
  const etiqueta = texto(nombre, 160);
  const evento = { tipo: accion, referenciaId: hito?.id || '', referenciaEtiqueta: hito?.nombre || '', estadoAnterior: '', estadoNuevo: '', nota: '' };
  switch (accion) {
    case CAMBIO_ESTATUS:
      if (!Object.prototype.hasOwnProperty.call(ESTATUS_PROYECTO, upper(estatus))) throw falla('ESTATUS', 'Elige un estatus válido.');
      evento.estadoAnterior = modelo.estatus;
      evento.estadoNuevo = upper(estatus);
      evento.nota = `Estatus: ${ESTATUS_PROYECTO[modelo.estatus] || 'Sin asignar'} → ${ESTATUS_PROYECTO[evento.estadoNuevo]}.`;
      break;
    case 'HITO_PERMISO':
      if (typeof valor !== 'boolean') throw falla('PERMISO_HITO', 'Indica si el responsable puede marcar hitos.');
      evento.estadoNuevo = valor ? 'SI' : 'NO';
      evento.nota = valor ? 'Se habilitó el marcaje de hitos al responsable.' : 'Se retiró el permiso de marcar hitos al responsable.';
      break;
    case 'HITO_ALTA':
    case 'HITO_EDICION':
      if (!etiqueta) throw falla('HITO_NOMBRE', 'Escribe el nombre del hito.');
      evento.referenciaEtiqueta = etiqueta;
      evento.nota = accion === 'HITO_ALTA' ? `Hito agregado: ${etiqueta}.` : `Hito editado: ${hito?.nombre || ''} → ${etiqueta}.`;
      if (fechaCompromiso !== undefined) {
        const fecha = fechaCompromisoHito(fechaCompromiso);
        evento.estadoNuevo = fecha || SIN_FECHA_HITO;
        if (fecha !== (hito?.fechaCompromiso || '')) evento.nota += fecha ? ` Fecha compromiso: ${fecha}.` : ' Fecha compromiso retirada.';
      }
      break;
    case 'HITO_BAJA':
      evento.nota = `Hito retirado: ${hito?.nombre || ''}.`;
      break;
    case 'HITO_ORDEN':
      if (hitoId === destinoId || !modelo.hitos.some(h => h.id === destinoId)) throw falla('HITO_ORDEN', 'Elige un hito de destino vigente.');
      evento.estadoNuevo = destinoId;
      evento.nota = `Hito reordenado: ${hito?.nombre || ''}.`;
      break;
    case 'HITO_MARCA':
      if (typeof valor !== 'boolean') throw falla('HITO_VALOR', 'Indica el cumplimiento del hito.');
      evento.estadoAnterior = hito?.cumplido ? 'CUMPLIDO' : 'PENDIENTE';
      evento.estadoNuevo = valor ? 'CUMPLIDO' : 'PENDIENTE';
      evento.nota = `${valor ? 'Hito cumplido' : 'Hito desmarcado'}: ${hito?.nombre || ''}.`;
      break;
    default:
      throw falla('ACCION', 'Acción no válida.');
  }
  if (!['HITO_ALTA', 'HITO_PERMISO', CAMBIO_ESTATUS].includes(accion) && !hito) throw falla('HITO_NO_EXISTE', 'El hito ya no está disponible.', 404);
  await registrarModelo(ctx, proyecto, evento, solicitudId);
  return { mensaje: evento.nota };
}

async function accionMarcarHito(ctx, datos) {
  const p = ctx.modo === 'ADM'
    ? await proyectoVisible(ctx, datos.proyectoId, 'DIRECCION')
    : await proyectoPropio(ctx, datos.proyectoId, LECTURA_MODELO);
  return gestionCambiarModelo(ctx, p, { ...datos, accion: 'HITO_MARCA' });
}

// Reporte de seguimientos: consulta por lote sin abrir expedientes.
async function reporteSeguimientos(ctx, datos = {}) {
  const vista = vistaDe(ctx, datos);
  const f = datos.filtros || {};
  const lista = v => Array.isArray(v) ? [...new Set(v.map(clean).filter(Boolean))] : [];
  const proyectos = new Set(lista(f.proyectos));
  const responsables = new Set(lista(f.responsables));
  const instancias = lista(f.instancias);
  const desde = clean(f.desde), hasta = clean(f.hasta);
  const fechaCorrecta = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  if ((desde && !fechaCorrecta(desde)) || (hasta && !fechaCorrecta(hasta)) || (desde && hasta && desde > hasta)) throw falla('FECHA', 'El periodo no es válido.');
  const opciones = { ...OPT, consistentRead: true };
  const propias = vista === 'INSTANCIA' && ctx.modo !== 'ADM' ? await misInstancias(ctx) : null;
  const alcances=propias?await alcancesInstancia(ctx):null;
  let pq = wixData.query(C.PRY).eq('eoId', ctx.eoId);
  if (vista === 'OPERACION' && ctx.modo !== 'ADM') pq = pq.eq('responsableUsrId', ctx.usrId);
  if (propias) {
    const ids = await proyectosDeInstancia(ctx);
    if (!ids.length) return { grupos: [] };
    pq = pq.hasSome('_id', ids);
  }
  const [cartera, estatus] = await Promise.all([todos(pq, opciones), estatusPorProyecto(ctx.eoId)]);
  const clave = p => { const e = estatusActual(p, estatus.get(clean(p._id))); return e === 'PAUSADO' ? 'DETENIDO' : ['PREVISION','AUTORIZADO','EN_PROCESO','DETENIDO','CONCLUIDO','CANCELADO'].includes(e) ? e : 'SIN_ASIGNAR'; };
  const permitidos = cartera.filter(p => p.activo !== false);
  const idsPermitidos = new Set(permitidos.map(p => clean(p._id)));
  if ([...proyectos].some(id => !idsPermitidos.has(id))) throw falla('PROYECTO_AJENO', 'El proyecto ya no está disponible en esta vista.', 403);
  const elegidos = permitidos.filter(p => (!proyectos.size || proyectos.has(clean(p._id))) && (!responsables.size || (alcances?.get(clean(p._id))!=='REFERENCIADO' && responsables.has(clean(p.responsableUsrId) || 'sin-asignar'))) && (!f.estatus || clave(p) === f.estatus));
  if (!elegidos.length) return { grupos: [] };
  const ids = elegidos.map(p => clean(p._id));
  const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });
  const reqPorProyecto = new Map(), reqPermitidosPorProyecto = new Map();
  if (propias && propias.length) {
    for (const r of await todos(wixData.query(C.PRQ).eq('eoId', ctx.eoId).eq('activo', true), opciones)) {
      const pid = clean(r.proyectoId);
      if(!ids.includes(pid)) continue;
      if (!reqPorProyecto.has(pid)) reqPorProyecto.set(pid, new Set());
      if(propias.includes(clean(r.instanciaId))) reqPorProyecto.get(pid).add(clean(r._id));
      if(!reqPermitidosPorProyecto.has(pid)) reqPermitidosPorProyecto.set(pid,new Set());
      if(reqVisibleEnAlcance(r,new Set(propias),alcances.get(pid))) reqPermitidosPorProyecto.get(pid).add(clean(r._id));
    }
  }
  const insPropias = new Set(propias || []);
  const grupos = new Map();
  // Lotes acotados para evitar listas de IDs excesivas. El margen UTC cubre cambios históricos de horario; se verifica el día local exacto.
  for (let i = 0; i < ids.length; i += 100) {
    let q = wixData.query(C.SEG).eq('app', APP).eq('eoId', ctx.eoId).eq('entidad', 'PROYECTO').hasSome('tipo', ['ANOTACION', 'ACTIVIDAD_CUMPLIDA']).hasSome('entidadId', ids.slice(i, i + 100));
    const visibles=(await todos(q,opciones)).filter(s=>s.activo!==false && (!propias||segVisibleEnAlcance(ctx,s,reqPorProyecto.get(clean(s.entidadId))||new Set(),insPropias,reqPermitidosPorProyecto.get(clean(s.entidadId))||new Set(),alcances.get(clean(s.entidadId)))));
    const hilos=metadatosHilos(visibles);
    for (const s of visibles) {
      if(instancias.length && !idsUnicos(s.instanciasIds).some(id=>instancias.includes(id))) continue;
      if (f.bandera && banderaSeguimiento(s) !== f.bandera) continue;
      if (desde || hasta) {
        const d = new Date(s.fechaRegistro || '');
        if (!Number.isFinite(d.getTime())) continue;
        const local = dia.format(d);
        if ((desde && local < desde) || (hasta && local > hasta)) continue;
      }
      const nota = clean(s.nota), referenciaAutorizada=!propias||!s.referenciaId||reqPermitidosPorProyecto.get(clean(s.entidadId))?.has(clean(s.referenciaId)), ref = referenciaAutorizada?clean(s.referenciaEtiqueta):'';
      if (s.tipo === 'ACTIVIDAD_CUMPLIDA' ? (!nota || nota === `Actividad cumplida: ${clean(s.actividadEtiqueta)}.`) : ((ref && nota.startsWith(`${ref}: se actualizó `)) || /^(?:Valor del proyecto: .* → |Fecha compromiso del expediente: .* → |Instancias otorgantes: (?:se agrega |se retira |aportación de )|Responsable reasignado de .* a |Requerimiento quitado de la parrilla: |Requerimiento extraordinario agregado por el responsable: |Actividad convertida en requerida: )/.test(nota))) continue;
      const pid = clean(s.entidadId);
      if (!grupos.has(pid)) grupos.set(pid, []);
      grupos.get(pid).push({ id: clean(s._id), ...datosHilo(s,hilos), visibilidadSeg:visibilidadSegDe(s), tipo: upper(s.tipo), nota, requiereCumplimiento: s.requiereCumplimiento === true, fechaCompromisoSeguimiento: s.requiereCumplimiento === true ? clean(s.fechaCompromisoSeguimiento) : '', fechaCumplimiento: s.fechaCumplimiento || null, referenciaEtiqueta: ref, actividadEtiqueta: alcances?.get(pid)==='REFERENCIADO'?'':clean(s.actividadEtiqueta), instanciasIds: Array.isArray(s.instanciasIds) ? s.instanciasIds.map(clean).filter(Boolean) : [], bandera: banderaSeguimiento(s), autorNombre: clean(s.autorNombre), autorTipo: upper(s.autorTipo), registradoEnNombreDe: clean(s.registradoEnNombreDe), fechaRegistro: s.fechaRegistro || null });
    }
  }
  const nombres = await nombresUsr(elegidos.filter(p => grupos.has(clean(p._id))).map(p => p.responsableUsrId));
  return { grupos: elegidos.filter(p => grupos.has(clean(p._id))).map(p => ({ proyecto: { id: clean(p._id), folio: clean(p.folio), nombre: clean(p.nombre), alcanceConsulta:alcances?.get(clean(p._id))||'VINCULADO', responsableUsrId: alcances?.get(clean(p._id))==='REFERENCIADO'?'':clean(p.responsableUsrId), responsableNombre: alcances?.get(clean(p._id))==='REFERENCIADO'?'':vista === 'OPERACION' && ctx.modo !== 'ADM' ? nombreUsr(ctx.usr) : nombres[clean(p.responsableUsrId)] || '', estatus: estatusActual(p, estatus.get(clean(p._id))) }, seguimiento: grupos.get(clean(p._id)) })) };
}

// Puente interno para Panel: ctx ya validado por gestionAdmin.web, nunca viene del cliente.
export async function gestionSegDesdePanel(ctx, accion, datos){
  const c={...ctx,modo:'ADM',usrId:clean(ctx.usr?._id)};
  if(!c.usrId || !c.memberId || !c.eoId) throw falla('SEG_PERMISO','Sesión administrativa inválida.',403);
  const input={...datos,vista:'DIRECCION'};
  if(accion==='ANOTAR') return accionAnotar(c,input);
  if(accion==='CUMPLIR') return accionCumplirSeguimiento(c,input);
  if(accion==='BANDERA') return accionSegRelevancia(c,input);
  if(accion==='REVISAR_VISIBILIDAD'){
    const p=await proyectoVisible(c,input.proyectoId,'DIRECCION');
    const r=await wixData.get(C.SEG,clean(input.seguimientoId),{...OPT,consistentRead:true}).catch(()=>null);
    if(!r || r.app!==APP || clean(r.eoId)!==c.eoId || clean(r.entidadId)!==clean(p._id) || r.entidad!=='PROYECTO'||r.activo===false)throw falla('SEG_NO_EXISTE','El seguimiento no pertenece al proyecto.',404);
    if(typeof input.restringirConsulta!=='boolean')throw falla('SEG_VIS','Define la consulta expresamente.');
    const ids=await validarRefsInstancias(c,input.instanciasIds||[]);
    if(input.restringirConsulta&&!ids.length)throw falla('SEG_VIS','Selecciona las instancias autorizadas.');
    await wixData.update(C.SEG,{...r,visibilidadSeg:input.restringirConsulta?'RESTRINGIDA':'GENERAL',instanciasIds:ids,
      revisionVisibilidadFecha:new Date(),revisionVisibilidadUsrId:c.usrId},OPT);
    return {mensaje:'Consulta del seguimiento actualizada.'};
  }
  throw falla('ACCION','Acción no reconocida.');
}
export function gestionMapSeguimientosPanel(hist,adjuntos=[]){
  const activos=hist.filter(s=>s.activo!==false && s.app===APP);
  const hilos=metadatosHilos(activos);
  return activos.map(s=>({...datosHilo(s,hilos),esSegOperativo:esSegOperativo(s),id:clean(s._id),archivos:adjuntos.filter(a=>clean(a.entidadId)===clean(s._id)).sort((a,b)=>Number(a.version)-Number(b.version)).map(mapAdjuntoSeg),puedeAdjuntar:s.tipo==='ANOTACION'&&esSegOperativo(s)&&!s.fechaCumplimiento,tipo:upper(s.tipo),nota:clean(s.nota),autorNombre:clean(s.autorNombre),
    autorTipo:upper(s.autorTipo),referenciaId:clean(s.referenciaId),referenciaEtiqueta:clean(s.referenciaEtiqueta),actividadId:clean(s.actividadId),
    actividadEtiqueta:clean(s.actividadEtiqueta),estadoAnterior:upper(s.estadoAnterior),estadoNuevo:upper(s.estadoNuevo),fechaRegistro:s.fechaRegistro||null,
    instanciasIds:idsUnicos(s.instanciasIds),visibilidadSeg:visibilidadSegDe(s),visibleCliente:s.visibleCliente===true,
    requiereCumplimiento:s.requiereCumplimiento===true,fechaCompromisoSeguimiento:clean(s.fechaCompromisoSeguimiento),
    fechaCumplimiento:s.fechaCumplimiento||null,bandera:banderaSeguimiento(s),puedeActualizar:!s.fechaCumplimiento,
    legadoRestringido:s.alcancePorInstancias===true,legadoVisible:s.visibleCliente===true}));
}

const ACCIONES = {
  SEG_REPORTE: reporteSeguimientos,
  HITO_MARCA: accionMarcarHito,
  PROYECTOS: listarProyectos,
  PROYECTO: detalleProyecto,
  ANOTAR: accionAnotar,
  SEG_GUARDAR: (ctx, datos) => accionAnotar(ctx, datos, true),
  SEG_CUMPLIR: accionCumplirSeguimiento,
  SEG_RELEVANCIA: accionSegRelevancia,
  REQ_ESTADO: accionEstadoReq,
  REQ_ESPERA_DOC: accionEsperaDocumento,
  REQ_NUEVO: accionNuevoRequerimiento,
  REQ_EDITAR: accionEditarReq,
  CARGA_PREPARAR: accionPrepararCarga,
  CARGA_CONFIRMAR: accionConfirmarCarga,
  SEG_CARGA_PREPARAR: accionPrepararCargaSeg,
  SEG_CARGA_CONFIRMAR: accionConfirmarCargaSeg,
  ACT_GUARDAR: accionGuardarActividad,
  MIN_DOC_LISTAR: accionListarMinuta,
  MIN_CARGA_PREPARAR: accionPrepararCargaMinuta,
  MIN_CARGA_CONFIRMAR: accionConfirmarCargaMinuta,
  ACT_MINUTA: accionGuardarMinuta,
  ACT_ELIMINAR: accionEliminarActividad,
  ACT_CUMPLIR: accionCumplirActividad,
  ACT_PROMOVER: accionPromoverActividad
};

async function iniciarGoogleCalendarGestion(ctx) {
  const identidad = {
    app: APP,
    eoId: ctx.eoId,
    usrId: ctx.usrId,
    memberId: ctx.memberId
  };

  const conexion = await gestionGcalLeerConexion(identidad);

  if (gestionGcalEstaConectado(conexion)) {
    return { conectado: true };
  }

  if (conexion && conexion.estado !== 'DESCONECTADO') {
    throw falla(
      'GCAL_CONEXION_EXISTENTE',
      'La conexión de Google Calendar requiere revisión.',
      409
    );
  }

  try {
    const { value } = await gestionGcalElevate(gestionGcalSecrets.getSecretValue)(
      'GESTION_GCAL_OAUTH_CONFIG'
    );
    const { clientId, clientSecret, tokenKeyHex } = JSON.parse(value);

    if (typeof tokenKeyHex !== 'string' || !/^[a-f\d]{64}$/i.test(tokenKeyHex)) {
      throw new Error('GCAL_CLAVE');
    }

    const oauth = crearGoogleCalendarOAuth({
      clientId,
      clientSecret,
      redirectUri: 'https://www.scad.mx/_functions/gestionGoogleCalendarCallback',
      fetchGoogle: gestionGcalFetch,
      estados: {
        guardar: (hash, registro) => wixData.insert('SCaD_GCalOAuthEstados', {
          _id: 's-' + hash,
                    identidad: {
            ...registro.identidad,
            generacion: conexion?.generacion || ''
          },
          verifier: registro.verifier,
          expiraEn: registro.expiraEn
        }, { suppressAuth: true })
      }
    });

    return await oauth.iniciar(identidad);
  } catch {
    throw falla('GCAL_INICIO', 'No se pudo iniciar la autorización de Google Calendar.', 503);
  }
}

async function gcalEnviarActividadPiloto(ctx, datos) {
  const actividadId = clean(datos?.actividadId);
  const ocurrencia = Date.parse(clean(datos?.inicio));

  if (!actividadId || !Number.isFinite(ocurrencia)) {
    throw falla(
      'GCAL_ACTIVIDAD',
      'Elige una actividad con horario para enviar a Google Calendar.'
    );
  }

  try {
    return await enviarActividadPilotoGoogle({
      identidad: {
        app: APP,
        eoId: ctx.eoId,
        usrId: ctx.usrId,
        memberId: ctx.memberId
      },
      nombreCalendario: 'GESTIÓN · ' +
        (clean(ctx.eo.nombreVisible || ctx.eo.nombre) || ctx.codigoEO),
      leerActividad: async () => {
        const { actividades } = await programacionContexto(ctx, true);
        const actividad = actividades.find(item =>
          clean(item.id) === actividadId && Date.parse(item.inicio || '') === ocurrencia
        );
        if (!actividad || actividad.todoElDia || actividad.cumplida) {
          throw new Error('GCAL_ACTIVIDAD_NO_DISPONIBLE');
        }
        return gcalProyectarActividad(actividad);
      }
    });
  } catch (error) {
    const mensaje = String(error?.message || '');
    const codigo = /^GCAL_[A-Z_0-9]{1,60}$/.test(mensaje)
      ? mensaje
      : 'GCAL_PILOTO_ERROR';

    const mensajes = {
      GCAL_SIN_CONEXION: 'Conecta Google Calendar primero.',
      GCAL_ACTIVIDAD_NO_DISPONIBLE: 'La actividad debe estar visible, pendiente y tener horario.',
      GCAL_HORARIO_INVALIDO: 'La actividad tiene un horario inválido.',
      GCAL_CALENDARIO_PENDIENTE: 'La creación del calendario requiere revisión antes de reintentar.',
      GCAL_CONEXION_OCUPADA: 'Ya hay una operación de Google Calendar en curso. Intenta de nuevo.'
    };

    throw falla(
      codigo,
      (mensajes[codigo] || 'No se pudo enviar la actividad a Google Calendar.') +
        ' (' + codigo + ')',
      409
    );
  }
}

function gcalProyectarActividad(actividad) {
  const inicio = Date.parse(actividad.inicio || '');
  const fin = actividad.fin ? Date.parse(actividad.fin) : inicio;
  const id = clean(actividad.id);
  if (!id || !Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio) {
    throw new Error('GCAL_HORARIO_INVALIDO');
  }
  return {
    id,
    titulo: clean(actividad.titulo) || 'Actividad de GESTIÓN',
    inicio: new Date(inicio).toISOString(),
    fin: fin > inicio ? new Date(fin).toISOString() : '',
    recurrente: actividad.recurrente === true,
    cumplida: actividad.cumplida === true
  };
}

function gcalParametrosContexto(ctx) {
  return {
    nombreCalendario: 'GESTIÓN · ' + (clean(ctx.eo.nombreVisible || ctx.eo.nombre) || ctx.codigoEO),
    leerActividades: async ahora => {
      const contexto = { ...ctx, _instancias: null, _pryInstancia: null };
      const { actividades } = await programacionContexto(contexto, true, ahora);
      return {
        hasta: ahora + PRG_DIAS_ADELANTE * 86400000,
        actividades: actividades.filter(a => !a.todoElDia).map(gcalProyectarActividad)
      };
    }
  };
}

function gcalConciliarContexto(ctx) {
  return enviarLotePilotoGoogle({
    identidad: { app: APP, eoId: ctx.eoId, usrId: ctx.usrId, memberId: ctx.memberId },
    ...gcalParametrosContexto(ctx)
  });
}

export async function gestionGoogleCalendarJob() {
  return procesarGoogleCalendarGestion(async conexion => {
    const eo = await wixData.get(C.EO, conexion.eoId, { ...OPT, consistentRead: true });
    if (!eo || eo.activo !== true || upper(eo.app) !== APP) {
      throw new Error('GCAL_EO_INACTIVA');
    }
    const ctx = await identidad(conexion.memberId, clean(eo.codigoContexto));
    if (ctx.eoId !== conexion.eoId || ctx.usrId !== conexion.usrId) {
      throw new Error('GCAL_IDENTIDAD_INVALIDA');
    }
    return gcalParametrosContexto(ctx);
  });
}

// POST gestionApi  { accion, datos }
export async function gestionApi(request) {
  try {
    const a = await autenticar(request);
    if (!a.ok) return a.response;
    const { ctx } = a;
    const body = await leerCuerpo(request);
    const accion = upper(body.accion);
        if (accion === 'GCAL_CONECTAR') {
      return json(request, 200, {
        ok: true,
        ...(await iniciarGoogleCalendarGestion(ctx))
      });
    }

    if (accion === 'GCAL_ESTADO' || accion === 'GCAL_DESCONECTAR') {
      const identidad = {
        app: APP,
        eoId: ctx.eoId,
        usrId: ctx.usrId,
        memberId: ctx.memberId
      };

      if (accion === 'GCAL_DESCONECTAR') {
        await gestionGcalDesconectarConexion(identidad);
        return json(request, 200, { ok: true, conectado: false });
      }

      const conexion = await gestionGcalLeerConexion(identidad);
      return json(request, 200, {
        ok: true,
        conectado: gestionGcalEstaConectado(conexion)
      });
    }

    if (accion === 'GCAL_ENVIAR_PILOTO') {
      const resultado = await gcalEnviarActividadPiloto(ctx, body.datos);
      return json(request, 200, { ok: true, ...resultado });
    }

    if (accion === 'GCAL_SINCRONIZAR') {
      try {
        return json(request, 200, { ok: true, ...(await gcalConciliarContexto(ctx)) });
      } catch (error) {
        const mensaje = String(error?.message || '');
        const codigo = /^GCAL_[A-Z_0-9]{1,60}$/.test(mensaje) ? mensaje : 'GCAL_LOTE_ERROR';
        throw falla(codigo, 'No se pudo completar la carga de Google Calendar (' + codigo + ').', 409);
      }
    }

    const fn = ACCIONES[accion];
    if (!fn) throw falla('ACCION', 'Acción no reconocida.');
    // Las demás escrituras conservan el permiso de Operación o administración.
    if (!ACCIONES_POR_VISTA.includes(accion)) puedeOperar(ctx);
    const datos = (body.datos && typeof body.datos === 'object') ? body.datos : {};
    const r = await fn(ctx, datos);
    return json(request, 200, { ok: true, ...r });
  } catch (error) {
    return respuestaError(request, error);
  }
}

// POST gestionArchivo  { archivoId } → contenido (la app lo muestra o descarga)
export async function gestionArchivo(request) {
  try {
    const a = await autenticar(request);
    if (!a.ok) return a.response;
    const { ctx } = a;
    const body = await leerCuerpo(request);
    const vista = vistaDe(ctx, body);
    const arc = clean(body.archivoId) ? await wixData.get(C.ARC, clean(body.archivoId), OPT) : null;
    if (!arc || clean(arc.eoId) !== ctx.eoId || arc.activo === false || !['PROYECTO_REQUERIMIENTO','SEGUIMIENTO','MINUTA'].includes(clean(arc.entidad))) {
      throw falla('ARCHIVO', 'El archivo no existe.', 404);
    }
    if(arc.entidad==='MINUTA'){
      if(arc.app!==APP)throw falla('ARCHIVO','El archivo no existe.',404);
      await minutaDocumento(ctx,arc.entidadId,false);
    }else if(arc.entidad==='SEGUIMIENTO'){
      if(arc.app!==APP)throw falla('ARCHIVO','El archivo no existe.',404);
      await seguimientoDocumento(ctx,arc.proyectoId,arc.entidadId,vista,false);
    }else{
    const req = await wixData.get(C.PRQ, clean(arc.entidadId), OPT);
    if (!req || clean(req.eoId) !== ctx.eoId || req.activo===false) throw falla('ARCHIVO', 'El archivo no existe.', 404);
    await proyectoVisible(ctx, req.proyectoId, vista);
    if (vista === 'INSTANCIA' && ctx.modo !== 'ADM' && !(await misInstancias(ctx)).includes(clean(req.instanciaId))) {
      throw falla('ARCHIVO', 'El archivo no corresponde a tu instancia.', 403);
    }
    }
    // La autorización anterior se comprueba en cada bloque, sin enlaces públicos ni tokens de Drive en el cliente.
    if (body.soloInfo === true || body.inicio !== undefined) {
      const info = await sysDriveInfoArchivo(ctx.eoId, arc.driveFileId);
      const total = Number(info.size);
      if (!Number.isSafeInteger(total) || total <= 0) throw falla('ARCHIVO', 'El archivo no tiene contenido descargable.', 422);
      if (info.capabilities?.canDownload === false) throw falla('ARCHIVO', 'La cuenta de la EO no permite descargar este archivo.', 403);
      const revision = clean(info.version) || clean(info.md5Checksum);
      if (body.soloInfo === true) return json(request, 200, {
        ok: true, nombre: clean(info.name) || clean(arc.nombre) || 'documento',
        mimeType: clean(info.mimeType) || 'application/octet-stream', tamano: total, revision, bloqueBytes: MAX_BLOQUE_BYTES
      });
      if (!revision || clean(body.revision) !== revision) throw falla('ARCHIVO_CAMBIO', 'El documento cambió. Vuelve a abrirlo.', 409);
      const inicio = body.inicio, longitud = body.longitud;
      if (!Number.isSafeInteger(inicio) || inicio < 0 || inicio >= total || !Number.isSafeInteger(longitud) || longitud < 1 || longitud > MAX_BLOQUE_BYTES) {
        throw falla('ARCHIVO_RANGO', 'El tramo solicitado no es válido.', 416);
      }
      const contenido = await sysDriveLeerBloque(ctx.eoId, arc.driveFileId, inicio, longitud, total);
      return response({ status: 200, headers: {
        ...cabeceras(request), 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
        'X-Archivo-Inicio': String(inicio), 'X-Archivo-Total': String(total)
      }, body: contenido });
    }
    if ((Number(arc.tamano) || 0) > MAX_LECTURA_BYTES) {
      throw falla('ARCHIVO_GRANDE', `El archivo supera ${MAX_LECTURA_BYTES / 1048576} MB y no se puede abrir en la app. Consúltalo en el Drive de la EO.`, 413);
    }
    const f = /** @type {any} */ (await sysDriveLeerArchivo(ctx.eoId, arc.driveFileId));
    const nombre = clean(f.nombre) || 'documento';
    return response({
      status: 200,
      headers: {
        ...cabeceras(request),
        'Content-Type': clean(f.mimeType) || 'application/octet-stream',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(nombre)}`,
        'X-Archivo-Nombre': encodeURIComponent(nombre)
      },
      body: f.contenido
    });
  } catch (error) {
    return respuestaError(request, error);
  }
}


