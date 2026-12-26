/* ==========================================================
   TIPO:      BACKEND (webmethod)
   ARCHIVO:   gestionRegistro.web.js  →  en Wix: backend/gestionRegistro.web.js
   VERSIÓN:   v1.0 · 2026-10-27
   USO:       Desde /panel-gestion, con acción 'contexto' o 'registrar'.
   ========================================================== */
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import { webMethod, Permissions } from 'wix-web-module';
import { comercial } from 'backend/sysComercial';
import { CFG_COMERCIAL, nombreNivel } from 'backend/gestionPlan';

const C = comercial(CFG_COMERCIAL);
const O = { suppressAuth: true, consistentRead: true };
const id = v => typeof v === 'string' ? v : v?._id || '';
const text = v => typeof v === 'string' ? v.trim() : '';
function check(ok, message) { if (!ok) throw new Error(message); }
async function all(query) {
  let r = await query.limit(1000).find(O);
  const out = [...r.items];
  while (r.hasNext()) { r = await r.next(); out.push(...r.items); }
  return out;
}
async function context(eoKey) {
  const member = await currentMember.getMember({ fieldsets: ['FULL'] });
  check(member?._id, 'Inicia sesión en Wix.');
  const users = await all(wixData.query('SCaD_USR').eq('app', 'GESTION').eq('activo', true).eq('memberId', member._id));
  const eos = await all(wixData.query('SCaD_EO').eq('app', 'GESTION').eq('activo', true));
  const allowed = eos.map(eo => ({ eo, usr: users.find(u => u.enteOperador === eo.codigoContexto), vigente: false })).filter(x => {
    if (!x.usr) return false;
    const roles = Array.isArray(x.usr.roles) ? x.usr.roles : [];
    return roles.map(r => String(r).toUpperCase()).includes('ADM') || id(x.eo.admPrincipal) === x.usr._id || id(x.eo.admSys) === x.usr._id;
  });
  const key = text(eoKey);
  const selected = key ? allowed.find(x => [x.eo._id, x.eo.codigoEO, x.eo.codigoContexto].includes(key)) : allowed.length === 1 ? allowed[0] : null;
  if (selected) selected.vigente = C.esAsistencia(selected.eo, selected.usr) || await C.vigenciaEO(selected.eo);
  return { allowed, selected, member };
}

export const gestionRegistro = webMethod(Permissions.SiteMember, async request => {
  request = request || {};
  try {
    const { accion, eo, datos = {} } = request;
    let resolved = await context(eo);
    if (accion === 'registrar') {
      check(!resolved.allowed.length, 'Tu cuenta ya administra una empresa en GESTION.');
      const r = await C.registrarEO({ memberId: resolved.member._id, loginEmail: resolved.member.loginEmail || '' }, datos);
      resolved = await context(r.eo._id);
    }
    if (accion === 'contexto' || accion === 'registrar') {
      const x = resolved.selected;
      let registro = null, planActual = null;
      if (!resolved.allowed.length) {
        const nivel = await C.nivelDeMiembro(resolved.member._id);
        registro = { disponible: !!nivel, nivel, plan: nombreNivel(nivel) };
      }
      if (x && x.vigente) {
        const nivel = await C.nivelEO(x.eo);
        planActual = { nivel, nombre: nombreNivel(nivel), comercial: C.esComercial(x.eo) };
      }
      return {
        ok: true,
        data: {
          entes: resolved.allowed.map(y => ({ _id: y.eo._id, nombre: y.eo.nombreVisible || y.eo.nombre, codigo: y.eo.codigoEO })),
          seleccionado: x?.eo._id || '',
          identidad: x ? {
            usuario: x.usr.nombreVisible || x.usr.nombreCompleto || x.usr.nombre || x.usr.codigoUSR,
            rol: C.esAsistencia(x.eo, x.usr) ? 'Asistencia SYS' : 'ADM',
            ente: x.eo.nombreVisible || x.eo.nombre,
            codigoEO: x.eo.codigoEO,
            codigoLocalizacion: x.eo.codigoAcceso || '',
            aplicacion: 'GESTIÓN'
          } : null,
          suspendida: !!x && !x.vigente,
          plan: planActual,
          registro
        }
      };
    }
    throw new Error('Operación no disponible.');
  } catch (error) {
    return { ok: false, error: { message: error instanceof Error ? error.message : 'No se pudo completar la operación.' } };
  }
});