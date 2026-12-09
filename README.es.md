<p align="right">
  <a href="README.md">English</a> | <strong>Español</strong>
</p>

<p align="center">
  <img src="assets/banner050.es.webp" alt="Saldo de DeepSeek y cuota de Codex en la barra lateral de OpenCode" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licencia: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square"></a>
  <a href="https://opencode.ai"><img alt="OpenCode 2.x" src="https://img.shields.io/badge/opencode-2.x-111111?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/opencode-deepseek-balance"><img alt="npm" src="https://img.shields.io/npm/v/opencode-deepseek-balance?style=flat-square"></a>
</p>

<p align="center">
  <img src="https://skillicons.dev/icons?i=ts,solidjs,bun,babel,npm" alt="TypeScript, SolidJS, Bun, Babel, npm">
</p>

<p align="center">
  <strong>SETUP</strong>&nbsp;
  <a href="docs/es/deepseek-setup.md">DEEPSEEK</a> ·
  <a href="docs/es/codex-quota-setup.md">CODEX</a>
</p>

## Qué es

DeepSeek Usage es un plugin TUI para OpenCode 2.x que muestra el saldo de DeepSeek y la ventana de facturación en la barra lateral. Opcionalmente, también muestra la cuota de 5 horas, semanal o de 30 días de las cuentas configuradas con `oc-codex-multi-auth`, y la cuota de 5 horas, semanal y mensual de una suscripción de OpenCode Go.

### Instalación rápida

```bash
opencode plugin add opencode-deepseek-balance
```

Inicia sesión en DeepSeek desde OpenCode o define `DEEPSEEK_API_KEY`. Ejecuta `/reload` si la barra lateral no aparece.

## Funciones

- Saldo de DeepSeek desde su API oficial; conserva el último valor conocido durante fallos de conexión.
- Ventanas pico, valle y feriados chinos, con cuenta regresiva al próximo cambio.
- Cuotas de varias cuentas de Codex en modo de solo lectura, una cuenta por vista, incluidas las ventanas de 30 días del plan Free.
- Una vista `OpenCode Usage` al final del ciclo con las ventanas de 5 horas, semanal y mensual de OpenCode Go (medidores en el color primario del tema atenuado y una sola fila combinada de Reset y `→ Next`).
- Actualización automática, timeout, cancelación y reintentos con backoff.
- Haz clic en las flechas o presiona **Alt+U** para alternar las vistas. Es solo visual: no cambia la cuenta ni el modelo activos.

## Configurar proveedores

- **DeepSeek:** [Conectar credenciales y configurar la clave de API](docs/es/deepseek-setup.md).
- **Cuota de Codex:** [Instalar el CLI y configurar el grupo de cuentas](docs/es/codex-quota-setup.md).
- **Cuota de OpenCode Go:** el token se resuelve en este orden: `OPENCODE_API_KEY`, la entrada `opencode` de tipo `api`/`key` en `auth.json` y luego la credencial activa de OpenCode desde `client.credential.list()` (los tokens OAuth `access` solo se usan hasta que vencen). El token se envía únicamente a `opencode.ai` y el plugin nunca lo registra ni lo almacena. Estados de la vista: `No OpenCode credentials`, `Reconnect OpenCode` (token vencido o rechazado), `No OpenCode Go plan` (la cuenta no tiene suscripción Go) y `Quota unavailable`.

## Compatibilidad

Requiere OpenCode 2.x. OpenCode 1.x no es compatible; `opencode-deepseek-balance@0.3.0` fue la última versión compatible con 1.x.
