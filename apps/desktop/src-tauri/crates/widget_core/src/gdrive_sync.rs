use crate::cache::{resolve_config_conflict, LocalStorage};
use crate::types::{
    parse_or_migrate_config, DriveSyncStatus, DriveTokens, PortfolioConfigV2, WidgetError,
    PORTFOLIO_FILENAME,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::Utc;
use rand::RngCore;
use reqwest::multipart::{Form, Part};
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::time::{timeout, Duration};

const OAUTH_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const OAUTH_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const DRIVE_FILES_URL: &str = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_URL: &str = "https://www.googleapis.com/upload/drive/v3/files";
const OAUTH_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata email";

pub fn embedded_oauth_credentials() -> Option<(String, Option<String>)> {
    let cid = option_env!("GOOGLE_OAUTH_DESKTOP_CLIENT_ID")
        .map(str::trim)
        .filter(|s| !s.is_empty())?;
    let secret = option_env!("GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    Some((cid.to_string(), secret))
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: i64,
}

pub struct PkcePair {
    pub verifier: String,
    pub challenge: String,
}

pub fn generate_pkce() -> PkcePair {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(digest);
    PkcePair { verifier, challenge }
}

pub fn build_auth_url(client_id: &str, redirect_uri: &str, challenge: &str, state: &str) -> String {
    format!(
        "{OAUTH_AUTH_URL}?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&code_challenge={}&code_challenge_method=S256&state={}",
        urlencoding::encode(client_id),
        urlencoding::encode(redirect_uri),
        urlencoding::encode(OAUTH_SCOPE),
        urlencoding::encode(challenge),
        urlencoding::encode(state),
    )
}

pub async fn run_oauth_pkce_flow<F>(
    client_id: &str,
    client_secret: Option<&str>,
    open_browser: F,
) -> Result<DriveTokens, WidgetError>
where
    F: FnOnce(&str) -> Result<(), String>,
{
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| WidgetError::Drive(format!("No se pudo abrir puerto loopback: {e}")))?;
    let port = listener
        .local_addr()
        .map_err(|e| WidgetError::Drive(e.to_string()))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let pkce = generate_pkce();
    let mut state_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut state_bytes);
    let state = URL_SAFE_NO_PAD.encode(state_bytes);

    let auth_url = build_auth_url(client_id, &redirect_uri, &pkce.challenge, &state);
    open_browser(&auth_url)
        .map_err(|e| WidgetError::Drive(format!("No se pudo abrir el navegador: {e}")))?;

    let (mut socket, _) = timeout(Duration::from_secs(180), listener.accept())
        .await
        .map_err(|_| {
            WidgetError::Drive("Tiempo agotado esperando autorización en el navegador.".to_string())
        })?
        .map_err(|e| WidgetError::Drive(e.to_string()))?;

    let mut buf = [0u8; 4096];
    let n = socket
        .read(&mut buf)
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    let req_text = String::from_utf8_lossy(&buf[..n]);
    let first_line = req_text.lines().next().unwrap_or("");
    let path_and_query = first_line.split_whitespace().nth(1).unwrap_or("");

    let query = path_and_query.split_once('?').map(|(_, q)| q).unwrap_or("");
    let mut code: Option<String> = None;
    let mut returned_state: Option<String> = None;

    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            let decoded = urlencoding::decode(v).unwrap_or_default().into_owned();
            if k == "code" {
                code = Some(decoded);
            } else if k == "state" {
                returned_state = Some(decoded);
            }
        }
    }

    let html_ok = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n\
        <html><body style='background:#000;color:#fff;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh'>\
        <div style='text-align:center'><h2 style='color:#30D158'>Google Drive privado conectado</h2><p>Tus carteras se guardan aisladas en tu propia cuenta (appDataFolder). Ya puedes cerrar esta pestaña.</p></div></body></html>";
    let _ = socket.write_all(html_ok.as_bytes()).await;

    if returned_state.as_deref() != Some(state.as_str()) {
        return Err(WidgetError::Drive(
            "Estado OAuth inválido (CSRF check fallido).".to_string(),
        ));
    }
    let auth_code = code.ok_or_else(|| {
        WidgetError::Drive("Google no devolvió código de autorización.".to_string())
    })?;

    let http = Client::new();
    let mut form_params = vec![
        ("client_id", client_id),
        ("code", auth_code.as_str()),
        ("code_verifier", pkce.verifier.as_str()),
        ("redirect_uri", redirect_uri.as_str()),
        ("grant_type", "authorization_code"),
    ];
    if let Some(secret) = client_secret.filter(|s| !s.trim().is_empty()) {
        form_params.push(("client_secret", secret.trim()));
    }

    let resp = http
        .post(OAUTH_TOKEN_URL)
        .form(&form_params)
        .send()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(WidgetError::Drive(format!(
            "Error intercambiando token: {body}"
        )));
    }

    let tok: TokenResponse = resp
        .json()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;

    let email = fetch_user_email(&http, &tok.access_token).await.ok();
    let expires_at_epoch = Utc::now().timestamp() + tok.expires_in - 60;

    Ok(DriveTokens {
        client_id: client_id.to_string(),
        client_secret: client_secret
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        folder_id: None,
        file_id: None,
        email,
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        expires_at_epoch,
        last_synced_at: None,
    })
}

async fn refresh_if_needed(
    http: &Client,
    storage: &LocalStorage,
    mut tokens: DriveTokens,
) -> Result<DriveTokens, WidgetError> {
    if Utc::now().timestamp() < tokens.expires_at_epoch {
        return Ok(tokens);
    }
    let refresh = tokens.refresh_token.clone().ok_or_else(|| {
        WidgetError::Drive("Sesión expirada; vuelve a conectar Google Drive.".to_string())
    })?;

    let embedded_secret = embedded_oauth_credentials().and_then(|(_, s)| s);
    let active_secret = tokens.client_secret.as_deref().or(embedded_secret.as_deref());

    let mut form_params = vec![
        ("client_id", tokens.client_id.as_str()),
        ("refresh_token", refresh.as_str()),
        ("grant_type", "refresh_token"),
    ];
    if let Some(secret) = active_secret.filter(|s| !s.trim().is_empty()) {
        form_params.push(("client_secret", secret.trim()));
    }

    let resp = http
        .post(OAUTH_TOKEN_URL)
        .form(&form_params)
        .send()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(WidgetError::Drive(format!(
            "No se pudo renovar el token: {body}"
        )));
    }

    let refreshed: TokenResponse = resp
        .json()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    tokens.access_token = refreshed.access_token;
    if let Some(rt) = refreshed.refresh_token {
        tokens.refresh_token = Some(rt);
    }
    tokens.expires_at_epoch = Utc::now().timestamp() + refreshed.expires_in - 60;
    storage.save_drive_tokens(&tokens)?;
    Ok(tokens)
}

async fn fetch_user_email(http: &Client, access_token: &str) -> Result<String, WidgetError> {
    let resp = http
        .get("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    let val: Value = resp
        .json()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    val.pointer("/user/emailAddress")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| WidgetError::Drive("Email no disponible".to_string()))
}

async fn find_portfolio_file(
    http: &Client,
    access_token: &str,
) -> Result<Option<String>, WidgetError> {
    let query = format!("name='{PORTFOLIO_FILENAME}' and trashed=false");
    let resp = http
        .get(DRIVE_FILES_URL)
        .query(&[
            ("spaces", "appDataFolder"),
            ("q", query.as_str()),
            ("fields", "files(id,name,modifiedTime)"),
            ("pageSize", "1"),
        ])
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(WidgetError::Drive(format!(
            "Error buscando portfolio.json en appDataFolder: {body}"
        )));
    }
    let val: Value = resp
        .json()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    Ok(val
        .pointer("/files/0/id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string()))
}

async fn download_portfolio(
    http: &Client,
    access_token: &str,
    file_id: &str,
) -> Result<PortfolioConfigV2, WidgetError> {
    let url = format!("{DRIVE_FILES_URL}/{file_id}?alt=media");
    let resp = http
        .get(&url)
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(WidgetError::Drive(format!(
            "Error descargando portfolio.json: {body}"
        )));
    }
    let text = resp
        .text()
        .await
        .map_err(|e| WidgetError::Drive(e.to_string()))?;
    let (cfg, _) = parse_or_migrate_config(&text)?;
    Ok(cfg)
}

async fn upload_portfolio(
    http: &Client,
    access_token: &str,
    existing_file_id: Option<&str>,
    cfg: &PortfolioConfigV2,
) -> Result<String, WidgetError> {
    let json_bytes = serde_json::to_vec_pretty(cfg)?;
    if let Some(fid) = existing_file_id {
        let url = format!("{DRIVE_UPLOAD_URL}/{fid}?uploadType=media");
        let resp = http
            .patch(&url)
            .bearer_auth(access_token)
            .header("Content-Type", "application/json")
            .body(json_bytes)
            .send()
            .await
            .map_err(|e| WidgetError::Drive(e.to_string()))?;
        if !resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(WidgetError::Drive(format!(
                "Error actualizando portfolio.json: {body}"
            )));
        }
        Ok(fid.to_string())
    } else {
        let metadata = serde_json::json!({
            "name": PORTFOLIO_FILENAME,
            "parents": ["appDataFolder"],
            "mimeType": "application/json"
        });
        let meta_part = Part::text(metadata.to_string())
            .mime_str("application/json")
            .map_err(|e| WidgetError::Drive(e.to_string()))?;
        let media_part = Part::bytes(json_bytes)
            .mime_str("application/json")
            .map_err(|e| WidgetError::Drive(e.to_string()))?;
        let form = Form::new()
            .part("metadata", meta_part)
            .part("media", media_part);

        let url = format!("{DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id");
        let resp = http
            .post(&url)
            .bearer_auth(access_token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| WidgetError::Drive(e.to_string()))?;
        if !resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(WidgetError::Drive(format!(
                "Error creando portfolio.json en appDataFolder: {body}"
            )));
        }
        let val: Value = resp
            .json()
            .await
            .map_err(|e| WidgetError::Drive(e.to_string()))?;
        val.get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| {
                WidgetError::Drive("Drive no devolvió fileId al crear portfolio.json".to_string())
            })
    }
}

pub async fn sync_portfolio_with_drive(
    storage: &LocalStorage,
    direction: &str,
) -> Result<(DriveSyncStatus, PortfolioConfigV2), WidgetError> {
    let raw_tokens = storage
        .load_drive_tokens()
        .ok_or_else(|| WidgetError::Drive("Google Drive no está conectado.".to_string()))?;
    let http = Client::new();
    let mut tokens = refresh_if_needed(&http, storage, raw_tokens).await?;
    let local_cfg = storage.load_config();

    let mut file_id = tokens.file_id.clone();
    if file_id.is_none() {
        file_id = find_portfolio_file(&http, &tokens.access_token).await?;
    }

    let final_cfg = match (direction, file_id.clone()) {
        ("upload", existing) => {
            let fid = upload_portfolio(
                &http,
                &tokens.access_token,
                existing.as_deref(),
                &local_cfg,
            )
            .await?;
            file_id = Some(fid);
            local_cfg
        }
        ("download", Some(fid)) => {
            storage.backup_config(&local_cfg)?;
            let remote_cfg = download_portfolio(&http, &tokens.access_token, &fid).await?;
            storage.save_config(&remote_cfg)?;
            remote_cfg
        }
        ("download", None) => {
            return Err(WidgetError::Drive(
                "No existe portfolio.json en el espacio privado de esta cuenta Google."
                    .to_string(),
            ));
        }
        (_, Some(fid)) => {
            let remote_cfg = download_portfolio(&http, &tokens.access_token, &fid).await?;
            let (winner, _) = resolve_config_conflict(&local_cfg, &remote_cfg);
            if winner == "remote" {
                storage.backup_config(&local_cfg)?;
                storage.save_config(&remote_cfg)?;
                remote_cfg
            } else {
                upload_portfolio(&http, &tokens.access_token, Some(&fid), &local_cfg).await?;
                local_cfg
            }
        }
        (_, None) => {
            let fid = upload_portfolio(&http, &tokens.access_token, None, &local_cfg).await?;
            file_id = Some(fid);
            local_cfg
        }
    };

    let now_iso = Utc::now().to_rfc3339();
    tokens.file_id = file_id.clone();
    tokens.last_synced_at = Some(now_iso.clone());
    storage.save_drive_tokens(&tokens)?;

    let has_embedded = embedded_oauth_credentials().is_some();
    let status = DriveSyncStatus {
        connected: true,
        email: tokens.email,
        client_id: tokens.client_id,
        has_client_secret: tokens.client_secret.is_some() || has_embedded,
        has_embedded_oauth: has_embedded,
        storage_mode: "appDataFolder".to_string(),
        file_id,
        last_synced_at: Some(now_iso),
        state: "synced".to_string(),
        message: Some("Sincronizado en tu Drive privado (appDataFolder).".to_string()),
    };

    Ok((status, final_cfg))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_pkce_and_appdata_auth_url() {
        let pkce = generate_pkce();
        assert!(pkce.verifier.len() >= 43);
        assert!(pkce.challenge.len() >= 43);
        let url = build_auth_url(
            "test-client.apps.googleusercontent.com",
            "http://127.0.0.1:4242/callback",
            &pkce.challenge,
            "xyz",
        );
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("drive.appdata"));
    }
}
