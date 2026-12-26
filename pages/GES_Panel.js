// =====================================================
// GESTION_Panel — Página Velo
// Página: /panel-gestion
// Elementos: #seccPanel  ·  #htmlPanel (HTML)
//            #seccProgramacion  ·  #htmlProgramacion (HTML "SCaD · Programación" de SYS)
//            #seccAcceso  ·  #htmlAcceso (HTML "SCaD · Gestión de acceso" de SYS)
//            #seccUsuarios  ·  #htmlUsuarios (HTML "SCaD · Gestión de usuarios" de SYS)
// Versión: v0.8.0 (consulta por proyecto, referencias e hilos SEG)
// v0.5.0: sin plantillas. La parrilla de cada proyecto se edita con RENGLON_AGREGAR,
//         RENGLON_EDITAR y RENGLON_QUITAR. Esas acciones no cierran el diálogo del
//         proyecto: envían AVISO y refrescan el detalle (DETAIL). CAMBIAR_MODELO ya no
//         recibe plantillaId.
// v0.4.1: registro de la EO en la primera entrada tras la compra (como LOTERÍA):
//         gestionRegistro (contexto · registrar). Sin EO y con plan vigente, muestra
//         el formulario de registro en lugar del error de autorización.
// v0.4.0: bloque Usuarios abre las pantallas SYS (alcance USUARIOS), conectadas con
//         public/sysAccesoPanel (app GESTION): forma de registro (Registro directo,
//         Plan, Código, Libre), registro directo / pre-alta, códigos, y estado de
//         cada usuario (Activo · Plan · Código · roles). Secciones opcionales: si
//         aún no están en la página, el resto del panel funciona igual.
// v0.3.0: pestaña Programación (alcance CONFIGURACION) → muestra #seccProgramacion,
//         conectada con public/sysProgramacionPanel (app GESTION). Tipos de
//         actividad, autorización por rol, capas, listas y eventos de la EO.
// v0.2.2: resultado por instancia otorgante (SET_RESULT).
// v0.2.0: tres bloques con alcance por ADM; bloque Proyectos (crear,
//         responsable, validar momentos, detalle).
// =====================================================
// Panel ADM EO de SCaD Gestión. Mismo patrón del Panel NEXUS:
//   - La sesión Wix y SYS (sysResolveEOAdminContext) autorizan.
//   - ?scadEO=<codigoEO> (desde Panel SYS) sólo acota la EO; no autoriza.
//   - ?googleDrive=ok|error|cancelado llega de regreso de Google.
//
// HTML -> Velo (source SCAD_GESTION_PANEL_HTML):
//   INIT · REFRESH · SAVE_ROLES · ASSIGN_ROLES · SAVE_SCOPE · PREALTA
//   SET_USER_ACTIVE · LOAD_SEED · SAVE_CATALOG · SAVE_INSTANCE · SAVE_REQ
//   SET_ACTIVE · DRIVE_CONNECT · DRIVE_DISCONNECT
//   CREATE_PROJECT · EDIT_PROJECT · ASSIGN_RESP · CAMBIAR_MODELO · PROJECT_DETAIL · SET_RESULT
//   RENGLON_AGREGAR · RENGLON_EDITAR · RENGLON_QUITAR   (v0.5.0: parrilla del proyecto)
//   OPEN_PROGRAMACION · OPEN_ACCESO · OPEN_USUARIOS
//   REGISTRO_CONTEXTO · REGISTRO_ENVIAR   (v0.4.1: alta de la EO)
// Velo -> HTML (source SCAD_GESTION_PANEL_VELO):
//   STATE · DETAIL · DONE · AVISO · ERROR · BUSY
//   REGISTRO_ESTADO   (v0.4.1: { registro: { disponible, nivel, plan } })
// =====================================================
// =====================================================

import { currentMember, authentication } from 'wix-members-frontend';
import wixLocationFrontend from 'wix-location';
import { sysResolveEOAdminContext } from 'backend/sys.web';
import {
  gestionAdminEstado,
  gestionAdminGuardarModosRol,
  gestionAdminAsignarRoles,
  gestionAdminGuardarCatalogo,
  gestionAdminCargarCatalogoInicial,
  gestionAdminGuardarInstancia,
  gestionAdminGuardarRequerimiento,
  gestionAdminVincularCarpetaProyecto, gestionAdminDrivePicker,
  gestionAdminCargarDocumento,
  gestionAdminEliminarRequerimiento,
  gestionAdminActivar,
  gestionAdminGuardarAlcance,
  gestionAdminPrealtaUsuario,
  gestionAdminActivarUsuario,
  gestionAdminCrearProyecto,
  gestionAdminEditarProyecto,
  gestionAdminAsignarResponsable,
  gestionAdminCambiarModelo,
  gestionAdminDetalleProyecto,
  gestionAdminReporteHitos,
  gestionAdminResultadoOtorgante,
  gestionAdminRenglonAgregar,
  gestionAdminRenglonEditar,
  gestionAdminRenglonQuitar,
  gestionAdminSeguimiento, gestionAdminDriveProgramacion
} from 'backend/gestionAdmin.web';
import {
  sysGoogleDriveEstado,
  sysGoogleDrivePickerConfig,
  sysGoogleDriveConectar,
  sysGoogleDriveDesconectar
} from 'backend/sysGoogleDrive.web';
import { sysProgramacionConectarPanel } from 'public/sysProgramacionPanel';
import { sysAccesoConectarPanel, sysUsuariosConectarPanel } from 'public/sysAccesoPanel';
import { gestionRegistro } from 'backend/gestionRegistro.web';

const VERSION = 'GESTION_PANEL_VELO_v0.8.3';
const APP = 'GESTION';
const HTML_ID = '#htmlPanel';
const SOURCE_HTML = 'SCAD_GESTION_PANEL_HTML';
const SOURCE_VELO = 'SCAD_GESTION_PANEL_VELO';
const PANEL_URL = 'https://www.scad.mx/panel-gestion';
const APP_URL = 'https://gestion.scad.mx/';
const SYS_LOGOUT = 'https://www.scad.mx/sys-autenticacion';
const SECC_PANEL = '#seccPanel';
const SECC_PRG = '#seccProgramacion';
const HTML_PRG = '#htmlProgramacion';
const SECC_ACC = '#seccAcceso';
const HTML_ACC = '#htmlAcceso';
const SECC_USR = '#seccUsuarios';
const HTML_USR = '#htmlUsuarios';
// Secciones SYS que se muestran en lugar del panel (sólo una a la vez).
const SECCIONES_SYS = [SECC_PRG, SECC_ACC, SECC_USR];

let session = { ready: false, codigoEO: '', esPrincipal: false, bloques: [], alcance: false };
/** @type {{ recargar: () => any } | null} */
let programacion = null;
/** @type {{ recargar: () => any } | null} */
let acceso = null;
/** @type {{ recargar: () => any } | null} */
let usuariosSys = null;
let avisoDrive = '';

$w.onReady(async function () {
  console.log(VERSION);
  avisoDrive = leerAvisoDrive();
  $w(HTML_ID).onMessage(onMensaje);
  conectarProgramacion();
  conectarUsuariosSys();
  conectarPoliticaAcceso();
});

// ── Programación (pantalla SYS compartida) ───────────────────
function conectarProgramacion() {
  try {
    /** @type {any} */ ($w(SECC_PRG)).collapse();
    programacion = sysProgramacionConectarPanel({
      html: $w(HTML_PRG),
      app: APP,
      etiqueta: 'GESTION_Panel',
      contexto: async () => {
        await asegurarAlcance();
        if (!puedeProgramacion()) throw new Error('Tu alcance no incluye Programación (bloque Configuración).');
        return { codigoEO: session.codigoEO };
      },
      alInicio: mostrarPanel
    });
    $w(HTML_PRG).onMessage(onShellProgramacion);
  } catch (error) {
    // La página aún no tiene la sección de Programación: el resto del panel funciona igual.
    programacion = null;
    console.warn(VERSION, 'Programación no disponible en la página', error);
  }
}
function puedeProgramacion() {
  return session.esPrincipal === true || (session.bloques || []).includes('CONFIGURACION');
}
async function mostrarProgramacion() {
  if (!programacion) throw new Error('La sección de Programación aún no está en esta página.');
  if (!puedeProgramacion()) throw new Error('Tu alcance no incluye Programación (bloque Configuración).');
  await colapsarSys();
  await /** @type {any} */ ($w(SECC_PANEL)).collapse();
  await /** @type {any} */ ($w(SECC_PRG)).expand();
  programacion.recargar();
}

async function onShellProgramacion(event) {
  const m = event?.data || {};
  if (m.source !== 'SCAD_GESTION_SHELL') return;
  try {
    await asegurarAlcance();
    if (!puedeProgramacion()) throw new Error('Tu alcance no incluye Programación.');
    if(m.type==='DRIVE_PRG_RPC'){
      const p=m.payload||{};let r;
      try{
        r=p.accion==='PICKER'?await gestionAdminDrivePicker({codigoEO:session.codigoEO,bloque:'CONFIGURACION'}):await gestionAdminDriveProgramacion({codigoEO:session.codigoEO,accion:p.accion,datos:p.datos||{},origen:p.origen||''});
      }catch(error){r={ok:false,mensaje:error?.message||'Operación no disponible.'};}
      $w(HTML_PRG).postMessage({source:'SCAD_GESTION_SHELL_VELO',type:'DRIVE_PRG_RESULT',payload:{requestId:p.requestId,resultado:r}});
      return;
    }
    const opciones = [
      { id: 'inicio', nombre: 'Inicio', permiso: '' },
      { id: 'usuarios', nombre: 'Usuarios y roles', permiso: 'USUARIOS' },
      { id: 'proyectos', nombre: 'Proyectos', permiso: 'PROYECTOS' },
      { id: 'config', nombre: 'Configuración', permiso: 'CONFIGURACION' },
      { id: 'programacion', nombre: 'Programación', permiso: 'CONFIGURACION' }
    ].filter(t => !t.permiso || session.esPrincipal || (session.bloques || []).includes(t.permiso));
    if (m.type === 'INIT') {
      $w(HTML_PRG).postMessage({ source: 'SCAD_GESTION_SHELL_VELO', type: 'CONTEXT', payload: { tabs: opciones.map(t => ({ id: t.id, nombre: t.nombre })) } });
      return;
    }
    if (m.type === 'IR_APP' || m.type === 'CERRAR_SESION') {
      await onMensaje({ data: { source: SOURCE_HTML, type: m.type } });
      return;
    }
    if (m.type === 'NAVIGATE') {
      const destino = opciones.find(t => t.id === m.payload?.bloque);
      if (!destino || destino.id === 'programacion') return;
      await mostrarPanel();
      post('NAV_BLOQUE', { bloque: destino.id });
    }
  } catch (error) {
    console.error(VERSION, 'navegación Programación', error);
  }
}

async function mostrarPanel() {
  await colapsarSys();
  await /** @type {any} */ ($w(SECC_PANEL)).expand();
}
async function colapsarSys() {
  for (const id of SECCIONES_SYS) {
    try { await /** @type {any} */ ($w(id)).collapse(); } catch (_) { /* sección aún no agregada */ }
  }
}
async function volverAlPanel() {
  await mostrarPanel();
  post('NAV_BLOQUE', { bloque: 'inicio' });
  try { await enviarEstado(''); } catch (error) { console.warn(VERSION, 'refrescar panel', error); }
}

// ── Usuarios: Gestión de acceso y Gestión de usuarios (pantallas SYS compartidas) ──
function conectarUsuariosSys() {
  const contexto = async () => {
    await asegurarAlcance();
    if (!puedeUsuarios()) throw new Error('Tu alcance no incluye el bloque Usuarios.');
    return { codigoEO: session.codigoEO };
  };
  try {
    /** @type {any} */ ($w(SECC_ACC)).collapse();
    acceso = sysAccesoConectarPanel({ html: /** @type {any} */ (accessProxy()), app: APP, etiqueta: 'GESTION_Panel', contexto, alInicio: () => postUsers('CLOSE_ACCESS') });
  } catch (error) {
    acceso = null;
    console.warn(VERSION, 'Gestión de acceso no disponible en la página', error);
  }
  try {
    /** @type {any} */ ($w(SECC_USR)).collapse();
    usuariosSys = sysUsuariosConectarPanel({ html: /** @type {any} */ (usersTransport()), app: APP, etiqueta: 'GESTION_Panel', contexto, alInicio: volverAlPanel });
    usersTransport().onMessage(onUsersUI);
  } catch (error) {
    usuariosSys = null;
    console.warn(VERSION, 'Gestión de usuarios no disponible en la página', error);
  }
}
function puedeUsuarios() {
  return session.esPrincipal === true || (session.bloques || []).includes('USUARIOS');
}
/** @param {'ACCESO'|'USUARIOS'} cual */
async function mostrarUsuariosSys(cual) {
  const pantalla = cual === 'ACCESO' ? acceso : usuariosSys;
  const seccion = cual === 'ACCESO' ? SECC_ACC : SECC_USR;
  if (!pantalla) throw new Error(`La sección ${cual === 'ACCESO' ? 'Gestión de acceso' : 'Gestión de usuarios'} aún no está en esta página.`);
  if (!puedeUsuarios()) throw new Error('Tu alcance no incluye el bloque Usuarios.');
  await colapsarSys();
  await mostrarPanel();
  post('NAV_BLOQUE', { bloque: 'usuarios', sub: 'usuarios' });
  pantalla.recargar();
  postUsers('META', usersMeta);
}

// ── Mensajes del HTML ────────────────────────────────────────
async function onMensaje(event) {
  const m = event?.data || {};
  if (m.source !== SOURCE_HTML) return;
  const tipo = String(m.type || '').trim();
  const p = m.payload || {};
  if (tipo === 'USERS_EMBED' || tipo === 'ACCESS_CONFIG') return;
  if (tipo === 'IR_APP') { wixLocationFrontend.to(APP_URL); return; }
  if (tipo === 'CERRAR_SESION') {
    try { await authentication.logout(); } catch (_) { /* sin sesión */ }
    wixLocationFrontend.to(`${SYS_LOGOUT}?app=GESTION&returnUrl=${encodeURIComponent(APP_URL)}&logout=1`);
    return;
  }
  if (tipo === 'REGISTRO_CONTEXTO' || tipo === 'REGISTRO_ENVIAR') {
    try { await registroGestion(tipo, p); }
    catch (error) { post('ERROR', { mensaje: error?.message || 'No se pudo registrar la empresa.' }); }
    return;
  }
  try {
    if (tipo === 'INIT' || tipo === 'REFRESH') {
      await asegurarSesion();
      await enviarEstado(tipo === 'INIT' ? avisoDrive : '');
      if (tipo === 'INIT') avisoDrive = '';
      return;
    }
    await asegurarSesion();
    if (tipo === 'OPEN_PROGRAMACION') { await mostrarProgramacion(); return; }
    if (tipo === 'OPEN_ACCESO') { await mostrarUsuariosSys('USUARIOS'); return; }
    if (tipo === 'OPEN_USUARIOS') { await mostrarUsuariosSys('USUARIOS'); return; }
    post('BUSY', { on: true });
    /** @type {any} */
    let r;
    switch (tipo) {
      case 'SAVE_ROLES':
        r = await gestionAdminGuardarModosRol({ codigoEO: session.codigoEO, etiquetas: p.etiquetas || null, modos: p.modos || {} });
        break;
      case 'ASSIGN_ROLES':
        r = await gestionAdminAsignarRoles({ codigoEO: session.codigoEO, usrId: p.usrId, roles: p.roles || [] });
        break;
      case 'SAVE_SCOPE':
        r = await gestionAdminGuardarAlcance({ codigoEO: session.codigoEO, usrId: p.usrId, bloques: p.bloques || [] });
        break;
      case 'PREALTA':
        r = await gestionAdminPrealtaUsuario({
          codigoEO: session.codigoEO,
          usuario: {
            nombre: texto(p.nombre),
            apellidoPaterno: texto(p.apellidoPaterno),
            apellidoMaterno: texto(p.apellidoMaterno),
            nombreVisible: texto(p.nombreVisible),
            telefono: texto(p.telefono),
            email: texto(p.email)
          }
        });
        break;
      case 'SET_USER_ACTIVE':
        r = await gestionAdminActivarUsuario({ codigoEO: session.codigoEO, usrId: p.usrId, activo: p.activo === true });
        break;
      case 'CREATE_PROJECT':
        r = await gestionAdminCrearProyecto({ codigoEO: session.codigoEO, proyecto: p.proyecto || {} });
        break;
      case 'EDIT_PROJECT':
        r = await gestionAdminEditarProyecto({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, proyecto: p.proyecto || {} });
        break;
      case 'SET_RESULT':
        r = await gestionAdminResultadoOtorgante({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, instanciaId: p.instanciaId, resultado: p.resultado, nota: p.nota || '' });
        break;
      case 'ASSIGN_RESP':
        r = await gestionAdminAsignarResponsable({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, responsableUsrId: p.responsableUsrId, nota: p.nota || '' });
        break;
      case 'CAMBIAR_MODELO':
        r = await gestionAdminCambiarModelo({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, datos: p.datos || {} });
        break;
      case 'RENGLON_AGREGAR':
        r = await gestionAdminRenglonAgregar({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, item: p.item || {} });
        break;
      case 'RENGLON_EDITAR':
        r = await gestionAdminRenglonEditar({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, renglonId: p.renglonId, item: p.item || {} });
        break;
      case 'RENGLON_QUITAR':
        r = await gestionAdminRenglonQuitar({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, renglonId: p.renglonId });
        break;
      case 'SEG_CARGA_PREPARAR':
      case 'SEG_CARGA_CONFIRMAR': {
        const preparar=tipo==='SEG_CARGA_PREPARAR';
        const carga=await gestionAdminCargarDocumento({codigoEO:session.codigoEO,accion:preparar?'SEG_PREPARAR':'SEG_CONFIRMAR',datos:p,origen:p.origen});
        if(!carga?.ok)throw new Error(carga?.mensaje||'No se completó la carga.');
        post(preparar?'SEG_CARGA_LISTA':'SEG_CARGA_GUARDADA',carga);
        return;
      }
      case 'REQ_CARGA_PREPARAR': {
        const carga = await gestionAdminCargarDocumento({ codigoEO: session.codigoEO, accion: 'PREPARAR', datos: p, origen: p.origen });
        if (!carga?.ok) throw new Error(carga?.mensaje || 'No fue posible preparar la carga.');
        post('REQ_CARGA_LISTA', carga);
        return;
      }
      case 'REQ_CARGA_CONFIRMAR': {
        const carga = await gestionAdminCargarDocumento({ codigoEO: session.codigoEO, accion: 'CONFIRMAR', datos: p });
        if (!carga?.ok) throw new Error(carga?.mensaje || 'No fue posible registrar el documento.');
        await enviarEstado('');
        await enviarDetalle(p.proyectoId);
        post('REQ_CARGA_GUARDADA', { mensaje: 'Documento agregado.' });
        return;
      }
      case 'REPORT_HITOS': {
        const reporte = /** @type {any} */ (await gestionAdminReporteHitos({
          codigoEO: session.codigoEO, proyectosIds: p.proyectosIds
        }));
        post('REPORT_HITOS_RESULT', {
          solicitudId: p.solicitudId,
          proyectos: reporte?.ok ? reporte.proyectos : [],
          error: reporte?.ok ? '' : (reporte?.mensaje || 'No fue posible consultar los hitos.')
        });
        return;
      }
      case 'SEG_OPERAR': {
        const seg=/** @type {any} */ (await gestionAdminSeguimiento({codigoEO:session.codigoEO,accion:p.accion,datos:{...p.datos,proyectoId:p.proyectoId}}));
        if(!seg?.ok)throw new Error(seg?.mensaje||'No fue posible registrar el seguimiento.');
        await enviarDetalle(p.proyectoId);
        post('SEG_RESULT',{proyectoId:p.proyectoId,seguimientoId:seg.seguimientoId||p.datos?.seguimientoId||p.datos?.segId||'',mensaje:seg.mensaje,accion:p.accion});
        return;
      }
      case 'PROJECT_DETAIL': {
        const d = /** @type {any} */ (await gestionAdminDetalleProyecto({ codigoEO: session.codigoEO, proyectoId: p.proyectoId }));
        if (!d?.ok) throw new Error(d?.mensaje || 'No fue posible cargar el detalle.');
        post('DETAIL', { proyectoId: p.proyectoId, checklist: d.checklist, seguimiento: d.seguimiento, modelo: d.modelo, instanciasConsultaIds:d.instanciasConsultaIds, modeloConsultaSeg:d.modeloConsultaSeg });
        return;
      }
      case 'LOAD_SEED':
        r = await gestionAdminCargarCatalogoInicial({ codigoEO: session.codigoEO });
        break;
      case 'SAVE_CATALOG':
        r = await gestionAdminGuardarCatalogo({ codigoEO: session.codigoEO, item: p.item || {} });
        break;
      case 'SAVE_INSTANCE':
        r = await gestionAdminGuardarInstancia({ codigoEO: session.codigoEO, item: p.item || {} });
        break;
      case 'DRIVE_PICKER_CONFIG':
        r = await gestionAdminDrivePicker({ codigoEO: session.codigoEO, bloque:'PROYECTOS' });
        if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible preparar el selector de Google.');
        post('DRIVE_PICKER_CONFIG', r);
        return;
      case 'SAVE_PROJECT_FOLDER':
        r = await gestionAdminVincularCarpetaProyecto({ codigoEO: session.codigoEO, proyectoId: p.proyectoId, carpetaId: p.carpetaId, repositorioId:p.repositorioId });
        if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible vincular la carpeta.');
        post('PROJECT_FOLDER_SAVED',r);
        return;
      case 'SAVE_REQ':
        r = await gestionAdminGuardarRequerimiento({ codigoEO: session.codigoEO, item: p.item || {} });
        break;
      case 'CHECK_REQ_DELETE':
        r = await gestionAdminEliminarRequerimiento({ codigoEO: session.codigoEO, id: p.id });
        if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible revisar el requerimiento.');
        post('REQ_DELETE_READY', { id: r.id, etiqueta: r.etiqueta });
        return;
      case 'DELETE_REQ':
        r = await gestionAdminEliminarRequerimiento({ codigoEO: session.codigoEO, id: p.id, confirmar: true });
        break;
      case 'SET_ACTIVE':
        r = await gestionAdminActivar({ codigoEO: session.codigoEO, tipo: p.tipo, id: p.id, activo: p.activo === true });
        break;
      case 'DRIVE_CONNECT': {
        if(!session.esPrincipal)throw new Error('Sólo AdmPrincipal puede conectar Drive.');
        r = await sysGoogleDriveConectar({ app: APP, codigoEO: session.codigoEO, retorno: `${PANEL_URL}?scadEO=${encodeURIComponent(session.codigoEO)}` });
        if (r?.ok && r.url) { wixLocationFrontend.to(r.url); return; }
        break;
      }
      case 'DRIVE_DISCONNECT':
        if(!session.esPrincipal)throw new Error('Sólo AdmPrincipal puede desconectar Drive.');
        r = await sysGoogleDriveDesconectar({ app: APP, codigoEO: session.codigoEO });
        if (r?.ok) r.mensaje = 'Google Drive desconectado. Los archivos permanecen en el Drive de la EO.';
        break;
      default:
        console.warn(VERSION, 'mensaje no reconocido', tipo);
        post('BUSY', { on: false });
        return;
    }
    if (!r?.ok) throw new Error(r?.mensaje || 'La operación no se completó.');
    if (tipo === 'CAMBIAR_MODELO' || tipo.startsWith('RENGLON_')) {
      // La parrilla se queda abierta: aviso y refresco del detalle, sin cerrar el diálogo.
      await enviarEstado('');
      post('AVISO', { mensaje: r.mensaje || 'Guardado.' });
      await enviarDetalle(p.proyectoId);
    } else {
      await enviarEstado(r.mensaje || 'Guardado.');
    }
  } catch (error) {
    if (error?.registro) return;
    console.error(VERSION, tipo, error);
    if(tipo==='SEG_CARGA_PREPARAR'||tipo==='SEG_CARGA_CONFIRMAR'){post('SEG_CARGA_ERROR',{mensaje:error?.message||'No se completó la carga.'});return;}
    if (tipo === 'REPORT_HITOS') {
      post('REPORT_HITOS_RESULT', { solicitudId: p.solicitudId, proyectos: [], error: 'No fue posible consultar los hitos.' });
      return;
    }
    post('ERROR', { mensaje: error?.message || 'Ocurrió un error.' });
  } finally {
    post('BUSY', { on: false });
  }
}

// ── Sesión ───────────────────────────────────────────────────
async function asegurarSesion() {
  if (session.ready) return;
  let member = null;
  try { member = await currentMember.getMember(); } catch (_) { member = null; }
  if (!member?._id) {
    try { await authentication.promptLogin(); } catch (_) { /* cancelado */ }
    try { member = await currentMember.getMember(); } catch (_) { member = null; }
    if (!member?._id) throw new Error('Debes iniciar sesión para acceder al Panel de SCaD Gestión.');
  }
  const r = /** @type {any} */ (await sysResolveEOAdminContext({ app: APP, codigoEO: codigoSolicitado() }));
  if (!r?.ok || r.autorizado !== true || !r.eo) {
    const reg = await gestionRegistro({ accion: 'contexto', eo: '' });
    if (reg?.ok && reg.data?.registro?.disponible) {
      post('REGISTRO_ESTADO', { registro: reg.data.registro });
      const pendiente = /** @type {any} */ (new Error('REGISTRO_PENDIENTE'));
      pendiente.registro = true;
      throw pendiente;
    }
    throw new Error(r?.mensaje || 'No tienes autorización para administrar SCaD Gestión en esta Empresa Operadora.');
  }
  if (r.eo.activo !== true) throw new Error('La Empresa Operadora está inactiva.');
  session = { ready: true, codigoEO: String(r.eo.codigoEO || '').trim(), esPrincipal: false, bloques: [], alcance: false };
}

// El alcance por bloques llega con el estado del panel; si una pantalla SYS
// lo necesita antes, se carga aquí (sin repetirlo).
async function asegurarAlcance() {
  await asegurarSesion();
  if (!session.alcance) await enviarEstado('');
}

function codigoSolicitado() {
  if (codigoRegistrado) return codigoRegistrado.toUpperCase();
  try { return String(wixLocationFrontend.query?.scadEO || '').trim().toUpperCase(); } catch (_) { return ''; }
}

function leerAvisoDrive() {
  try {
    const q = wixLocationFrontend.query || {};
    const estado = String(q.googleDrive || '').trim();
    if (estado === 'ok') return 'Google Drive quedó conectado.';
    if (estado === 'cancelado') return 'Se canceló la conexión con Google Drive.';
    if (estado === 'error') return `No fue posible conectar Google Drive (${String(q.detalle || 'error').slice(0, 60)}).`;
  } catch (_) { /* sin parámetros */ }
  return '';
}

// ── Registro de la EO (primera entrada tras la compra) ───────
let codigoRegistrado = '';
async function registroGestion(tipo, p) {
  if (tipo === 'REGISTRO_CONTEXTO') {
    const reg = await gestionRegistro({ accion: 'contexto', eo: '' });
    if (!reg?.ok) throw new Error(reg?.error?.message || 'No fue posible consultar tu registro.');
    post('REGISTRO_ESTADO', { registro: reg.data.registro });
    return;
  }
  const datos = {
    nombre: texto(p.empresa),
    nombrePersona: texto(p.nombre),
    apellidoPaterno: texto(p.apellidoPaterno),
    apellidoMaterno: texto(p.apellidoMaterno),
    nombreVisible: texto(p.nombreVisible),
    telefono: texto(p.telefono)
  };
  const r = await gestionRegistro({ accion: 'registrar', eo: '', datos });
  if (!r?.ok) throw new Error(r?.error?.message || 'No se pudo registrar la empresa.');
  codigoRegistrado = r.data.entes?.[0]?.codigo || '';
  session = { ready: false, codigoEO: '', esPrincipal: false, bloques: [], alcance: false };
  await asegurarSesion();
  await enviarEstado('Empresa registrada.');
}

// ── Estado al HTML ───────────────────────────────────────────
async function enviarEstado(mensaje = '') {
  /** @type {any[]} */
  const resultados = await Promise.all([
    gestionAdminEstado({ codigoEO: session.codigoEO }),
    sysGoogleDriveEstado({ app: APP, codigoEO: session.codigoEO })
  ]);
  const [estado, drive] = resultados;
  if (!estado?.ok) throw new Error(estado?.mensaje || 'No fue posible cargar el panel.');
  session.esPrincipal = estado.yo?.esPrincipal === true;
  session.bloques = Array.isArray(estado.yo?.bloques) ? estado.yo.bloques : [];
  session.alcance = true;
  if (puedeUsuarios()) {
    usersMeta = { codigoEO: session.codigoEO, principal: session.esPrincipal, roles: estado.roles || [], items: (estado.usuarios || []).map(u => ({ id: u.id, modo: u.modo, bloques: u.bloques || [], esPrincipal: u.esPrincipal === true })) };
    postUsers('META', usersMeta);
  }
  post('STATE', { ...estado, drive: drive?.ok ? drive : { conectado: false, estado: 'SIN_CONEXION', ultimoError: drive?.mensaje || '' } });
  if (mensaje) post('DONE', { mensaje });
}

// Detalle del proyecto (ficha, parrilla y seguimiento) al HTML.
async function enviarDetalle(proyectoId) {
  const d = /** @type {any} */ (await gestionAdminDetalleProyecto({ codigoEO: session.codigoEO, proyectoId }));
  if (!d?.ok) throw new Error(d?.mensaje || 'No fue posible cargar el detalle.');
  post('DETAIL', { proyectoId, checklist: d.checklist, seguimiento: d.seguimiento, modelo: d.modelo, instanciasConsultaIds:d.instanciasConsultaIds, modeloConsultaSeg:d.modeloConsultaSeg });
}

function post(type, payload = {}) {
  try { $w(HTML_ID).postMessage({ source: SOURCE_VELO, type, payload }); }
  catch (error) { console.error(VERSION, 'post', error); }
}

function texto(v) { return String(v ?? '').trim(); }

// GESTIÓN · Puente de la tabla única. Reutiliza los servicios SYS existentes.
const USERS_UI_SOURCE = 'SCAD_GESTION_USERS_UI';
const USERS_UI_VELO = 'SCAD_GESTION_USERS_VELO';
let usersMeta = { codigoEO: '', principal: false, items: [], roles: [] };
function postUsers(type, payload = {}) {
  try { usersTransport().postMessage({ source: USERS_UI_VELO, type, payload }); } catch (_) {}
}
function accessProxy() {
  return {
    onMessage(handler) {
      usersTransport().onMessage(event => {
        const m = event?.data || {};
        if (m.source !== USERS_UI_SOURCE || m.action !== 'ACCESS_MESSAGE' || m.payload?.source !== 'SCAD_NEXUS_ACCESS_CODES') return;
        if(!['INIT','GENERATE','REVOKE','PREALTA_SAVE','OPEN_PREALTA','CLOSE_PREALTA'].includes(m.payload.action))return;
        handler({ ...event, data: m.payload });
      });
    },
    postMessage(message) {
      postUsers('ACCESS_MESSAGE', message);
      if (message.type === 'PREALTA_SAVED' && message.payload?.ok !== false) {
        Promise.resolve(usuariosSys?.recargar()).catch(error => console.warn(VERSION, 'recargar usuarios', error));
      }
    }
  };
}
async function onUsersUI(event) {
  const m = event?.data || {};
  if (m.source !== USERS_UI_SOURCE || m.action === 'ACCESS_MESSAGE') return;
  try {
    await asegurarAlcance();
    if (!puedeUsuarios()) throw new Error('Tu alcance no incluye Usuarios y roles.');
    if (m.action === 'REFRESH_USERS') { usuariosSys?.recargar(); await enviarEstado(''); return; }
    if (m.action === 'OPEN_ROLE_MODES') {
      await mostrarPanel(); post('NAV_BLOQUE', { bloque: 'config', sub: 'roles' }); return;
    }
    if (m.action === 'SAVE_SCOPE') {
      if (!session.esPrincipal) throw new Error('Sólo el administrador principal puede modificar alcances.');
      const target = usersMeta.items.find(u => u.id === m.payload?.usrId);
      if (!target || target.esPrincipal || target.modo !== 'ADM') throw new Error('No se puede modificar el alcance de este usuario.');
      const bloques = Array.isArray(m.payload?.bloques) ? m.payload.bloques : [];
      if (bloques.some(b => !['USUARIOS', 'PROYECTOS', 'CONFIGURACION','DOCUMENTAL'].includes(b))) throw new Error('Alcance no válido.');
      const r = await gestionAdminGuardarAlcance({ codigoEO: session.codigoEO, usrId: target.id, bloques });
      if (!r?.ok) throw new Error(r?.mensaje || 'No se pudo guardar el alcance.');
      await enviarEstado(''); postUsers('SCOPE_SAVED', { mensaje: r.mensaje || 'Alcance guardado.' }); return;
    }
  } catch (error) { postUsers('ERROR', { mensaje: error?.message || 'No se pudo completar la operación.' }); }
}

// Adaptador del módulo dentro del panel. Mantiene la topbar y la navegación azul.
function usersTransport(){
 return {
  onMessage(handler){$w(HTML_ID).onMessage(event=>{const m=event?.data||{};if(m.source!==SOURCE_HTML||m.type!=='USERS_EMBED'||!['SCAD_PAEO_USERS','SCAD_GESTION_USERS_UI'].includes(m.payload?.source))return;handler({...event,data:m.payload});});},
  postMessage(message){post('USERS_EMBED',message);if(message.source==='SCAD_PAEO_USERS_VELO'&&message.type==='CONTEXT')postUsers('META',usersMeta);if(message.source==='SCAD_PAEO_USERS_VELO'&&['UPDATED','ROLE_LABELS_SAVED'].includes(message.type))Promise.resolve(enviarEstado('')).catch(error=>console.warn(VERSION,'refrescar usuarios',error));}
 };
}

function conectarPoliticaAcceso(){
 const html={onMessage(handler){$w(HTML_ID).onMessage(event=>{const m=event?.data||{};if(m.source!==SOURCE_HTML||m.type!=='ACCESS_CONFIG'||m.payload?.source!=='SCAD_NEXUS_ACCESS_CODES'||!['INIT','SAVE_POLICY','SAVE_PRICING'].includes(m.payload.action))return;handler({...event,data:m.payload});});},postMessage(message){post('ACCESS_CONFIG',message);}};
 sysAccesoConectarPanel({html,app:APP,etiqueta:'GESTION Configuración de acceso',contexto:async()=>{await asegurarAlcance();if(!session.esPrincipal&&!(session.bloques||[]).includes('CONFIGURACION'))throw new Error('Tu alcance no incluye Configuración.');return{codigoEO:session.codigoEO};}});
}
