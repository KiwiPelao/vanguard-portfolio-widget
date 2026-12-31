# Configuración de Google Drive privado (`appDataFolder`) — Windows + Android

A partir de **Windows `v1.3.0`** y **Android `v1.0.0`**, cada miembro de tu familia inicia sesión con **su propia cuenta de Google** y sus carteras (`portfolio.json` v2) se guardan en el espacio privado oculto **`appDataFolder`** de su propio Google Drive.

- **Aislamiento total:** Nadie puede ver, leer ni pisar las carteras de los demás familiares.
- **Sin coste ni servidor propio:** Scope **no sensible** (`https://www.googleapis.com/auth/drive.appdata`), sin tarjeta de crédito y hasta 100 usuarios de prueba gratis.
- **Sin bloqueos:** También puedes usar **Exportar / Importar `portfolio.json`** desde *Ajustes → Drive* sin conectar Google Cloud.

---

## Paso 1: Crear 1 único proyecto gratuito en Google Cloud Console

1. Entra en [Google Cloud Console](https://console.cloud.google.com/) con tu cuenta de Google.
2. Arriba a la izquierda → **Nuevo proyecto** → llámalo `Vanguard Portfolio Widget` → **Crear**.
3. Ve a **APIs y servicios → Biblioteca**, busca **Google Drive API** y pulsa **Habilitar**.

## Paso 2: Configurar la pantalla de consentimiento OAuth

1. Ve a **APIs y servicios → Pantalla de consentimiento de OAuth** (o **Google Auth Platform → Branding / Audience**).
2. Tipo: **Externo**, nombre `Vanguard Portfolio Widget` y tu correo como contacto.
3. En **Usuarios de prueba** (*Test users*), añade tu Gmail y los Gmail de tus familiares.
4. En **Acceso a los datos (Scopes)**, añade únicamente:
   - `https://www.googleapis.com/auth/drive.appdata` *(no sensible)*
   - `email`

## Paso 3: Credencial para Android (`v1.0.0`, cero secretos)

1. Ve a **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**.
2. Tipo de aplicación: **Android**.
3. Rellena exactamente estos dos valores (el SHA-1 corresponde a la keystore oficial con la que GitHub Actions firma los APKs):
   - **Nombre del paquete:** `com.vanguard.portfoliowidget`
   - **Huella digital del certificado SHA-1:** `D1:7C:B7:D6:AD:61:15:FD:C2:1D:C7:9E:16:C6:7B:DF:7D:9C:0C:F5`
4. Pulsa **Crear**. *Listo: Android ya puede sincronizar en 1 toque con `AuthorizationClient` sin introducir ninguna clave en el móvil.*

## Paso 4: Credencial para Windows 11 (`v1.3.0+`)

1. En **Credenciales → Crear credenciales → ID de cliente de OAuth**, elige **Aplicación de escritorio** (*Desktop app*).
2. Copia el **Client ID** y el **Client Secret**.
3. **Opción cómoda para toda la familia (1 clic sin pegar nada):** en tu repositorio GitHub → *Settings → Secrets and variables → Actions*, añade dos secretos:
   - `GOOGLE_OAUTH_DESKTOP_CLIENT_ID`
   - `GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET`
   *(En la siguiente compilación de Windows quedarán inyectados en el binario de forma segura y tu familia solo pulsará **«Conectar con Google»**.)*
4. **Opción manual:** también puedes pegarlos en *Ajustes → Drive → Credenciales OAuth de escritorio* (se guardan únicamente en `%APPDATA%` de tu PC).

---

> [!NOTE]
> Cuando la app esté en modo *En prueba*, Google puede pedir reautenticación periódica en clientes de escritorio. Al usar únicamente scopes no sensibles (`drive.appdata`), las credenciales de Android y Windows funcionan aisladas por cuenta sin requerir carpetas ni IDs manuales.
