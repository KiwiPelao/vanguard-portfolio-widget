# Configuración de Google Drive OAuth 2.0 (3 minutos)

El widget funciona **100 % offline-first desde el primer instante** con tu cartera precargada (`44/27/11/10/8`). Si deseas sincronizar `Fondos/portfolio.json` automáticamente entre **Windows 11 (Fase 1)** y **Android (Fase 2)**, necesitas crear un **Client ID OAuth 2.0 gratuito** en tu propia cuenta de Google Cloud.

> No tiene coste, no requiere tarjeta de crédito ni servidores externos: el widget se autentica directamente desde tu ordenador contra Google con **OAuth 2.0 + PKCE**.

## Paso 1: Crear un proyecto en Google Cloud Console

1. Entra en [Google Cloud Console](https://console.cloud.google.com/).
2. Pulsa el selector de proyectos (arriba a la izquierda) → **Nuevo proyecto**.
3. Llámalo `Vanguard Portfolio Widget` y pulsa **Crear**.

## Paso 2: Habilitar la API de Google Drive

1. Ve a **APIs y servicios → Biblioteca**.
2. Busca **Google Drive API**.
3. Pulsa **Habilitar**.

## Paso 3: Configurar la pantalla de consentimiento OAuth

1. Ve a **APIs y servicios → Pantalla de consentimiento de OAuth** (o **Google Auth Platform → Branding / Audience**).
2. Selecciona **Externo** (si usas cuenta personal `@gmail.com`) y completa:
   - Nombre de la aplicación: `Vanguard Portfolio Widget`
   - Correo de asistencia y contacto: tu correo `@gmail.com`.
3. En **Público / Usuarios de prueba**, añade tu propia dirección `@gmail.com`.
4. En **Acceso a los datos (Scopes)**, añade únicamente el permiso mínimo:
   - `https://www.googleapis.com/auth/drive.file` *(solo accede a los archivos creados o abiertos por esta app, nunca al resto de tu Drive)*.

## Paso 4: Crear el Client ID para Windows 11 (Escritorio)

1. Ve a **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**.
2. Tipo de aplicación: **Aplicación de escritorio** (*Desktop app*).
3. Nombre: `Vanguard Widget Windows 11`.
4. Pulsa **Crear** y copia el **ID de cliente** (termina en `.apps.googleusercontent.com`).
   *(En aplicaciones nativas con PKCE no se requiere ni se debe exponer el Client Secret; aunque Google lo muestre, el widget en Rust usa el flujo PKCE seguro sin secreto incrustado).*

## Paso 5: Conectar el widget

1. Abre el widget → icono de **Ajustes (⚙)** → pestaña **Google Drive**.
2. Pega tu **Client ID**.
3. Comprueba que el **ID de carpeta** es `1KUNz_tJOzgFGZ9WaGw9mleyukMwCx789` (tu carpeta `Fondos/`).
4. Pulsa **Conectar Google Drive**. Se abrirá tu navegador para autorizar el acceso y volverá automáticamente a `http://127.0.0.1:<puerto>/callback`.

---

## Nota para acceso a un `portfolio.json` creado fuera de la app

Como el scope `drive.file` es muy restrictivo por seguridad:
- Si `portfolio.json` fue creado manualmente o por otra herramienta, el widget usará `drive.file` para crear/actualizar el archivo **gestionado por el widget** dentro de `Fondos/portfolio.json`.
- Si deseas que la app lea directamente un archivo `portfolio.json` subido previamente desde Drive web sin recrearlo, selecciona `https://www.googleapis.com/auth/drive` (solo lectura/escritura personal bajo tu propia credencial) o deja que el widget suba su versión una primera vez y Android (Fase 2) lea ese mismo `fileId`.

## Fase 2 (Android)

Cuando construyamos el widget Android, añadiremos en este mismo proyecto de Google Cloud un segundo ID de cliente de tipo **Android**, indicando:
- **Nombre del paquete**: `com.vanguard.portfoliowidget`
- **Huella SHA-1** de firma del APK.
Así ambos dispositivos compartirán exactamente el mismo archivo `Fondos/portfolio.json`.
