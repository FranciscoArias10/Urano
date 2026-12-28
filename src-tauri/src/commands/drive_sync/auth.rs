//! Google sign-in (OAuth 2.0 + PKCE on a loopback port) and access-token refresh.

use super::*;

pub(super) fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Dark page with the Urano logo served to the browser once Google redirects back to the
/// loopback server (success: "¡Sesión iniciada en Urano!…"; failure: the OAuth error).
pub(super) fn oauth_result_page(success: bool, error: Option<&str>) -> String {
    const TEMPLATE: &str = r##"<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Urano · {{TITLE}}</title>
  <style>
    body { background: #141416; color: #e5e5e5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
    .card { background: #1c1c1f; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 16px; padding: 40px 48px; text-align: center; box-shadow: 0 24px 48px rgba(0, 0, 0, 0.6); max-width: 440px; animation: pop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); }
    @keyframes pop { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }
    .logo { width: 76px; height: 76px; margin: 0 auto 18px; display: block; filter: drop-shadow(0 10px 24px rgba(234, 88, 12, 0.35)); }
    h1 { font-size: 22px; font-weight: 600; margin: 0 0 12px; color: #ffffff; }
    p { font-size: 14px; line-height: 1.5; color: #9e9ea7; margin: 0; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 20px; font-size: 12px; font-weight: 500; margin-top: 24px; background: {{BADGE_BG}}; color: {{BADGE_FG}}; }
  </style>
</head>
<body>
  <div class="card">
    <svg class="logo" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Urano">
      <defs>
        <linearGradient id="uranoFacetTop" x1="50" y1="8" x2="32" y2="42" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ff8c42"/><stop offset="100%" stop-color="#ea580c"/></linearGradient>
        <linearGradient id="uranoFacetRight" x1="50" y1="8" x2="78" y2="38" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#fba160"/><stop offset="100%" stop-color="#d9480f"/></linearGradient>
        <linearGradient id="uranoFacetCenter" x1="32" y1="42" x2="68" y2="62" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ffd166"/><stop offset="50%" stop-color="#f97316"/><stop offset="100%" stop-color="#c2410c"/></linearGradient>
        <linearGradient id="uranoFacetLeft" x1="16" y1="48" x2="42" y2="78" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ea580c"/><stop offset="100%" stop-color="#9a3412"/></linearGradient>
        <linearGradient id="uranoFacetBottomRight" x1="78" y1="38" x2="52" y2="92" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#d9480f"/><stop offset="100%" stop-color="#7c2d12"/></linearGradient>
        <linearGradient id="uranoFacetBottom" x1="42" y1="78" x2="52" y2="92" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#9a3412"/><stop offset="100%" stop-color="#431407"/></linearGradient>
      </defs>
      <circle cx="50" cy="50" r="28" fill="#f97316" opacity="0.22"/>
      <g>
        <polygon points="50,8 24,34 35,46 50,38" fill="url(#uranoFacetTop)" stroke="#ffb27d" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="50,8 50,38 72,42 80,26" fill="url(#uranoFacetRight)" stroke="#ffc49b" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="50,38 35,46 44,66 65,60 72,42" fill="url(#uranoFacetCenter)" stroke="#ffe49e" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="24,34 14,56 30,70 35,46" fill="url(#uranoFacetLeft)" stroke="#f97316" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="80,26 72,42 86,60 88,44" fill="#c2410c" stroke="#f97316" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="72,42 65,60 52,92 86,60" fill="url(#uranoFacetBottomRight)" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="35,46 30,70 52,92 44,66" fill="#9a3412" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="44,66 52,92 65,60" fill="url(#uranoFacetBottom)" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="50,42 42,48 48,58 56,52" fill="#fff7ed" opacity="0.65"/>
      </g>
    </svg>
    <h1>{{TITLE}}</h1>
    <p>{{BODY}}</p>
    <div class="badge">{{BADGE}}</div>
  </div>
  {{SCRIPT}}
</body>
</html>"##;

    if success {
        TEMPLATE
            .replace("{{TITLE}}", "¡Sesión iniciada en Urano!")
            .replace(
                "{{BODY}}",
                "Tu cuenta de Google ha sido conectada con éxito. Ya puedes cerrar esta ventana y volver a la aplicación.",
            )
            .replace("{{BADGE}}", "✓ Sesión lista para sincronizar")
            .replace("{{BADGE_BG}}", "rgba(68, 207, 110, 0.12)")
            .replace("{{BADGE_FG}}", "#44cf6e")
            .replace(
                "{{SCRIPT}}",
                "<script>setTimeout(function () { try { window.close(); } catch (e) {} }, 3500);</script>",
            )
    } else {
        let badge = match error {
            Some(code) => format!("✕ {}", html_escape(code)),
            None => "✕ Sin código de autorización".to_string(),
        };
        TEMPLATE
            .replace("{{TITLE}}", "No se pudo iniciar sesión")
            .replace(
                "{{BODY}}",
                "Google no autorizó el acceso a Urano. Cierra esta ventana y vuelve a intentarlo desde la aplicación.",
            )
            .replace("{{BADGE}}", &badge)
            .replace("{{BADGE_BG}}", "rgba(251, 70, 76, 0.12)")
            .replace("{{BADGE_FG}}", "#fb464c")
            .replace("{{SCRIPT}}", "")
    }
}

pub(super) fn generate_pkce() -> (String, String) {
    let mut random_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut random_bytes);
    let verifier = URL_SAFE_NO_PAD.encode(random_bytes);

    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());

    (verifier, challenge)
}

/* ============================================================================
   OAuth Token Management & Silent Refresh
   ============================================================================ */

/// Keeps Google's raw error body readable without dumping megabytes into the UI/log.
pub(super) fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        let preview: String = text.chars().take(max).collect();
        format!("{}…", preview)
    }
}

/// Builds an error string that always carries the HTTP status (so callers can detect a
/// 401 and retry after refreshing the token) plus the exact body returned by Google.
pub(super) async fn response_error(context: &str, resp: reqwest::Response) -> String {
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    let body = body.trim();
    if body.is_empty() {
        format!("{} (HTTP {})", context, status.as_u16())
    } else {
        format!(
            "{} (HTTP {}): {}",
            context,
            status.as_u16(),
            truncate_chars(body, 1200)
        )
    }
}

/// True when Google rejected the access token (expired/revoked) and a refresh + retry is
/// worth attempting. Permission errors (403) are deliberately not retried.
pub(super) fn is_auth_error(error: &str) -> bool {
    let lower = error.to_lowercase();
    error.contains("(HTTP 401)")
        || lower.contains("401 unauthorized")
        || lower.contains("invalid credentials")
        || lower.contains("invalid authentication credentials")
        || lower.contains("unauthenticated")
}

/// Error returned by a pass stopped by a sign-out. The frontend compares it literally
/// (`SESSION_CLOSED` in `syncStore.ts`).
pub(super) const SESSION_CLOSED: &str = "SESSION_CLOSED";

/// Number of sign-outs so far, so work started before one can notice it.
static SIGN_OUTS: AtomicU64 = AtomicU64::new(0);

/// Error of a sign-in abandoned because another one started or finished. The frontend compares
/// it literally (`LOGIN_REPLACED` in `syncStore.ts`).
const LOGIN_REPLACED: &str = "LOGIN_REPLACED";

/// Number of the latest sign-in attempt. Closing the browser page cannot be detected, so the
/// user may ask for a new page at any time and the attempt still waiting gives up.
static LOGIN_ATTEMPT: AtomicU64 = AtomicU64::new(0);

/// Remembers the session a sync pass started with. The pass keeps its access token in memory,
/// so without this it would go on uploading after the user signs out.
#[derive(Clone, Copy)]
pub(super) struct SessionGuard(u64);

impl SessionGuard {
    pub(super) fn current() -> Self {
        Self(SIGN_OUTS.load(Ordering::SeqCst))
    }

    pub(super) fn is_closed(self) -> bool {
        self.0 != SIGN_OUTS.load(Ordering::SeqCst)
    }

    pub(super) fn check(self) -> Result<(), String> {
        if self.is_closed() {
            Err(SESSION_CLOSED.to_string())
        } else {
            Ok(())
        }
    }
}

pub(super) async fn ensure_valid_token_impl(app: &AppHandle, force_refresh: bool) -> Result<String, String> {
    let session = SessionGuard::current();
    let auth_path = get_auth_file_path(app);
    if !auth_path.exists() {
        let legacy_path = get_legacy_tokens_path();
        if let Ok(content) = fs::read_to_string(&legacy_path) {
            if serde_json::from_str::<StoredTokens>(&content).is_ok() {
                let _ = fs::write(&auth_path, content);
                let _ = fs::remove_file(&legacy_path);
            }
        }
    }

    let mut stored: StoredTokens = token_store::load(&auth_path)
        .map_err(|err| {
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?
        .ok_or_else(|| {
            let err = "No se ha iniciado sesión en Google Drive".to_string();
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    let now = Utc::now().timestamp();
    if !force_refresh && now < stored.expires_at - 60 {
        return Ok(stored.access_token);
    }

    let refresh_token = stored
        .refresh_token
        .as_ref()
        .filter(|token| !token.trim().is_empty())
        .ok_or_else(|| {
            let err = "No hay refresh token disponible. Inicie sesión nuevamente.".to_string();
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?
        .clone();

    // If the stored client credentials are empty (older login or a changed .env), fall
    // back to the environment / project-root .env.
    if stored.client_id.trim().is_empty() || stored.client_secret.trim().is_empty() {
        let (client_id, client_secret) = resolve_credentials();
        if client_id.trim().is_empty() || client_secret.trim().is_empty() {
            return Err("Credenciales de Google OAuth no configuradas. Por favor configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en .env".to_string());
        }
        stored.client_id = client_id;
        stored.client_secret = client_secret;
    }

    let client = build_http_client()?;
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", stored.client_id.as_str()),
            ("client_secret", stored.client_secret.as_str()),
            ("refresh_token", refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error contactando servidor de Google: {}", e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !resp.status().is_success() {
        let err = response_error("Google rechazó la renovación de sesión", resp).await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }

    #[derive(Deserialize)]
    struct RefreshResp {
        access_token: String,
        expires_in: i64,
    }

    let ref_data: RefreshResp = resp.json().await.map_err(|e| {
        let err = format!("Error leyendo la respuesta de renovación de Google: {}", e);
        eprintln!("[Drive Sync Error] {}", err);
        err
    })?;
    stored.access_token = ref_data.access_token.clone();
    stored.expires_at = now + ref_data.expires_in;

    // Signed out while Google was answering: saving now would bring the session back.
    session.check()?;
    let _ = token_store::save(&auth_path, &stored);

    Ok(stored.access_token)
}

/// Returns a valid access token, refreshing it with the stored refresh token when it has
/// expired (or is about to expire).
pub async fn ensure_valid_token(app: &AppHandle) -> Result<String, String> {
    ensure_valid_token_impl(app, false).await
}

/// Forces a refresh even when `expires_at` still looks valid. Used after a 401: the token
/// can be revoked before its advertised expiry.
pub async fn refresh_access_token(app: &AppHandle) -> Result<String, String> {
    ensure_valid_token_impl(app, true).await
}

/* ============================================================================
   Tauri Commands
   ============================================================================ */

/// Give the user up to five minutes to finish the consent screen before freeing the port.
const OAUTH_TIMEOUT_SECS: u64 = 300;

/// Waits for Google to redirect the browser back to `server` and returns the authorization
/// code. Gives up on timeout or when a newer sign-in attempt starts.
fn wait_for_auth_code(server: &Server, expected_state: &str, attempt: u64) -> Result<String, String> {
    let deadline = Instant::now() + Duration::from_secs(OAUTH_TIMEOUT_SECS);
    loop {
        if LOGIN_ATTEMPT.load(Ordering::SeqCst) != attempt {
            return Err(LOGIN_REPLACED.to_string());
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(
                "Tiempo de espera agotado: no se completó el inicio de sesión en el navegador."
                    .to_string(),
            );
        }

        // Short waits, to notice a newer attempt soon
        let Some(request) = server
            .recv_timeout(remaining.min(Duration::from_millis(250)))
            .map_err(|e| e.to_string())?
        else {
            continue;
        };

        let url_str = format!("http://127.0.0.1{}", request.url());
        let parsed_url = match Url::parse(&url_str) {
            Ok(u) => u,
            Err(_) => {
                let _ = request.respond(Response::from_string("Bad Request").with_status_code(400));
                continue;
            }
        };

        // Ignore unrelated browser probes (e.g. /favicon.ico, preconnect) and keep listening.
        if parsed_url.path() != "/callback" {
            let _ = request.respond(Response::from_string("Not Found").with_status_code(404));
            continue;
        }

        let mut code: Option<String> = None;
        let mut returned_state: Option<String> = None;
        let mut oauth_error: Option<String> = None;
        for (k, v) in parsed_url.query_pairs() {
            match k.as_ref() {
                "code" => code = Some(v.to_string()),
                "state" => returned_state = Some(v.to_string()),
                "error" => oauth_error = Some(v.to_string()),
                _ => {}
            }
        }

        let (html, result) = if returned_state.as_deref() != Some(expected_state) {
            (
                oauth_result_page(false, Some("invalid_state")),
                Err("Estado OAuth inválido (posible CSRF). Intenta iniciar sesión nuevamente.".to_string()),
            )
        } else {
            match (code, oauth_error) {
                (Some(c), _) => (oauth_result_page(true, None), Ok(c)),
                (None, Some(e)) => (
                    oauth_result_page(false, Some(&e)),
                    Err(format!("Google rechazó el inicio de sesión: {}", e)),
                ),
                (None, None) => (
                    oauth_result_page(false, None),
                    Err("No se encontró el parámetro 'code' en la respuesta de Google".to_string()),
                ),
            }
        };

        let response = Response::from_string(html).with_header(
            Header::from_bytes(&b"Content-Type"[..], &b"text/html; charset=utf-8"[..]).unwrap(),
        );
        let _ = request.respond(response);

        return result;
    }
}

#[tauri::command]
pub async fn google_oauth_login(app: AppHandle) -> Result<GoogleUserProfile, String> {
    let (client_id, client_secret) = resolve_credentials();
    if client_id.trim().is_empty() || client_secret.trim().is_empty() {
        return Err("Credenciales de Google OAuth no configuradas. Por favor configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en .env".to_string());
    }
    let attempt = LOGIN_ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
    let (verifier, challenge) = generate_pkce();
    let expected_state = generate_oauth_state();

    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = server
        .server_addr()
        .to_ip()
        .ok_or_else(|| "No se pudo obtener la IP local".to_string())?
        .port();

    let redirect_uri = format!("http://127.0.0.1:{}/callback", port);
    let scope = "https://www.googleapis.com/auth/drive.file openid email profile";

    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={}&code_challenge_method=S256&state={}&access_type=offline&prompt=consent",
        urlencoding::encode(&client_id),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode(scope),
        challenge,
        urlencoding::encode(&expected_state)
    );

    if let Err(e) = open::that(&auth_url) {
        log::warn!("No se pudo abrir el navegador automáticamente: {}", e);
    }

    let auth_code = tokio::task::spawn_blocking(move || {
        wait_for_auth_code(&server, &expected_state, attempt)
    })
    .await
    .map_err(|e| e.to_string())??;

    let client = build_http_client()?;
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("code", auth_code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Error intercambiando código con Google: {}", e))?;

    if !resp.status().is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("Google rechazó la autorización: {}", err_body));
    }

    #[derive(Deserialize)]
    struct TokenResponse {
        access_token: String,
        expires_in: i64,
        refresh_token: Option<String>,
    }

    let token_data: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Error deserializando tokens: {}", e))?;

    let user_resp = client
        .get("https://www.googleapis.com/oauth2/v2/userinfo")
        .bearer_auth(&token_data.access_token)
        .send()
        .await
        .map_err(|e| format!("Error obteniendo perfil: {}", e))?;

    if !user_resp.status().is_success() {
        return Err(response_error("Error obteniendo perfil de Google", user_resp).await);
    }

    #[derive(Deserialize)]
    struct RawUser {
        email: String,
        name: Option<String>,
        picture: Option<String>,
    }

    let raw: RawUser = user_resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo perfil de usuario: {}", e))?;

    let profile = GoogleUserProfile {
        email: raw.email.clone(),
        name: raw.name.unwrap_or_else(|| raw.email.clone()),
        picture: raw.picture,
    };

    let expires_at = Utc::now().timestamp() + token_data.expires_in;
    let stored = StoredTokens {
        access_token: token_data.access_token,
        refresh_token: token_data.refresh_token,
        expires_at,
        client_id,
        client_secret,
        user: Some(profile.clone()),
        in_keyring: false,
    };

    let auth_path = get_auth_file_path(&app);
    token_store::save(&auth_path, &stored)?;
    // Signed in: any other page still waiting is no longer needed
    LOGIN_ATTEMPT.fetch_add(1, Ordering::SeqCst);

    Ok(profile)
}

#[tauri::command]
pub async fn google_check_auth(app: AppHandle) -> Result<Option<GoogleUserProfile>, String> {
    let auth_path = get_auth_file_path(&app);
    // Profile only: read the metadata file without touching the credential store.
    let cached_user = fs::read_to_string(&auth_path)
        .ok()
        .and_then(|c| serde_json::from_str::<StoredTokens>(&c).ok())
        .and_then(|s| s.user);

    match ensure_valid_token(&app).await {
        Ok(token) => {
            if let Some(user) = cached_user {
                return Ok(Some(user));
            }

            // Fetch live profile if missing
            let client = build_http_client()?;
            if let Ok(resp) = client
                .get("https://www.googleapis.com/oauth2/v2/userinfo")
                .bearer_auth(token)
                .send()
                .await
            {
                if resp.status().is_success() {
                    #[derive(Deserialize)]
                    struct RawUser {
                        email: String,
                        name: Option<String>,
                        picture: Option<String>,
                    }
                    if let Ok(raw) = resp.json::<RawUser>().await {
                        let profile = GoogleUserProfile {
                            email: raw.email.clone(),
                            name: raw.name.unwrap_or_else(|| raw.email.clone()),
                            picture: raw.picture,
                        };
                        return Ok(Some(profile));
                    }
                }
            }
            Ok(None)
        }
        Err(err) => {
            // Preserve cached profile when offline/transient error so the user isn't logged out.
            let is_transient = err.contains("Error contactando servidor de Google")
                || err.contains("(HTTP 5")
                || err.contains("(HTTP 429)");
            if is_transient {
                if let Some(user) = cached_user {
                    return Ok(Some(user));
                }
            }
            Ok(None)
        }
    }
}

#[tauri::command]
pub async fn google_logout(app: AppHandle) -> Result<(), String> {
    SIGN_OUTS.fetch_add(1, Ordering::SeqCst);
    token_store::delete(&get_auth_file_path(&app));
    let legacy_path = get_legacy_tokens_path();
    if legacy_path.exists() {
        let _ = fs::remove_file(legacy_path);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_guard_notices_a_sign_out() {
        let before = SessionGuard::current();
        SIGN_OUTS.fetch_add(1, Ordering::SeqCst);
        assert!(before.is_closed());
        assert_eq!(before.check(), Err(SESSION_CLOSED.to_string()));
    }

    #[test]
    fn a_newer_sign_in_replaces_the_one_waiting() {
        let first = LOGIN_ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
        let server = Server::http("127.0.0.1:0").unwrap();
        let waiting = std::thread::spawn(move || wait_for_auth_code(&server, "s1", first));
        std::thread::sleep(Duration::from_millis(100));

        let second = LOGIN_ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
        let started = Instant::now();
        assert_eq!(waiting.join().unwrap(), Err(LOGIN_REPLACED.to_string()));
        assert!(started.elapsed() < Duration::from_secs(2));

        // The new attempt still receives its answer
        let server = Server::http("127.0.0.1:0").unwrap();
        let addr = server.server_addr().to_ip().unwrap();
        let waiting = std::thread::spawn(move || wait_for_auth_code(&server, "s2", second));
        let mut page = std::net::TcpStream::connect(addr).unwrap();
        std::io::Write::write_all(
            &mut page,
            b"GET /callback?code=abc&state=s2 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n",
        )
        .unwrap();
        assert_eq!(waiting.join().unwrap(), Ok("abc".to_string()));
    }
}
