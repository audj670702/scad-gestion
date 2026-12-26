# SCaD GESTIÓN · Biblioteca privada

APP: `GESTION` · sitio Wix: https://www.scad.mx · Panel ADM: /panel-gestion · PWA: https://gestion.scad.mx

Este repositorio reúne fuentes internas de GESTIÓN. El [repositorio público de la PWA](https://github.com/audj670702/gestion) conserva su código cliente; la [biblioteca SYS](https://github.com/audj670702/scad-sys) conserva las fuentes comunes. No duplicar código por motivos documentales.

Antes de intervenir: [AGENTS.md](AGENTS.md), [premisas generales SYS](https://github.com/audj670702/scad-sys/blob/main/AGENTS.md), [biblioteca técnica](docs/README.md) y las instrucciones del repositorio PWA cuando corresponda.

## Fuentes iniciales

Copias completas del editor Wix recuperadas el 25-12-2026; no se han comprobado sus versiones publicadas.

| Ruta en la biblioteca | Versión identificada | Destino Wix |
|---|---|---|
| [backend/gestionCore.js](backend/gestionCore.js) | v0.12.4 | backend/gestionCore.js |
| [backend/gestionAdmin.web.js](backend/gestionAdmin.web.js) | v0.8.4 | backend/gestionAdmin.web.js |
| [backend/gestionPlan.js](backend/gestionPlan.js) | v1.0 | backend/gestionPlan.js |
| [backend/gestionRegistro.web.js](backend/gestionRegistro.web.js) | v1.0 | backend/gestionRegistro.web.js |
| [pages/GES_Panel.js](pages/GES_Panel.js) | v0.8.3 (constante VERSION; encabezado v0.8.0) | Velo de GES_Panel |
| [html/gestionPanel.html](html/gestionPanel.html) | v0.10.6 | GES_Panel · #htmlPanel |
| [html/gestionProgramacion.html](html/gestionProgramacion.html) | v0.4.3 | GES_Panel · #htmlProgramacion |

La PWA v0.16.16 se mantiene en su repositorio público. Los esquemas de siete colecciones se conservan en [docs/cms-gestion.json](docs/cms-gestion.json) (143 campos incluido sistema). No contienen registros. El archivo compartido `backend/http-functions.js` está en SYS: verificar sus rutas GESTION y su versión cuando afecten una intervención.

La biblioteca es incremental: recuperar fuentes faltantes cuando sean pertinentes, verificar las versiones contra Wix y actualizar el documento sólo al cambiar contratos, dependencias o versiones relevantes. No implica desplegar código registrado en GitHub.
