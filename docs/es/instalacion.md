# Instalación

Instala el plugin una vez y configura solo los proveedores que uses. Todos son opcionales salvo DeepSeek, que es la vista predeterminada.

```bash
opencode plugin add opencode-deepseek-balance
```

Ejecuta `/reload` si la barra lateral no aparece.

## Proveedores

| Proveedor | Qué muestra la barra lateral | Guía |
| --- | --- | --- |
| DeepSeek | Saldo, tarifa pico/valle y el próximo cambio de facturación | [Configurar DeepSeek](deepseek-setup.md) |
| ChatGPT / Codex | Cuota de 5 horas, semanal o de 30 días por cuenta, una cuenta a la vez | [Configurar la cuota de Codex](codex-quota-setup.md) |
| OpenCode Go | Cuota de 5 horas, semanal y mensual de tu suscripción | [Configurar OpenCode Usage](opencode-usage-setup.md) |

### DeepSeek

Inicia sesión en DeepSeek desde OpenCode con `opencode auth login`, o define `DEEPSEEK_API_KEY` antes de abrir OpenCode. Consulta [Configurar DeepSeek](deepseek-setup.md).

### ChatGPT / Codex

Instala el CLI `oc-codex-multi-auth` y conecta su grupo de cuentas. Renombra cuentas en la barra lateral con `/codex-alias`. Consulta [Configurar la cuota de Codex](codex-quota-setup.md).

### OpenCode Go

No hay nada que configurar si iniciaste sesión en OpenCode y tienes una suscripción Go activa. También puedes definir `OPENCODE_API_KEY`. Consulta [Configurar OpenCode Usage](opencode-usage-setup.md).

## Cambiar de vista

Haz clic en las flechas de la barra lateral o presiona **Alt+U** para recorrer DeepSeek → cuentas de Codex → OpenCode Usage. Es solo visual: no cambia el modelo ni la cuenta activos.

[Volver al README](../../README.es.md)
