# Configurar DeepSeek

DeepSeek Usage lee las credenciales que ya están configuradas en OpenCode. La clave API solo se envía a la API oficial de DeepSeek por HTTPS; el widget nunca la muestra ni la registra.

## Configuración rápida

1. Instala el plugin siguiendo el [README principal](../../README.es.md#instalación-rápida).
2. En OpenCode, ejecuta `opencode auth login` y selecciona la integración de clave API de DeepSeek, o define `DEEPSEEK_API_KEY` antes de iniciar OpenCode.
3. Ejecuta `/reload` si la barra lateral no aparece.

El plugin selecciona credenciales con el ID de proveedor exacto `deepseek`. Si no hay una credencial de OpenCode, usa `DEEPSEEK_API_KEY` como alternativa.

Para conocer las tarifas de los feriados, consulta las [notas del calendario](../../FUTURES.es.md#calendario-de-feriados). Si el widget aparece dos veces, registra el paquete en un solo archivo de configuración de OpenCode: `opencode.json(c)` o `cli.json`.
