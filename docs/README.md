# Biblioteca técnica GESTIÓN (privada)

Ver [README](../README.md), [AGENTS](../AGENTS.md), [PWA](https://github.com/audj670702/gestion/blob/main/docs/README.md) y [SYS](https://github.com/audj670702/scad-sys/blob/main/docs/README.md).

## Mapa inicial

- **Núcleo operativo:** `backend/gestionCore.js` maneja contexto y acciones de PWA, reglas de acceso de proyectos/requerimientos/seguimientos y cargas y consultas privadas. Depende de `nexusAuth`, `sysPerfilCore`, `sysGoogleDrive`, `sysGoogleCalendarOAuth`, `sysGoogleCalendarConexion`, `sysGoogleCalendarPiloto`, `sysProgramacionCore` y APIs Wix.
- **Administración:** `backend/gestionAdmin.web.js` atiende el panel ADM, opera con contexto y permisos de la EO, utiliza el núcleo GESTIÓN, `sys.web` y Drive. El Velo de `GES_Panel` conecta el panel principal, Programación, Gestión de acceso y Gestión de usuarios.
- **Comercial y registro:** `backend/gestionPlan.js` configura los niveles para GESTIÓN; `backend/gestionRegistro.web.js` utiliza `sysComercial`, configuración de plan y contexto Wix. No duplicar el modelo comercial SYS.
- **Interfaces ADM:** `html/gestionPanel.html` y `html/gestionProgramacion.html` corresponden a los elementos Wix `#htmlPanel` y `#htmlProgramacion`. La versión efectiva del Velo (constante VERSION) es v0.8.3, no v0.8.0 del encabezado.

## CMS

[Esquemas consultados directamente del sitio SCaD](cms-gestion.json) el 25-12-2026: 7 colecciones GES_, 143 campos incluidos campos de sistema. Todas reportan permisos de colección ADMIN para lectura, inserción, actualización y eliminación. La autorización funcional se establece en backend; no inferir acceso por el esquema. `GES_Plantillas` figura en el CMS aunque las fuentes actuales revisadas no declaran usarla; conservarla y verificar dependencias antes de cualquier retiro.

| Colección | Campos |
|---|---:|
| GES_CargasArchivos | 21 |
| GES_Catalogos | 14 |
| GES_Instancias | 20 |
| GES_Plantillas | 12 |
| GES_ProyectoRequerimientos | 33 |
| GES_Proyectos | 28 |
| GES_Requerimientos | 15 |

## Dependencias y pendientes

Los archivos compartidos no se duplican. Verificar las referencias SYS existentes antes de intervenir. El Velo utiliza `public/sysAccesoPanel.js` y `public/sysProgramacionPanel.js`; el núcleo depende de `backend/sysProgramacionCore.js`. Las dos interfaces de acceso y usuarios de la página son componentes de origen SYS (en la vista del editor: v0.1.10+panel y v0.5.0+panel); sus fuentes y correspondencia con SYS deben contrastarse cuando se trabajen. Recuperar cualquier dependencia compartida ausente en su biblioteca correspondiente, sin declarar nuevos módulos transversales automáticamente.

El archivo transversal HTTP se conserva en SYS; contrastar la versión efectiva de las rutas de GESTIÓN cuando corresponda. Integración concreta de monitor TVD en GESTIÓN sigue pendiente de localizar.

No se modificó ni publicó Wix durante la recuperación. Se observó la versión del Velo en una previsualización del editor, sin validar operación funcional ni producción. Las copias se registran como referencias del estado de edición. No se ejecutaron pruebas funcionales.
