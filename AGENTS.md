# GESTIÓN · Instrucciones de desarrollo (fuentes privadas)

1. Consultar las [premisas generales SYS](https://github.com/audj670702/scad-sys/blob/main/AGENTS.md), las [instrucciones particulares GESTIÓN](https://github.com/audj670702/gestion/blob/main/AGENTS.md), [README](README.md) y únicamente las fuentes relevantes en la [biblioteca técnica](docs/README.md).
2. Este repositorio privado contiene código Wix de la APP GESTION. La PWA permanece en [gestion](https://github.com/audj670702/gestion). Las dependencias compartidas se registran una sola vez en [scad-sys](https://github.com/audj670702/scad-sys).
3. Contrastar versiones y destinos Wix antes de intervenir. Conservar permisos SYS y las reglas particulares de GESTIÓN; backend autoriza lecturas, escrituras, archivos y exportaciones por APP, EO, USR y alcance. No ampliar permisos por confiar en datos de cliente.
4. La biblioteca de fuentes no es un mecanismo de despliegue. Versionar cambios funcionales autorizados y validar compatibilidad con PWA; no publicar sin autorización. No trasladar código backend ni esquemas privados al repositorio público, ni guardar secretos o registros personales aquí.
5. Mantener el índice y los contratos estrictamente necesarios; recuperar en Wix las dependencias que falten cuando se aborden. No fragmentar o reescribir archivos existentes por motivos administrativos.
