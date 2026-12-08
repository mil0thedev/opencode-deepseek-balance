# Configurar la cuota de Codex

La visualización de cuotas de Codex es opcional. La barra lateral lee los datos del grupo local de cuentas gestionado por [`oc-codex-multi-auth`](https://github.com/ndycode/oc-codex-multi-auth), un proyecto con licencia MIT de **ndycode**. Solo muestra la cuota; alternar las vistas no cambia la cuenta ni el modelo activos.

## Instalar el CLI de cuotas

El CLI independiente requiere Node.js `>=22.19`. Instala el paquete globalmente para dejar su ejecutable disponible en `PATH`:

```bash
npm install --global oc-codex-multi-auth
oc-codex-multi-auth --help
```

Usa una entrada absoluta de `PATH` para el CLI. En Windows, asegúrate de tener tanto el lanzador global de npm como Node.js en `PATH`. El widget ejecuta el punto de entrada del paquete sin abrir un intérprete de comandos.

La instalación global de npm agrega el CLI, pero no agrega cuentas de ChatGPT al grupo. Si todavía no configuraste el plugin upstream, sigue su [guía de inicio](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/getting-started.md) para conectar las cuentas e inicializar el grupo. Si solo necesitas el CLI independiente, evita volver a ejecutar su instalador: también puede modificar la configuración de plugins o proveedores de OpenCode.

Ejecuta este comando desde el mismo proyecto donde inicias OpenCode para comprobar las cuentas y sus cuotas:

```bash
oc-codex-multi-auth limits --json
```

El widget muestra, de una cuenta a la vez, las ventanas de 5 horas, semanal o de 30 días que devuelve la fuente. Si la cuenta Free informa la fecha de reinicio de la ventana de 30 días, también muestra esa fecha. El widget no fuerza una actualización en vivo de todas las cuotas.

## Identificar cuentas en la barra lateral

El footer usa los primeros 12 caracteres del correo de la cuenta cuando está disponible. Los correos más cortos pueden verse completos. El widget no guarda el correo. Si dos nombres coinciden o un nombre no cabe, el footer muestra el número de vista. Si los metadatos del correo no están disponibles, la cuota aún puede mostrarse sin ellos.

Consulta la [guía del CLI upstream](https://github.com/ndycode/oc-codex-multi-auth/blob/main/docs/tools-and-cli.md) para más detalles sobre grupos de cuentas, almacenamiento y llavero.
