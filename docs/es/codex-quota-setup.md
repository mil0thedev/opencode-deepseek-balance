# Configurar la cuota de Codex

La visualización de cuotas de Codex es opcional. La barra lateral lee los datos del grupo local de cuentas gestionado por [`oc-codex-multi-auth`](https://github.com/ndycode/oc-codex-multi-auth), un proyecto con licencia MIT de **ndycode**. Solo muestra la cuota; alternar las vistas no cambia la cuenta ni el modelo activos.

## Instalar el CLI de cuotas

El CLI independiente requiere Node.js `>=22.19`. Instala el paquete globalmente para dejar su ejecutable disponible en `PATH`:

```bash
npm install --global oc-codex-multi-auth
oc-codex-multi-auth --help
```

En Windows, asegúrate de tener tanto el shim global de npm como Node.js en `PATH`. El widget ejecuta el punto de entrada del paquete sin abrir un intérprete de comandos.

Para controlar de forma estricta qué ejecutable se usa, define `OC_CODEX_MULTI_AUTH_PATH` con una ruta absoluta al ejecutable o al punto de entrada JavaScript del paquete. Cuando esta variable está definida, el widget usa solo ese archivo y nunca vuelve a buscar en `PATH`; una ruta inválida se reporta como CLI ausente. Los shims `.cmd` de Windows no se ejecutan directamente, así que prefiere el punto de entrada JavaScript en esa plataforma.

La instalación global de npm agrega el CLI, pero no agrega cuentas de ChatGPT al grupo. Si todavía no configuraste el plugin upstream, sigue su [guía de inicio](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/getting-started.md) para conectar las cuentas e inicializar el grupo. Si solo necesitas el CLI independiente, evita volver a ejecutar su instalador: también puede modificar la configuración de plugins o proveedores de OpenCode.

Ejecuta este comando desde el mismo proyecto donde inicias OpenCode para comprobar las cuentas y sus cuotas:

```bash
oc-codex-multi-auth limits --json
```

El widget muestra, de una cuenta a la vez, las ventanas de 5 horas, semanal o de 30 días que devuelve la fuente. Si la cuenta Free informa la fecha de reinicio de la ventana de 30 días, también muestra esa fecha. El widget no fuerza una actualización en vivo de todas las cuotas.

## Cambiar el alias de la barra lateral

Ejecuta `/codex-alias` o selecciona **Rename Codex alias** en `Ctrl+P` → **Deepseek Usage**. El selector muestra el correo de cada cuenta para distinguirla. Introduce un alias de hasta 12 columnas de terminal; déjalo vacío para borrarlo. Los alias se asocian a un correo único dentro de un informe completo del grupo y no cambian la etiqueta de la cuenta upstream; el correo original no se guarda como alias.

Las cuentas sin correo o con un correo duplicado no se pueden vincular de forma segura a un alias persistente. Si no se puede consultar la identidad, la cuota aún se muestra sin alias.

Consulta la [guía del CLI upstream](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/tools-and-cli.md) para más detalles sobre grupos de cuentas, almacenamiento y llavero.
