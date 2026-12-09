# Configuración de OpenCode Usage

OpenCode Usage es opcional. Muestra en la barra lateral la cuota de tu suscripción **OpenCode Go**: las ventanas de 5 horas, semanal y mensual, con el porcentaje restante de cada una y cuándo se reinicia. Es la última vista del ciclo (DeepSeek → cuentas de Codex → OpenCode Usage).

## Requisitos

- Una suscripción activa de [OpenCode Go](https://opencode.ai/docs/go/). Sin ella, la vista muestra `No OpenCode Go plan`.
- Que el plugin pueda encontrar tu credencial de OpenCode (ver abajo). Si ya iniciaste sesión en OpenCode, no hay nada que configurar.

## De dónde sale el token

El plugin busca un token en este orden y usa el primero que encuentre:

1. La variable de entorno `OPENCODE_API_KEY`.
2. Una entrada de clave de API `opencode` en el `auth.json` de OpenCode (el mismo archivo de la clave de DeepSeek; `OPENCODE_AUTH_FILE` cambia su ruta).
3. La credencial activa de OpenCode de tu sesión, ya sea OAuth o clave de API.

El token solo se lee en memoria y se envía a `opencode.ai` para consultar tu uso. Nunca se registra ni se guarda, y el plugin no renueva tokens OAuth por su cuenta.

## Qué muestra la vista

```text
‹ OpenCode Usage ›
5 Hours ▪▪▪▪▪▪▪▪▪▪ 100% left
Weekly  ▪▪▪▪▪▪▪▫▫▫  72% left
Monthly ▪▪▪▪▪▪▪▪▪▫  90% left
Reset   3h 12m · 2d 4h · 12d 4h
→ Next  18:00 · Mon · 08 Jan
```

- La ventana semanal se reinicia los lunes a las 00:00 UTC; la mensual, con tu periodo de pago.
- La vista se actualiza sola cada 60 segundos, de forma independiente de las demás.

## Mensajes de estado

| Mensaje | Significado |
| --- | --- |
| `Checking quota…` | La primera consulta sigue en curso. |
| `No OpenCode credentials` | No se encontró ningún token. Inicia sesión en OpenCode o define `OPENCODE_API_KEY`. |
| `Reconnect OpenCode` | El token venció o fue rechazado. Vuelve a iniciar sesión en OpenCode; la siguiente actualización lo recoge. |
| `No OpenCode Go plan` | La cuenta no tiene suscripción a OpenCode Go. |
| `Quota unavailable` | La consulta falló o devolvió una respuesta inesperada. Se reintenta en la siguiente actualización. |

Solo se muestra una cuenta de OpenCode. Aún no se admiten varias cuentas.
