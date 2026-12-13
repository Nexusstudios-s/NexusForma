# Nexus Cloud · Panel Web y Cloudflare Pages (versión 2)

Esta versión parte de `Nexus_Forma_Nexus_Cloud_Gestion_v1.zip`. **Conserva** la interfaz anterior, la gestión de planes y comprobantes, el centro API Plus y el control de acceso. Añade una página independiente `NexusCloud.html`, subida de ficheros estáticos y publicación a través de la **API oficial de Cloudflare Pages**.

## Lo que SÍ hace

- Ofrece un panel web en `https://www.nexusforms.lat/NexusCloud` (el servidor redirige `NexusCloud.html` a la ruta limpia).
- Permite seleccionar webs que ya tengan plan aprobado, cargar archivos o ZIP al almacenamiento privado y publicar a `https://NOMBRE.pages.dev` (la URL real dependerá del nombre asignado al proyecto).
- Acceso validado con Firebase en backend, solo a proyectos del propio usuario y con plan vigente.
- Usa un token de Cloudflare **solo en Python**. No lo publica en HTML ni JS.
- Guarda el estado del despliegue, el enlace y las notificaciones.
- Muestra **HTTPS / puerto 443 compartido**, no una IP privada ni puerto dedicado.
- Admin: crea hasta 3 sitios demo de 7 días para probar sin cobrar.
- Admin: puede solicitar un subdominio `slug-ABC123.nexusforms.lat` si activa explícitamente la función y configura DNS/SSL.
- Un proceso del backend revisa una vez por hora las webs vencidas e intenta eliminar sus proyectos Pages. Si Cloudflare rechaza la operación, deja un error para atención administrativa. Una actualización de plan posterior requiere volver a publicar.

## Lo que NO hace

- No despliega a tu Worker de prueba `ancient-pine-12d7…workers.dev`: **crea proyectos nuevos de Cloudflare Pages**. Esto es intencional para separar las webs de cada cliente.
- No ejecuta PHP, Java, Python, Minecraft ni bots. Solo HTML, CSS, JavaScript e imágenes/archivos estáticos.
- No crea IP ni puerto dedicado para clientes; Pages usa la infraestructura compartida de Cloudflare.
- No garantiza que un subdominio esté activo hasta verificar DNS, certificado y el estado en Cloudflare.
- No se ha probado una publicación real con tu cuenta porque falta tu token privado. Sí se hicieron pruebas locales simuladas de llamadas API y controles de subida.

## Cómo conseguir tu token API en Cloudflare

1. Abre **https://dash.cloudflare.com/profile/api-tokens**. Si tu cuenta tiene tokens de *Account* separados, entra al apartado **Account API Tokens** de la cuenta correspondiente.
2. Pulsa **Create Token / Crear token**, después **Custom Token / Token personalizado**.
3. Nombre: `NexusCloud-Pages`.
4. Permisos: **Account → Cloudflare Pages → Edit** (en algunas interfaces figura como **Pages → Write**).
5. En **Account Resources** limita el token a **tu cuenta** de Cloudflare. No selecciones todas las cuentas.
6. Crea el token, cópialo una sola vez y guárdalo exclusivamente en `.env`. No utilices la **Global API Key**.
7. Para el **Account ID** abre el panel principal de la cuenta, **Workers & Pages / Overview**, o el resumen de tu zona `nexusforms.lat`, y copia el ID de cuenta de 32 caracteres (no el Zone ID).

Documentación oficial:
- https://developers.cloudflare.com/pages/configuration/api/
- https://developers.cloudflare.com/api/resources/pages/subresources/projects/
- https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/deployments/methods/create/

### Configuración `/home/container/.env`

Añade **sin borrar las variables actuales**:

```dotenv
# Cloudflare Pages (no publiques estas variables en el frontend)
CLOUDFLARE_ACCOUNT_ID=COLOCA_TU_ACCOUNT_ID_REAL
CLOUDFLARE_API_TOKEN=COLOCA_TU_TOKEN_SECRETO_REAL
NEXUS_CLOUD_PAGES_ENABLED=1

# Deja los pagos y autopublicación de clientes DESACTIVADOS en pruebas.
NEXUS_CLOUD_WEB_SALES_READY=0
NEXUS_CLOUD_PAGES_ALLOW_USER_PUBLISH=0

# No configurar hasta revisar seguridad y propiedad del dominio:
NEXUS_CLOUD_CUSTOM_DOMAINS=0

# NO PONGAS NEXUS_CLOUD_HOSTING_READY=1 PARA ESTO.
```

**Reinicia el servidor** al cambiar `.env`. Las variables Pterodactyl definidas en el panel pueden prevalecer sobre `.env`.

## Archivos y destinos exactos

| ZIP | Subir a Pterodactyl |
|---|---|
| `Index.html` | `/home/container/Index.html` |
| `NexusCloud.html` | `/home/container/NexusCloud.html` |
| `server.py` | `/home/container/server.py` |
| `nexus_cloud.py` | `/home/container/nexus_cloud.py` |
| `nexus_cloud_pages.py` | `/home/container/nexus_cloud_pages.py` |
| `js/app.js` | `/home/container/js/app.js` |
| `js/nexus-cloud.js` | `/home/container/js/nexus-cloud.js` |
| `js/nexus-cloud-panel.js` | `/home/container/js/nexus-cloud-panel.js` |
| `css/nexus-cloud.css` | `/home/container/css/nexus-cloud.css` |
| `css/nexus-cloud-panel.css` | `/home/container/css/nexus-cloud-panel.css` |
| `css/nexus-api-plus-guide.css` | `/home/container/css/nexus-api-plus-guide.css` |
| `Nexus_API_Plus_Prueba.html` | `/home/container/Nexus_API_Plus_Prueba.html` |

**No elimines tus otros módulos Python ni `js/firebase.js`,** que no están incluidos porque debes conservar tu configuración actual. Haz una copia de seguridad de `Index.html`, `server.py`, `app.js`, y las carpetas ocultas `.nexus_cloud_private` y la base `.nexus_usage.sqlite3`. No sobrescribas la base SQLite.

No hacen falta paquetes nuevos en `requirements.txt` para esta API: se utiliza `urllib` de Python.

## Prueba gratuita sin activar pagos

1. Sube todos los archivos y reinicia Python. Comprueba que aparece `Nexus Forma disponible en puerto ...`.
2. Visita `https://www.nexusforms.lat/NexusCloud`, en la **misma sesión de Firebase** que la web principal.
3. Si eres administrador verificado, pulsa **+ Demo admin · 7 días**. Se crea un proyecto demo propio, sin pago.
4. Prepara un ZIP con `index.html` en la raíz. También puedes seleccionar directamente un `index.html` simple.
5. **Guardar archivos**: se almacenan en privado en Nexus Forma.
6. **Publicar web**: backend crea el proyecto Pages, obtiene token de carga temporal, envía archivos y crea un deployment.
7. Si responde correctamente, abre el enlace `https://nxf-...pages.dev`. Pueden transcurrir momentos hasta que Cloudflare sirva la nueva versión.
8. En Cloudflare encontrarás un nuevo proyecto en **Workers & Pages → Pages**; no reemplaza al Worker original.

Si la prueba falla, mira el error del panel y el registro de Python. Los errores de autorización `401/403` normalmente indican token o Account ID incorrectos; un `400` puede indicar un ZIP no admitido o parámetros que Cloudflare haya cambiado. No envíes las claves API en capturas ni registros públicos.

## Activar ventas web después de verificar que funciona

Solo tras verificar un despliegue y revisar condiciones de Cloudflare, moderación y expiración, cambia:

```dotenv
NEXUS_CLOUD_WEB_SALES_READY=1
NEXUS_CLOUD_PAGES_ALLOW_USER_PUBLISH=1
```

Reinicia Python. Se habilitan **solo las compras de web HTML/CSS/JS y membresía Cloud**; los bots/Minecraft siguen en preparación. Los usuarios Premium pueden tener acceso Cloud incluido, pero **también necesitan comprar/recibir la aprobación de un plan web**, como en el diseño original. Los otros usuarios requieren membresía Cloud aprobada y plan web aprobado.

Cuando el admin apruebe el comprobante, se creará el proyecto en la base; el cliente podrá entrar a `NexusCloud.html`, subir y publicar. Los proyectos de Pages no ejecutan backend tradicional; se publican por URL HTTPS compartida.

## Dominio gratis dentro de tu dominio (opcional)

No necesitas comprar otro dominio si ya tienes `nexusforms.lat`. En una primera fase usa `*.pages.dev` (aislamiento de orígenes, gratuito según los límites de Pages). **No recomiendo entregar subdominios de `nexusforms.lat` a terceros sin revisar seguridad y cookies**, porque compartir el mismo dominio principal puede afectar a tu aplicación.

Si **tú, como admin**, decides habilitar subdominios personalizados:

```dotenv
NEXUS_CLOUD_CUSTOM_DOMAINS=1
```

El panel mostrará **+ Subdominio** únicamente al administrador para webs ya publicadas; solicitará `slug-ABC123.nexusforms.lat` mediante la API de Pages. Cloudflare debe gestionar la zona `nexusforms.lat` y puede requerir cambios en DNS, permisos de DNS y validación SSL. **Solicitado no equivale a activo**: comprueba el resultado en Cloudflare antes de compartirlo. No altera `www.nexusforms.lat`.

## Límites y notas de seguridad

- Máximo de 8 MB por subida y hasta 150 archivos / 32 MB al descomprimir. El formulario de archivos individuales admite máximo 40 archivos.
- El backend rechaza ejecutables, PHP y rutas peligrosas al publicar. Una subida privada de PHP que existía en v1 **no se podrá publicar** en Pages.
- Compras siempre requieren comprobante y aprobación de admin; ninguna venta se activa con datos enviados solo desde JavaScript.
- Se evita usar como nombre de Pages el nombre elegido a secas, para no colisionar entre clientes.
- El hosting está sujeto a límites y condiciones de Cloudflare. Una cuota gratuita **no significa capacidad ilimitada ni autorización automática para revender**. Revisa cumplimiento y seguridad antes de comercializar.
- El proceso de vencimientos intenta eliminar los proyectos de Pages cada hora. Si la API está desconectada o el servidor apagado, el retiro puede retrasarse: revisa errores administrativos.
- `PORT=25568` (o el puerto de tu servidor actual) sigue siendo **el puerto del backend Nexus Forma**, no el puerto de cada web del cliente. Los sitios Cloudflare salen por HTTPS/443.
- Publicar el mismo sitio con nuevos archivos requiere guardar nueva versión y pulsar Publicar nuevamente.

## Pruebas locales efectuadas

`python -m unittest -v test_pages_local.py`

Las pruebas validan ZIP estáticos, rechazo de PHP y `../`, persistencia de SQLite, permisos de venta por categoría y secuencia de endpoints simulados de la API. No sustituyen una publicación real con tu cuenta.

### Sitio de prueba incluido

El ZIP de esta entrega contiene `PRUEBA_WEB_EJEMPLO.zip`. No hace falta subirlo como parte de la aplicación principal: guárdalo en tu computadora, ábrelo en `NexusCloud.html` desde la sección **Subir ZIP** y prueba publicar tu demo. Contiene un `index.html`, un CSS y un JavaScript sencillos.
