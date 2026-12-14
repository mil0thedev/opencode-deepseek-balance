<p align="right">
  <a href="README.md">English</a> | <strong>Español</strong>
</p>

<p align="center">
  <img src="assets/banner.es.webp" alt="OpenCode DeepSeek Usage: cuota de DeepSeek, OpenCode y ChatGPT en la barra lateral de OpenCode" width="100%">
</p>

<h1 align="center">OpenCode DeepSeek Usage</h1>

<p align="center">
  Un plugin TUI para OpenCode 2.x que mantiene tu consumo en la barra lateral: saldo y ventanas de facturación de DeepSeek, cuota opcional de cuentas ChatGPT/Codex y tu cuota de OpenCode Go.
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licencia: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square"></a>
  <a href="https://opencode.ai"><img alt="OpenCode 2.x" src="https://img.shields.io/badge/opencode-2.x-111111?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/opencode-deepseek-balance"><img alt="npm" src="https://img.shields.io/npm/v/opencode-deepseek-balance?style=flat-square"></a>
</p>

<p align="center">
  <a href="docs/es/instalacion.md"><strong>Instalación</strong></a>
</p>

## Novedades

- **Vista OpenCode Usage.** Nueva última vista del ciclo con tu cuota de OpenCode Go de 5 horas, semanal y mensual.
- **Selector de alias de Codex.** Renombra cuentas de Codex con `/codex-alias`; la lista de cuentas se guarda en caché para abrir rápido y se revalida antes de guardar.

## Instalación rápida

> [!IMPORTANT]
> **A partir de la 0.6.1, este plugin requiere OpenCode 2.5.1 o posterior** (antes era 2.2.5). El mínimo subió para incorporar correcciones de seguridad en las dependencias de OpenCode y OpenTUI. Si usas OpenCode 2.2.5–2.5.0, actualiza OpenCode o quédate en `opencode-deepseek-balance@0.6.0`.

> [!WARNING]
> OpenCode 1.x no es compatible; `opencode-deepseek-balance@0.3.0` fue la última versión compatible con 1.x.

```bash
opencode plugin add opencode-deepseek-balance
```

> [!TIP]
> Inicia sesión en DeepSeek desde OpenCode o define `DEEPSEEK_API_KEY`. Ejecuta `/reload` si la barra lateral no aparece.

## Funciones

- Saldo de DeepSeek desde su API oficial; conserva el último valor conocido durante fallos de conexión.
- Ventanas pico, valle y feriados chinos, con cuenta regresiva al próximo cambio.
- Cuotas de varias cuentas de Codex en modo de solo lectura, una cuenta por vista, incluidas las ventanas de 30 días del plan Free.
- Una vista `OpenCode Usage` al final del ciclo con las ventanas de 5 horas, semanal y mensual de OpenCode Go (medidores en el color primario del tema atenuado y una sola fila combinada de Reset y `→ Next`).
- Actualización automática, timeout, cancelación y reintentos con backoff.
- Haz clic en las flechas o presiona **Alt+U** para alternar las vistas. Es solo visual: no cambia la cuenta ni el modelo activos.
