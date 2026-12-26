/* ==========================================================
   TIPO:      BACKEND (configuración de planes)
   ARCHIVO:   gestionPlan.js  →  en Wix: backend/gestionPlan.js
   VERSIÓN:   v1.0 · 2026-10-27
   USO:       import { CFG_COMERCIAL } from 'backend/gestionPlan';
              const C = comercial(CFG_COMERCIAL); // backend/sysComercial
   ========================================================== */

export const CFG_COMERCIAL = {
  APP: 'GESTION',
  PLANES: [
    { id: '46323474-9680-40f1-9bbc-c4913d4355f4', nivel: 'BASICO' },   // Plan BÁSICO GESTIÓN
    { id: '618b8e77-7b16-4513-bc18-44be04c87fca', nivel: 'ESTANDAR' }, // Plan ESTÁNDAR GESTIÓN
    { id: 'e9500305-eeb2-46ee-ac6d-033e085d3b66', nivel: 'PRO' }       // Plan PRO GESTIÓN
  ],
  NIVELES: ['BASICO', 'ESTANDAR', 'PRO'],
  // Sin NIVEL_CORTESIA: toda EO de GESTION necesita un plan vigente.
  // Límites de Panel SYS por plan. limiteDocumentos es requerido por Panel SYS (no es un límite de negocio en GESTION).
  LIMITES_NIVEL: {
    BASICO:   { limiteProyectos: 5,  limiteUsuarios: 10, limiteRoles: 3,  limiteTiposEvento: 5,  limiteDocumentos: 1 },
    ESTANDAR: { limiteProyectos: 15, limiteUsuarios: 30, limiteRoles: 6,  limiteTiposEvento: 15, limiteDocumentos: 1 },
    PRO:      { limiteProyectos: 30, limiteUsuarios: 50, limiteRoles: 10, limiteTiposEvento: 40, limiteDocumentos: 1 }
  }
};

const NOMBRES = { BASICO: 'Básico', ESTANDAR: 'Estándar', PRO: 'PRO' };
export function nombreNivel(nivel) { return NOMBRES[nivel] || ''; }