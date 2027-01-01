# Verificación gratuita de desarrollador Android (`0 €`) — Sin bloqueos de Play Protect

A partir de **Android `v1.1.0` (`android-v1.1.0`)**, la app **ya NO declara el permiso sensible `REQUEST_INSTALL_PACKAGES`** ni incluye `FileProvider` (las actualizaciones se abren directamente en el navegador del sistema desde *Ajustes → Versión*). Eso reduce drásticamente las alertas de tipo «instalador / dropper» de Google Play Protect.

Para eliminar también cualquier aviso de *«desarrollador no verificado»* durante el despliegue de **Android Developer Verification** (2026–2027) **sin pagar los 25 $ de Google Play Console**, puedes registrar la firma de tus APKs gratis una sola vez.

## Datos públicos de nuestra keystore oficial (CI)

Estos valores son **públicos** (no son contraseñas ni claves privadas) y corresponden a la keystore almacenada en *GitHub Actions Secrets*:

| Campo | Valor exacto |
| :--- | :--- |
| **Nombre del paquete (`applicationId`)** | `com.vanguard.portfoliowidget` |
| **Huella digital SHA-1** | `D1:7C:B7:D6:AD:61:15:FD:C2:1D:C7:9E:16:C6:7B:DF:7D:9C:0C:F5` |
| **Huella digital SHA-256** | `4E:1B:21:CD:E9:B3:78:E5:31:65:06:25:C4:3E:74:AE:63:8F:F4:50:0D:9A:0B:73:5F:29:52:90:2A:8D:A7:84` |

## Pasos únicos (cuenta gratuita *Limited Distribution*, hasta 20 dispositivos)

1. Entra en [Android Developer Verification](https://developer.android.com/developer-verification) con tu cuenta de Google.
2. Elige **Android Developer Console** (para apps distribuidas fuera de Google Play) y selecciona el tipo de cuenta gratuita **Limited Distribution** (*0 €*, orientada a uso personal/familiar/beta, hasta **20 dispositivos**).
3. Completa la verificación de identidad solicitada por Google (sin coste de registro).
4. Registra la aplicación indicando:
   - **Nombre del paquete:** `com.vanguard.portfoliowidget`
   - **Clave de firma (SHA-1 / SHA-256):** los dos valores de la tabla superior.
5. **Listo.** Todas las futuras compilaciones publicadas por GitHub Actions (`android-v*`) se firman automáticamente con la misma keystore, así que pasarán la verificación sin volver a registrar nada.

> [!TIP]
> Si en algún momento prefieres distribución automática desde Play Store sin descargar APKs (hasta 100 familiares y actualizaciones automáticas en segundo plano), también puedes abrir **Google Play Console** (25 $ pago único) y usar la pista **Pruebas internas** (*Internal Testing*), que no requiere revisión ni el requisito de 12 testers × 14 días.
