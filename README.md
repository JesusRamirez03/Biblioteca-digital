# Biblioteca Digital

Sistema web fullstack para la administración de una biblioteca. La aplicación utiliza Express y TypeScript para el backend y para servir las vistas EJS; MySQL almacena la información y Drizzle ORM administra el esquema y las migraciones. El asistente de IA se integra mediante n8n, pero las consultas y operaciones sobre los datos siempre pasan por los endpoints de Express.

> **Importante:** este README describe la configuración del proyecto incluido en el repositorio. No distribuyas tu archivo `.env` ni credenciales reales. Cada persona que instale el proyecto debe crear su propio `.env` a partir de `.env.example`.

## 1. Tecnologías

- Node.js 22 LTS y npm.
- Express 5 y TypeScript.
- EJS, HTML, CSS, JavaScript vanilla y Bootstrap 5.
- MySQL 8.4.
- Drizzle ORM y Drizzle Kit.
- Zod, sesiones persistidas en MySQL, Helmet, CSRF y rate limiting.
- Docker Compose.
- n8n para el agente de IA y sus workflows.
- Proveedor de modelos compatible con el nodo **OpenAI Chat Model** de n8n.
- SearXNG como servicio auxiliar incluido en Docker Compose.

## 2. Arquitectura general

```text
Navegador
   │
   ▼
Express + EJS ─────────────── MySQL 8.4
   │                           ▲
   │ webhook autenticado       │ Drizzle ORM
   ▼                           │
 n8n: agente principal         │
   │                           │
   ├── Workflow 02: libros ────┤
   ├── Workflow 03: clientes ──┤
   ├── Workflow 04: préstamos y devoluciones
   ├── Workflow 05: vencimientos
   ├── Workflow 06: reportes
   └── Workflow 07: análisis inteligente

Las herramientas de n8n llaman a Express por HTTP.
n8n no se conecta directamente a MySQL.
```

Express es responsable de la autenticación, autorización, validación de datos, reglas de negocio, acceso a MySQL, auditoría y confirmación de operaciones sensibles. n8n interpreta las solicitudes, consulta las herramientas autorizadas y prepara propuestas.

Los préstamos, devoluciones y cambios de estado solicitados por IA **no se ejecutan automáticamente**. Express crea una acción pendiente y la muestra en una tarjeta de confirmación. Cuando el administrador confirma, Express vuelve a validar permisos, datos, vigencia y reglas de negocio antes de modificar la base de datos.

## 3. Requisitos previos

Instala los siguientes programas antes de continuar:

1. **Node.js 22 LTS** (incluye npm 10 o superior).
2. **Docker Desktop** con Docker Compose v2, o Docker Engine y el complemento Docker Compose.
3. Git, si clonarás el repositorio.
4. Un navegador web actualizado.
5. Una cuenta y credencial de un proveedor de modelos compatible con n8n para habilitar el agente de IA.

Comprueba las instalaciones:

```bash
node --version
npm --version
docker --version
docker compose version
```

## 4. Descargar e instalar el proyecto

### Opción A: clonar el repositorio

```bash
git clone <URL_DEL_REPOSITORIO>
cd Biblioteca-digital
```

Sustituye `<URL_DEL_REPOSITORIO>` por la dirección real del repositorio.

### Opción B: instalar desde un ZIP

1. Descarga y extrae el ZIP del proyecto.
2. Abre una terminal en la carpeta que contiene `package.json`, `docker-compose.yml` y `.env.example`.

### Crear el archivo `.env`

En Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

En Linux o macOS:

```bash
cp .env.example .env
```

Abre `.env` con un editor y configura las variables descritas en la sección 5. No continúes con los valores de ejemplo en un entorno real.

### Instalar dependencias

```bash
npm install
```

## 5. Configuración de variables de entorno

El archivo `.env` se utiliza tanto por Express como por Docker Compose. Las variables de base de datos de Express y las variables iniciales del contenedor MySQL deben coincidir.

### 5.1 Variables de Express

| Variable | Obligatoria | Descripción |
|---|---:|---|
| `NODE_ENV` | No | Entorno de ejecución: `development`, `test` o `production`. Por defecto `development`. |
| `PORT` | No | Puerto HTTP de Express. Por defecto `3000`. |
| `APP_URL` | Sí para enlaces/configuración | URL pública o local de Express. En desarrollo: `http://localhost:3000`. |
| `SESSION_SECRET` | Sí | Secreto de sesiones. Debe tener al menos 32 caracteres aleatorios. |
| `DB_HOST` | Sí | Host MySQL visto desde Express. En instalación local: `127.0.0.1`. |
| `DB_PORT` | Sí | Puerto MySQL publicado en el equipo. Con este Compose: `3307`. |
| `DB_USER` | Sí | Usuario de la base de datos. Valor inicial sugerido: `biblioteca_user`. |
| `DB_PASSWORD` | Sí | Contraseña del usuario MySQL. Debe coincidir con `MYSQL_PASSWORD`. |
| `DB_NAME` | Sí | Base de datos. Valor inicial sugerido: `biblioteca`. Debe coincidir con `MYSQL_DATABASE`. |
| `SESSION_DB_HOST` | No | Host de la base de datos de sesiones. Si se omite, utiliza `DB_HOST`. |
| `SESSION_DB_PORT` | No | Puerto de la base de datos de sesiones. Si se omite, utiliza `DB_PORT`. |
| `SESSION_DB_USER` | No | Usuario de sesiones. Si se omite, utiliza `DB_USER`. |
| `SESSION_DB_PASSWORD` | No | Contraseña de sesiones. Si se omite, utiliza `DB_PASSWORD`. |
| `SESSION_DB_NAME` | No | Base de datos de sesiones. Si se omite, utiliza `DB_NAME`. |

En una instalación normal, las variables `SESSION_DB_*` pueden conservar los mismos valores de `DB_*`.

### 5.2 Variables de MySQL utilizadas por Docker Compose

El servicio `mysql` utiliza estas variables para inicializar el contenedor:

| Variable | Descripción |
|---|---|
| `MYSQL_ROOT_PASSWORD` | Contraseña de la cuenta root de MySQL. |
| `MYSQL_DATABASE` | Base de datos inicial; debe coincidir con `DB_NAME`. |
| `MYSQL_USER` | Usuario inicial; debe coincidir con `DB_USER`. |
| `MYSQL_PASSWORD` | Contraseña inicial; debe coincidir con `DB_PASSWORD`. |

Añade estas tres últimas variables a `.env` si no existen:

```env
MYSQL_DATABASE=biblioteca
MYSQL_USER=biblioteca_user
MYSQL_PASSWORD=CAMBIA_ESTA_CONTRASENA
```

Configura también `DB_NAME`, `DB_USER` y `DB_PASSWORD` con esos mismos valores. `MYSQL_ROOT_PASSWORD` debe ser diferente de la contraseña de la aplicación.

> MySQL utiliza estas variables para inicializar un volumen vacío. Si ya existe `biblioteca_mysql_data`, cambiar las variables no cambia automáticamente las contraseñas o la base de datos que ya fueron creadas. Para conservar datos, realiza los cambios dentro de MySQL. No elimines el volumen para resolver un problema de contraseña salvo que aceptes perder toda la información almacenada.

### 5.3 Variables de integración con n8n

| Variable | Obligatoria para IA | Descripción |
|---|---:|---|
| `N8N_WEBHOOK_URL` | Sí | URL de producción del webhook del workflow principal. En local: `http://localhost:5678/webhook/biblioteca-chat`. |
| `N8N_WEBHOOK_TOKEN` | Sí | Token que Express envía como `Authorization: Bearer <token>`. Debe coincidir con la credencial Header Auth del Webhook de n8n. Mínimo 16 caracteres. |
| `N8N_SERVICE_SECRET` | Sí | Secreto compartido entre n8n y Express para la cabecera `X-Service-Token` y la firma de delegaciones. Mínimo 32 caracteres. |
| `N8N_API_BASE_URL` | Sí en Docker | Dirección base con la que el contenedor n8n puede alcanzar a Express. Para Express ejecutándose en Windows/Linux/macOS fuera de Docker: `http://host.docker.internal:3000`. **No agregues `/api/v1`**: el código de Express lo añade automáticamente. |
| `N8N_TIMEOUT_MS` | No | Tiempo máximo de espera del agente en milisegundos. El esquema admite de 1.000 a 600.000. Valor recomendado para empezar: `180000`. |
| `AI_ACTION_TTL_MINUTES` | No | Minutos durante los que una acción pendiente puede confirmarse. Rango admitido: 1 a 120. Valor inicial: `10`. |

Para habilitar el chat, configura al menos `N8N_WEBHOOK_URL` y `N8N_SERVICE_SECRET`. Para utilizar la autenticación del webhook, configura también `N8N_WEBHOOK_TOKEN` y su credencial correspondiente en n8n.

**Dirección importante:** `N8N_API_BASE_URL` debe ser la URL raíz de Express, por ejemplo `http://host.docker.internal:3000`. No uses `http://localhost:3000` desde un contenedor n8n, porque `localhost` dentro del contenedor apunta al propio contenedor y no al equipo anfitrión.

### 5.4 Variables adicionales de Docker para n8n y su sandbox

El `docker-compose.yml` incluido ejecuta MySQL, n8n, los servicios sandbox de n8n y SearXNG. Añade a `.env` las siguientes variables, que no están todas incluidas en `.env.example`:

| Variable | Descripción |
|---|---|
| `N8N_ENCRYPTION_KEY` | Clave estable para cifrar las credenciales guardadas en n8n. Genera una clave aleatoria y conserva una copia segura. No la cambies después de guardar credenciales. |
| `N8N_SANDBOX_VERSION` | Versión de las imágenes sandbox. El archivo de entorno del proyecto utiliza `1.17.0`; conserva una versión compatible con la configuración de Compose. |
| `N8N_SANDBOX_SERVICE_API_KEY` | Clave con la que n8n se autentica ante el servicio sandbox. Debe coincidir con `SANDBOX_API_KEYS`. |
| `SANDBOX_API_KEYS` | Clave aceptada por el servicio sandbox API. Debe coincidir con `N8N_SANDBOX_SERVICE_API_KEY`. |
| `SANDBOX_API_RUNNER_REGISTRATION_TOKEN` | Token de registro de runners. Debe coincidir con `SANDBOX_RUNNER_REGISTRATION_TOKEN`. |
| `SANDBOX_RUNNER_REGISTRATION_TOKEN` | Token de registro del runner. Debe coincidir con `SANDBOX_API_RUNNER_REGISTRATION_TOKEN`. |
| `SANDBOX_API_RUNNER_API_KEY` | Clave de API del runner. Debe coincidir con `SANDBOX_RUNNER_API_KEYS`. |
| `SANDBOX_RUNNER_API_KEYS` | Clave aceptada para el runner. Debe coincidir con `SANDBOX_API_RUNNER_API_KEY`. |
| `SEARXNG_SECRET` | Secreto de SearXNG. Genera un valor aleatorio y privado. |

Genera valores aleatorios distintos para cada grupo de secretos. Por ejemplo, puedes utilizar Node.js desde la terminal para generar una cadena hexadecimal de 64 caracteres:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Ejecuta el comando varias veces para obtener secretos diferentes. Copia el mismo valor únicamente en las dos variables que deben coincidir según la tabla anterior. No reutilices `SESSION_SECRET`, `N8N_SERVICE_SECRET` y `N8N_ENCRYPTION_KEY` entre sí.

Ejemplo de las variables adicionales (reemplaza todos los valores de ejemplo):

```env
N8N_ENCRYPTION_KEY=REEMPLAZAR_POR_UN_SECRETO_ALEATORIO_ESTABLE
N8N_SANDBOX_VERSION=1.17.0
N8N_SANDBOX_SERVICE_API_KEY=CLAVE_SANDBOX_API
SANDBOX_API_KEYS=CLAVE_SANDBOX_API
SANDBOX_API_RUNNER_REGISTRATION_TOKEN=TOKEN_REGISTRO_RUNNER
SANDBOX_RUNNER_REGISTRATION_TOKEN=TOKEN_REGISTRO_RUNNER
SANDBOX_API_RUNNER_API_KEY=CLAVE_API_RUNNER
SANDBOX_RUNNER_API_KEYS=CLAVE_API_RUNNER
SEARXNG_SECRET=REEMPLAZAR_POR_OTRO_SECRETO_ALEATORIO
```

### 5.5 Ejemplo de configuración local completa

Este ejemplo muestra los nombres y la relación entre variables. Sustituye las contraseñas y secretos antes de iniciar los servicios:

```env
NODE_ENV=development
PORT=3000
APP_URL=http://localhost:3000
SESSION_SECRET=REEMPLAZAR_POR_SECRETO_ALEATORIO_DE_32_CARACTERES_O_MAS

MYSQL_ROOT_PASSWORD=REEMPLAZAR_ROOT_PASSWORD
MYSQL_DATABASE=biblioteca
MYSQL_USER=biblioteca_user
MYSQL_PASSWORD=REEMPLAZAR_PASSWORD_MYSQL

DB_HOST=127.0.0.1
DB_PORT=3307
DB_USER=biblioteca_user
DB_PASSWORD=REEMPLAZAR_PASSWORD_MYSQL
DB_NAME=biblioteca

SESSION_DB_HOST=127.0.0.1
SESSION_DB_PORT=3307
SESSION_DB_USER=biblioteca_user
SESSION_DB_PASSWORD=REEMPLAZAR_PASSWORD_MYSQL
SESSION_DB_NAME=biblioteca

N8N_WEBHOOK_URL=http://localhost:5678/webhook/biblioteca-chat
N8N_WEBHOOK_TOKEN=REEMPLAZAR_TOKEN_WEBHOOK_DE_16_CARACTERES_O_MAS
N8N_SERVICE_SECRET=REEMPLAZAR_SECRETO_SERVICIO_DE_32_CARACTERES_O_MAS
N8N_API_BASE_URL=http://host.docker.internal:3000
N8N_TIMEOUT_MS=180000
AI_ACTION_TTL_MINUTES=10

N8N_ENCRYPTION_KEY=REEMPLAZAR_POR_SECRETO_ALEATORIO_ESTABLE
N8N_SANDBOX_VERSION=1.17.0
N8N_SANDBOX_SERVICE_API_KEY=CLAVE_SANDBOX_API
SANDBOX_API_KEYS=CLAVE_SANDBOX_API
SANDBOX_API_RUNNER_REGISTRATION_TOKEN=TOKEN_REGISTRO_RUNNER
SANDBOX_RUNNER_REGISTRATION_TOKEN=TOKEN_REGISTRO_RUNNER
SANDBOX_API_RUNNER_API_KEY=CLAVE_API_RUNNER
SANDBOX_RUNNER_API_KEYS=CLAVE_API_RUNNER
SEARXNG_SECRET=REEMPLAZAR_POR_OTRO_SECRETO_ALEATORIO
```

No copies literalmente los valores `REEMPLAZAR_...` ni las claves compartidas de ejemplo. Genera secretos reales.

## 6. Iniciar Docker

Desde la raíz del proyecto, donde se encuentra `docker-compose.yml`:

```bash
docker compose up -d
```

El Compose levanta estos servicios:

| Servicio | Contenedor | Puerto publicado | Función |
|---|---|---:|---|
| MySQL | `biblioteca_mysql` | `3307` | Base de datos de la aplicación. Dentro de Docker escucha en `3306`. |
| n8n | `biblioteca_n8n` | `5678` | Editor, ejecución de workflows y webhook. |
| SearXNG | `biblioteca_searxng` | No publicado al host | Servicio de búsqueda auxiliar dentro de la red Docker. |
| Sandbox API y runner | Según Compose | Interno | Ejecución aislada utilizada por la configuración sandbox de n8n. |

Comprueba el estado:

```bash
docker compose ps
```

Consulta los logs si un servicio no inicia:

```bash
docker compose logs --tail=100 mysql
docker compose logs --tail=150 n8n
docker compose logs --tail=100 sandbox-api
docker compose logs --tail=100 searxng
```

Para seguir los logs de n8n:

```bash
docker compose logs -f n8n
```

Para detener los servicios sin borrar los datos:

```bash
docker compose down
```

Para iniciarlos de nuevo:

```bash
docker compose up -d
```

Los datos de MySQL y n8n se conservan en volúmenes Docker. **No ejecutes `docker compose down -v` salvo que quieras eliminar permanentemente los datos de MySQL, las credenciales y los workflows guardados en el volumen de n8n.**

## 7. Preparar la base de datos

Con MySQL iniciado y las variables `.env` configuradas, ejecuta desde la raíz del proyecto:

```bash
npm run db:migrate
npm run db:seed
```

- `db:migrate` aplica las migraciones SQL de Drizzle.
- `db:seed` crea los roles, permisos y valores iniciales de configuración de la biblioteca.
- La tabla de sesiones es administrada por el almacén de sesiones al iniciar Express.
- El seeder no crea un administrador ni establece una contraseña predeterminada.

Para consultar o administrar el esquema durante el desarrollo:

```bash
npm run db:studio
```

`npm run db:push` sincroniza directamente el esquema y debe reservarse para desarrollo. Para instalaciones reproducibles utiliza las migraciones versionadas.

## 8. Crear el primer administrador

Después de ejecutar las migraciones y el seeder, crea el primer administrador:

```bash
npm run admin:create -- "Nombre" "Apellido" "admin@ejemplo.com" "UnaContrasenaSeguraDe12+"
```

Requisitos del comando:

- Nombre y apellido.
- Correo electrónico único.
- Contraseña de al menos 12 caracteres.
- El rol `administrador` debe existir; por eso se ejecuta primero `npm run db:seed`.

No existe un registro público para crear administradores. Guarda las credenciales de acceso de forma segura.

## 9. Ejecutar Express

### Modo desarrollo

```bash
npm run dev
```

La aplicación queda disponible en:

- Página pública: `http://localhost:3000/`
- Inicio de sesión: `http://localhost:3000/login`
- Panel administrativo: `http://localhost:3000/admin`
- Asistente IA: `http://localhost:3000/admin/ai-assistant`
- Salud web: `http://localhost:3000/health`
- Salud API: `http://localhost:3000/api/v1/health`

Inicia sesión con el administrador creado en el paso anterior.

### Compilar y ejecutar

Para comprobar TypeScript:

```bash
npm run typecheck
```

Para generar la compilación:

```bash
npm run build
```

Para ejecutar la compilación:

```bash
npm start
```

## 10. Configurar n8n

### 10.1 Abrir n8n

Con Docker iniciado, entra a:

```text
http://localhost:5678
```

Completa la configuración inicial de usuario de n8n si se solicita. La clave `N8N_ENCRYPTION_KEY` de `.env` debe permanecer estable: n8n la utiliza para proteger credenciales guardadas.

### 10.2 Crear la credencial de autenticación del Webhook

El workflow principal tiene un nodo Webhook con autenticación **Header Auth**.

1. En n8n abre **Credentials** y crea una credencial de tipo **Header Auth**.
2. Nombre sugerido: `Webhook Biblioteca Auth`.
3. Header Name: `Authorization`.
4. Header Value: `Bearer ` seguido del valor exacto de `N8N_WEBHOOK_TOKEN`.
5. Guarda la credencial.
6. Abre el workflow `01 - Agente Principal Biblioteca` y selecciona esta credencial en el nodo `Webhook`.

Ejemplo conceptual: si `N8N_WEBHOOK_TOKEN` contiene `mi-token-secreto`, el valor de Header Auth debe ser `Bearer mi-token-secreto`. No escribas el token en el workflow como texto plano ni lo compartas.

### 10.3 Crear la credencial de servicio para las llamadas a Express

Los workflows 02 a 07 tienen nodos HTTP Request que llaman a la API de Express.

1. Crea otra credencial de tipo **Header Auth**.
2. Nombre sugerido: `Biblioteca Servicio`.
3. Header Name: `X-Service-Token`.
4. Header Value: el valor exacto de `N8N_SERVICE_SECRET` del `.env` de Express.
5. Guarda la credencial.
6. Asigna `Biblioteca Servicio` a los nodos HTTP Request de los workflows 02, 03, 04, 05, 06 y 07.

Los nodos también envían `X-Delegation-Token`, recibido desde Express y transferido por el workflow principal. No reemplaces ese valor por un token fijo ni permitas que el modelo lo genere.

### 10.4 Configurar el proveedor del modelo de IA

El workflow principal contiene un nodo **OpenAI Chat Model**. Las credenciales de servicios externos no se exportan dentro del JSON de forma reutilizable: cada instalación debe crear o seleccionar su propia credencial.

1. Crea la credencial que corresponda al proveedor compatible con el nodo OpenAI Chat Model.
2. Introduce la API key o configuración del proveedor.
3. Si utilizas un proveedor compatible con la API de OpenAI, configura su Base URL cuando el proveedor lo requiera.
4. En el nodo `OpenAI Chat Model`, selecciona la credencial creada.
5. Selecciona un modelo que esté disponible para esa cuenta y proveedor.
6. Guarda y ejecuta una prueba del nodo antes de probar el chat completo.

El JSON incluido muestra una credencial con el nombre `Ollama Biblioteca` y el modelo `nemotron-3.5-lightning` como referencia de la instalación que lo exportó. Ese nombre de credencial no crea ni importa la credencial real en una instalación nueva. Comprueba el proveedor y el modelo disponibles en tu propia instancia; puedes cambiarlos desde el nodo sin modificar la API de Express.

### 10.5 Importar los workflows

Los archivos JSON están en `n8n/workflows/`.

Importa los workflows en este orden:

1. `02-consultas-de-libros.json`
2. `03 - Administración de clientes.json`
3. `04 - Préstamos y devoluciones.json`
4. `05 - Vencimientos.json`
5. `06 - Reportes.json`
6. `07 - Análisis inteligente.json`
7. `01 - Agente Principal Biblioteca.json`

Para importar cada uno:

1. En n8n abre **Workflows**.
2. Selecciona **Import from File**.
3. Elige el JSON correspondiente.
4. Guarda el workflow.
5. Revisa los nodos HTTP Request y vuelve a seleccionar la credencial `Biblioteca Servicio` si n8n no la asoció automáticamente.
6. En el workflow principal vuelve a seleccionar `Webhook Biblioteca Auth` y la credencial del modelo de IA.

Los IDs de credenciales incluidos en un archivo exportado pertenecen a la instancia que lo generó. No se deben considerar credenciales portables. Si n8n muestra una credencial faltante, créala o selecciónala en el nodo correspondiente.

### 10.6 Revisar la configuración de los nodos HTTP Request

| Workflow | Nodo HTTP | Método | Send Body |
|---|---|---|---|
| 02 – Consultas de libros | `HTTP Request` | GET | Desactivado |
| 03 – Administración de clientes | `HTTP Request` | GET o POST según operación | Dinámico: activado solo para POST |
| 04 – Préstamos y devoluciones | `Express - Herramienta de circulación` | GET o POST según operación | Dinámico: activado solo para POST |
| 05 – Vencimientos | `Express - Consultar vencimientos` | GET | Desactivado |
| 06 – Reportes | `Express - Consultar reportes` | GET | Desactivado |
| 07 – Análisis inteligente | `Express - Datos para análisis` | GET | Desactivado |

En los workflows 03 y 04, cuando el nodo HTTP utiliza `Using JSON`, el campo **JSON Body** debe estar en modo expresión y recibir el objeto preparado por el nodo Code:

```javascript
{{ $json.body }}
```

Para el campo **Send Body**, si tu versión del nodo admite expresiones en ese campo, utiliza:

```javascript
{{ $json.method === "POST" }}
```

En modo expresión no agregues un signo `=` manual ni conviertas el objeto `body` a texto. Los métodos GET no deben enviar cuerpo.

### 10.7 Activar el workflow principal

1. Abre `01 - Agente Principal Biblioteca`.
2. Comprueba que el Webhook tenga la ruta `biblioteca-chat`, método POST y autenticación Header Auth.
3. Comprueba que las seis herramientas estén conectadas al AI Agent y que sus subworkflows existan.
4. Comprueba que el nodo `Responder a Express` esté conectado al flujo de respuesta.
5. Guarda y activa el workflow.
6. Copia la **Production URL** del nodo Webhook.
7. Configura esa URL en `N8N_WEBHOOK_URL` del `.env` de Express. En la configuración local del proyecto debe ser:

```env
N8N_WEBHOOK_URL=http://localhost:5678/webhook/biblioteca-chat
```

No utilices la Test URL para el chat de Express. La Test URL solo sirve para pruebas manuales mientras el workflow está escuchando ejecuciones de prueba.

Después de modificar `.env`, reinicia Express para que lea las variables nuevas.

## 11. Probar la integración de IA

### Comprobaciones iniciales

1. Confirma que MySQL esté saludable: `docker compose ps`.
2. Confirma que Express esté iniciado y responde en `http://localhost:3000/api/v1/health`.
3. Confirma que n8n esté disponible en `http://localhost:5678`.
4. Confirma que el workflow principal esté activo.
5. Inicia sesión en Express con un administrador que tenga el permiso `ai.use` y los permisos de consulta u operación correspondientes.
6. Abre `http://localhost:3000/admin/ai-assistant`.

### Consultas de prueba

Envía estos mensajes al chat:

```text
Busca el libro Cosmos.
Busca libros del autor Gabriel García Márquez.
¿Qué libros tienen ejemplares disponibles?
Busca al cliente José López.
Muéstrame los préstamos activos de la biblioteca.
¿Qué préstamos están vencidos actualmente?
Genera un reporte general de la biblioteca.
¿Cuáles son los 10 libros más solicitados?
Realiza un análisis de la actividad de préstamos de los últimos 30 días.
```

El agente debe responder con datos devueltos por Express. Si no hay registros, debe indicarlo y no inventar resultados.

### Operaciones que requieren confirmación

Prueba una operación con datos reales y válidos, por ejemplo:

```text
Quiero prestar los ejemplares 3 y 5 al cliente 8.
```

El flujo correcto es:

1. n8n llama a Express para preparar la propuesta.
2. Express valida permisos y reglas de negocio y crea una acción pendiente.
3. El chat muestra una tarjeta de confirmación con el detalle de la operación.
4. Antes de confirmar no debe cambiar ningún préstamo ni estado de ejemplar.
5. Al pulsar Confirmar, Express vuelve a validar y ejecuta la operación.
6. La operación y su resultado quedan registrados en auditoría.

También se puede probar:

```text
Quiero registrar la devolución del detalle de préstamo 1. El ejemplar está en buenas condiciones.
Propón cambiar el estado del cliente 8 a inactivo.
```

Verifica los datos de la tarjeta antes de confirmar. Para probar la cancelación, pulsa Cancelar y comprueba que no se haya modificado la información de negocio.

### Revisar ejecuciones en n8n

En n8n abre **Executions** y revisa que el workflow principal haya invocado el subworkflow esperado y que sus nodos Code y HTTP Request terminen correctamente. No compartas capturas o logs que contengan tokens, secretos, cabeceras de autenticación o datos personales.

## 12. Scripts disponibles

| Comando | Descripción |
|---|---|
| `npm run dev` | Ejecuta Express en modo desarrollo con recarga. |
| `npm run build` | Compila TypeScript y copia los recursos de vistas y frontend. |
| `npm start` | Ejecuta la compilación de `dist/`. |
| `npm run typecheck` | Comprueba los tipos TypeScript sin emitir archivos. |
| `npm run db:generate` | Genera una migración Drizzle a partir del esquema. |
| `npm run db:migrate` | Aplica las migraciones pendientes. |
| `npm run db:push` | Sincroniza directamente el esquema; solo recomendado para desarrollo. |
| `npm run db:studio` | Abre Drizzle Studio. |
| `npm run db:seed` | Inserta roles, permisos y valores iniciales. |
| `npm run admin:create -- ...` | Crea una cuenta de administrador. |
| `npm run mock:n8n` | Inicia un simulador local del webhook para pruebas sin n8n real. |

## 13. Estructura principal del proyecto

```text
Biblioteca-digital/
├── drizzle/                 # Migraciones SQL y metadatos Drizzle
├── docs/                    # Documentación técnica del proyecto
├── n8n/
│   ├── workflows/           # Workflows exportables en JSON
│   └── README.md            # Notas específicas de n8n
├── scripts/                 # Scripts de administración y utilidades
├── src/
│   ├── config/              # Entorno, MySQL y n8n
│   ├── database/            # Esquemas y seeders
│   ├── middleware/          # Seguridad, validación y errores
│   ├── modules/              # Módulos y rutas de la aplicación/API
│   ├── routes/               # Rutas web y API
│   ├── types/                # Tipos TypeScript
│   ├── ui/                   # Configuración de módulos de interfaz
│   ├── views/                # Plantillas EJS
│   ├── public/               # Recursos estáticos
│   ├── app.ts
│   └── server.ts
├── .env.example              # Plantilla de variables
├── docker-compose.yml        # MySQL, n8n, sandbox y SearXNG
├── drizzle.config.ts
├── package.json
└── README.md
```

## 14. Seguridad y buenas prácticas

- No subas `.env` al repositorio ni compartas secretos en capturas, conversaciones o logs.
- El repositorio ignora `.env`; conserva `.env.example` sin contraseñas reales.
- Si recibes un ZIP que contiene un `.env` de otra instalación, no lo reutilices: crea el tuyo desde `.env.example`. Si el archivo anterior pudo haber sido compartido, rota sus claves y contraseñas.
- No cambies `N8N_ENCRYPTION_KEY` después de crear credenciales en n8n. Guarda una copia de respaldo segura.
- Utiliza secretos diferentes para sesiones, webhook, servicio, sandbox y cifrado de n8n.
- No expongas MySQL, n8n ni el panel administrativo directamente a Internet sin una configuración de red, TLS y autenticación apropiada.
- En producción utiliza HTTPS, `NODE_ENV=production`, un `APP_URL` HTTPS y configura correctamente el proxy inverso y las cookies seguras.
- La aplicación no debe permitir que n8n acceda directamente a MySQL. Todas las operaciones pasan por Express.
- No confirmes una tarjeta si el cliente, ejemplares, estado o tipo de operación no coinciden con lo solicitado.
- Realiza respaldos de MySQL y del volumen `n8n_data` antes de actualizar o migrar el entorno.

## 15. Solución de problemas

### Express no puede conectarse a MySQL

- Comprueba `docker compose ps` y los logs de MySQL.
- Verifica que `DB_HOST=127.0.0.1` y `DB_PORT=3307` cuando Express se ejecuta en el equipo anfitrión.
- Comprueba que `DB_NAME`, `DB_USER` y `DB_PASSWORD` coincidan con `MYSQL_DATABASE`, `MYSQL_USER` y `MYSQL_PASSWORD`.
- Espera a que el healthcheck de MySQL indique que está saludable.
- Recuerda que las variables de inicialización no modifican un volumen de MySQL ya creado.

### n8n no puede conectarse a Express

- Desde el contenedor n8n, `localhost` no representa el equipo anfitrión.
- Utiliza `N8N_API_BASE_URL=http://host.docker.internal:3000` cuando Express corre fuera de Docker.
- Comprueba que Express esté escuchando en el puerto configurado.
- Revisa la credencial `Biblioteca Servicio` y que su valor coincida exactamente con `N8N_SERVICE_SECRET`.
- Revisa el encabezado `X-Delegation-Token`; debe provenir de la ejecución del workflow principal.

### El chat indica que n8n no está configurado

- Comprueba `N8N_WEBHOOK_URL` y `N8N_SERVICE_SECRET` en `.env`.
- Verifica que `N8N_WEBHOOK_URL` sea la Production URL del webhook activo.
- Reinicia Express después de modificar `.env`.

### n8n responde 401 o 403

- Para el Webhook, verifica la credencial `Webhook Biblioteca Auth`: `Authorization` debe contener `Bearer ` seguido del valor de `N8N_WEBHOOK_TOKEN`.
- Para las llamadas de n8n a Express, verifica `X-Service-Token` y `N8N_SERVICE_SECRET`.
- Comprueba que el administrador tenga los permisos requeridos y que la conversación siga activa.

### El webhook devuelve 404

- Confirma que el workflow principal esté activo.
- Usa la Production URL `/webhook/biblioteca-chat`, no `/webhook-test/...`.
- Revisa que la ruta del nodo Webhook sea `biblioteca-chat`.

### Error de JSON Body en un HTTP Request

- En los workflows 03 y 04 revisa que el cuerpo se configure en modo expresión.
- Usa `{{ $json.body }}` como objeto JSON; no lo conviertas a texto ni lo encierres entre comillas.
- Activa Send Body únicamente cuando el método sea POST.
- Los workflows de consulta GET no necesitan cuerpo.

### n8n muestra un error de encryption key

- Mantén la misma `N8N_ENCRYPTION_KEY` que se utilizó cuando se guardaron las credenciales.
- Si cambiaste o perdiste la clave, n8n puede no ser capaz de descifrar las credenciales existentes. Recupera la clave original desde tu respaldo; no elimines el volumen como primer intento.

### Un workflow solo ejecuta el nodo disparador

- Abre el workflow y revisa que `When Executed by Another Workflow` esté conectado al siguiente nodo.
- Guarda el workflow y verifica que el nodo Code y el HTTP Request estén conectados en el orden esperado.
- Revisa **Executions** para identificar el primer nodo que falla.

## 16. Documentación adicional

- `n8n/README.md`: importación, credenciales y pruebas de workflows.
- `docs/ai-assistant.md`: contrato del chat, webhook, memoria, acciones pendientes y confirmaciones.
- `docs/ai-integration-stage-9.md`: endpoints para herramientas, permisos y pruebas de extremo a extremo.
- `docs/backend-api.md`: rutas y contratos del backend.
- `docs/database.md`: modelo de datos y reglas de la base de datos.
- `docs/admin-ui.md`: interfaces administrativas y rutas web.

