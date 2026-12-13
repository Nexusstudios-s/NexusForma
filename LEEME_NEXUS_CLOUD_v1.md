# Nexus Forma · Nexus Cloud (módulo inicial de gestión)

Esta entrega **NO es un proveedor de hosting autónomo**. Implementa la interfaz de catálogo, gestión de precios y portadas, comprobantes verificados por un administrador, acceso Premium / suscripción individual, proyectos pagados, subida privada de archivos, asignación manual de IP/puerto y notificaciones internas. **No crea servidores, asigna IPs ni ejecuta PHP, bots o Minecraft**.

## Archivos y destinos

Haz **copia de seguridad** antes de subir. El paquete parte del último `Index.html` y `app.js` facilitados, conservando además la mejora previa del centro de desarrolladores API Plus.

| Este ZIP | En tu hosting Pterodactyl |
|---|---|
| `Index.html` | `/home/container/Index.html` |
| `server.py` | `/home/container/server.py` |
| `nexus_cloud.py` | `/home/container/nexus_cloud.py` |
| `js/app.js` | `/home/container/js/app.js` |
| `js/nexus-cloud.js` | `/home/container/js/nexus-cloud.js` |
| `css/nexus-cloud.css` | `/home/container/css/nexus-cloud.css` |
| `css/nexus-api-plus-guide.css` | `/home/container/css/nexus-api-plus-guide.css` (conserva API Plus) |
| `Nexus_API_Plus_Prueba.html` | `/home/container/Nexus_API_Plus_Prueba.html` (laboratorio anterior) |

No elimines tus otros archivos (Firebase, `payments.js`, `nexus_library.py`, etc.). No borres `.nexus_usage.sqlite3` ni `.nexus_cloud_private`. Reinicia Python y fuerza recarga (Ctrl+Shift+R).

## Estado del hosting (muy importante)

Por seguridad, **las compras están desactivadas al principio**, incluso si configuras los precios desde Admin. El botón del plan indica «En preparación». Es intencional: hoy no hay evidencia de que exista infraestructura aislada para los clientes.

Solo cuando dispongas de servidores realmente aprovisionables y de un operador que pueda desplegarlos, añade a `/home/container/.env`:

```dotenv
NEXUS_CLOUD_HOSTING_READY=1
NEXUS_CLOUD_PRIVATE_DIR=/home/container/.nexus_cloud_private
```

El segundo valor es opcional y es la carpeta donde se guardan los archivos subidos; la carpeta está oculta al servidor web de Nexus Forma. **Esta opción no crea nodos, contenedores, puertos ni DNS**. Si todavía no tienes infraestructura, **no** pongas `HOSTING_READY=1`.

## Planes iniciales (todos configurables en Admin → Nexus Cloud)

- Membresía Cloud independiente: 1 mes $50; 1 año $120; 2 años $500.
- Web HTML/CSS/JS/PHP: 1 mes $2; 3 meses $10; 1 año $25.
- Bots Discord Python/Java: 1 mes $5; 3 meses $15; 1 año $35.
- Minecraft sin soporte de plugins: 1 mes $10; 3 meses $25; 1 año $60.

Los precios anteriores **son exactamente los solicitados**, aunque algunas tarifas de mayor duración resultan más caras que renovar periodos breves. Revisa eso desde el panel antes de activar las ventas.

Cada plan tiene nombre, descripción, precio USD, duración, visibilidad y **URL HTTPS de imagen / GIF / vídeo directo MP4 o WebM**. Las portadas se aplican a las tarjetas.

## Flujo de compra

1. Un Premium vigente entra a «Nexus Cloud»; una cuenta de otro plan puede comprar la membresía Cloud independiente, si las ventas están habilitadas.
2. Para pedir un proyecto elige Web/Bot/Minecraft y un periodo. Premium o membresía Cloud activa son requisitos para comprar servicios de hosting.
3. El modal de Nexus Cloud tiene un estilo propio similar al de pagos, y redirige a los métodos oficiales de la sección Planes. Adjunta comprobante JPG/PNG/WebP comprimido.
4. El pedido pasa a **pendiente** y **no activa hosting**.
5. El administrador abre **Panel Admin → Nexus Cloud**, revisa la imagen de prueba y aprueba o rechaza; se registra la respuesta y se crea una notificación Cloud en la campana del usuario.
6. Si aprueba membresía, se habilita el acceso al portal hasta la fecha de vencimiento. Si aprueba un servicio, se registra el proyecto como `awaiting_provision`. El usuario puede subir hasta 8 MB en ZIP o seleccionar directamente varios archivos permitidos.
7. Un administrador descarga el ZIP desde la misma pantalla, **revisa el contenido en un entorno seguro** y lo despliega **en un servidor aislado existente**. Después introduce el host y puerto verdaderos y, opcionalmente, la URL de su panel y el subdominio de Web ya configurado. La interfaz muestra esos valores, pero **no los verifica ni los provisiona**.

Los archivos son datos privados, **no se extraen, ejecutan ni publican** en el dominio principal. Se admiten como carga inicial hasta 8 MB; para mundos Minecraft grandes, JARs completos y archivos adicionales se necesitará la transferencia SFTP del host aislado u otro gestor de ficheros de mayor tamaño.

## Lo necesario para servir clientes realmente

- Tener un panel Pterodactyl con **acceso administrativo al panel de hosting**, no solo acceso de usuario a un contenedor alquilado.
- Tener nodos con CPU/RAM/disco suficientes para cada cliente, Docker/Wings, asignaciones de IP/puertos libres y plantillas de ejecución (Eggs) seguras para PHP/web, Python/Java y Minecraft. Un hosting propio de Nexus Forma con 2 GB RAM no equivale a capacidad para varios servidores Minecraft de terceros.
- Ejecutar **un contenedor por proyecto**; límites de recursos, red aislada, backups, política antiabusos, protección contra tráfico malicioso, antimalware, monitoreo y expiraciones.
- Para sitios web, DNS comodín `*.nexusforms.lat` de Cloudflare hacia un proxy dedicado que enrute cada host a su contenedor, TLS y separación de cookies/orígenes. Evita servir páginas HTML de usuarios desde `www.nexusforms.lat/cloud/...`: compartirían origen con el panel principal y podrían leer información privada del navegador.
- **Usar subdominios de primer nivel** `nombre.nexusforms.lat` para intentar aprovechar el certificado Universal SSL gratuito de Cloudflare. `nombre.cloud.nexusforms.lat` es de segundo nivel y típicamente no está cubierto sin certificados adicionales.
- Para Minecraft el tráfico TCP del puerto del juego no se publica con el proxy HTTP estándar de Cloudflare Free; debe existir conectividad TCP real (por IP:puerto o DNS-only y un puerto habilitado).
- El Pterodactyl Application API (para crear servidores) requiere acceso administrativo y una clave exclusiva del backend. **Esta versión no realiza llamadas a esa API** porque no tenemos tus nodos, IDs de Eggs, IPs ni permisos verificados; introducir una IP inventada sería engañoso.

Documentación oficial útil: https://docs.pterodactyl.io/v1/api/application-servers/post-create-server ; https://developers.cloudflare.com/dns/manage-dns-records/reference/wildcard-dns-records/ ; https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/

## Seguridad y notas

- La comprobación Premium/membresía es **del servidor**, no una bandera que se pueda activar en JavaScript.
- Solo un administrador verificado en el backend puede cambiar planes, aprobar pagos o registrar conexiones.
- Se impide confirmar dos veces un mismo pago; precio y duración de cada pedido se registran en la base al enviarlo.
- Los comprobantes admiten solo imágenes binarias válidas JPG, PNG o WebP.
- Las rutas bloquean carga de archivos en proyectos ajenos; no se permiten rutas `../`, scripts arbitrarios ni zip bombs obvias. Esto **no reemplaza** inspección de malware en un servidor aislado.
- Las rutas administrativas exigen Firebase ID token; nunca pongas tu token de Pterodactyl en JS o HTML.
- Haz backups de `/home/container/.nexus_usage.sqlite3` y `.nexus_cloud_private`. Si el host borra o migra esos directorios sin backup, perderás órdenes o archivos.
- El backend sirve Nexus Forma en el puerto configurado (`PORT`), pero no puede crear nuevas asignaciones de red por sí solo.
- Esta entrega incluye pruebas locales de API y validación sintáctica; aún se requieren **pruebas reales con tu Firebase, panel y hosting**.
