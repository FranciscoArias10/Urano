use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

static MAIN_CLOSE_CONFIRMED: AtomicBool = AtomicBool::new(false);

pub fn is_main_close_confirmed() -> bool {
    MAIN_CLOSE_CONFIRMED.load(Ordering::SeqCst)
}

pub fn mark_main_close_confirmed() {
    MAIN_CLOSE_CONFIRMED.store(true, Ordering::SeqCst);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedWindowState {
    pub width: u32,
    pub height: u32,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub maximized: bool,
}

impl Default for SavedWindowState {
    fn default() -> Self {
        Self {
            width: 1200,
            height: 800,
            x: None,
            y: None,
            maximized: false,
        }
    }
}

#[derive(Default)]
pub struct MainWindowBoundsState(pub Mutex<SavedWindowState>);

/// Checks that at least a 120x80 region of `(x, y, width, height)` overlaps one of the monitors.
pub fn is_rect_visible_on_monitors(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    monitors: &[(i32, i32, u32, u32)],
) -> bool {
    if width < 400 || height < 300 || x <= -16_000 || y <= -16_000 {
        return false;
    }
    if monitors.is_empty() {
        return true;
    }
    let rx1 = i64::from(x);
    let ry1 = i64::from(y);
    let rx2 = rx1 + i64::from(width);
    let ry2 = ry1 + i64::from(height);

    monitors.iter().any(|&(mx, my, mw, mh)| {
        let mx1 = i64::from(mx);
        let my1 = i64::from(my);
        let mx2 = mx1 + i64::from(mw);
        let my2 = my1 + i64::from(mh);

        let overlap_w = rx2.min(mx2) - rx1.max(mx1);
        let overlap_h = ry2.min(my2) - ry1.max(my1);
        overlap_w >= 120 && overlap_h >= 80
    })
}

pub fn update_tracked_window_bounds(window: &tauri::Window) {
    use tauri::Manager;

    if window.is_minimized().unwrap_or(false) || !window.is_visible().unwrap_or(false) {
        return;
    }
    let is_max = window.is_maximized().unwrap_or(false);
    let app_handle = window.app_handle();
    let tracker = app_handle.state::<MainWindowBoundsState>();
    if let Ok(mut state) = tracker.0.lock() {
        state.maximized = is_max;
        if !is_max {
            if let Ok(size) = window.inner_size() {
                if size.width >= 400 && size.height >= 300 {
                    state.width = size.width;
                    state.height = size.height;
                }
            }
            if let Ok(pos) = window.outer_position() {
                if pos.x > -16_000 && pos.y > -16_000 {
                    state.x = Some(pos.x);
                    state.y = Some(pos.y);
                }
            }
        }
    };
}

pub fn persist_main_window_state(app: &tauri::AppHandle) {
    use tauri::Manager;

    if let Some(win) = app.get_webview_window("main") {
        if !win.is_minimized().unwrap_or(false) && win.is_visible().unwrap_or(false) {
            let is_max = win.is_maximized().unwrap_or(false);
            let tracker = app.state::<MainWindowBoundsState>();
            if let Ok(mut state) = tracker.0.lock() {
                state.maximized = is_max;
                if !is_max {
                    if let Ok(size) = win.inner_size() {
                        if size.width >= 400 && size.height >= 300 {
                            state.width = size.width;
                            state.height = size.height;
                        }
                    }
                    if let Ok(pos) = win.outer_position() {
                        if pos.x > -16_000 && pos.y > -16_000 {
                            state.x = Some(pos.x);
                            state.y = Some(pos.y);
                        }
                    }
                }
            };
        }
    }

    let tracker = app.state::<MainWindowBoundsState>();
    let snapshot = match tracker.0.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => return,
    };

    if snapshot.width < 400 || snapshot.height < 300 {
        return;
    }

    if let Ok(config_dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&config_dir);
        let state_path = config_dir.join("window_state.json");
        if let Ok(json) = serde_json::to_string_pretty(&snapshot) {
            let _ = std::fs::write(state_path, json);
        }
    }
}

pub fn restore_main_window_state(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    use tauri::Manager;

    if let Ok(config_dir) = app.path().app_config_dir() {
        let style_path = config_dir.join("window_frame_style.txt");
        if let Ok(saved_style) = std::fs::read_to_string(style_path) {
            if saved_style.trim() == "native" {
                let _ = window.set_decorations(true);
            }
        }

        let state_path = config_dir.join("window_state.json");
        if let Ok(raw) = std::fs::read_to_string(state_path) {
            if let Ok(saved) = serde_json::from_str::<SavedWindowState>(&raw) {
                if saved.width >= 400 && saved.height >= 300 {
                    let monitors: Vec<(i32, i32, u32, u32)> = window
                        .available_monitors()
                        .unwrap_or_default()
                        .into_iter()
                        .map(|m| {
                            let pos = m.position();
                            let sz = m.size();
                            (pos.x, pos.y, sz.width, sz.height)
                        })
                        .collect();

                    let _ = window.set_size(tauri::PhysicalSize::new(saved.width, saved.height));
                    if let (Some(x), Some(y)) = (saved.x, saved.y) {
                        if is_rect_visible_on_monitors(x, y, saved.width, saved.height, &monitors) {
                            let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
                        } else {
                            let _ = window.center();
                        }
                    } else {
                        let _ = window.center();
                    }

                    if let Ok(mut tracked) = app.state::<MainWindowBoundsState>().0.lock() {
                        *tracked = saved.clone();
                    }

                    if saved.maximized {
                        let _ = window.maximize();
                    }
                }
            }
        } else if let Ok(mut tracked) = app.state::<MainWindowBoundsState>().0.lock() {
            if let Ok(size) = window.inner_size() {
                if size.width >= 400 && size.height >= 300 {
                    tracked.width = size.width;
                    tracked.height = size.height;
                }
            }
            if let Ok(pos) = window.outer_position() {
                if pos.x > -16_000 && pos.y > -16_000 {
                    tracked.x = Some(pos.x);
                    tracked.y = Some(pos.y);
                }
            }
        }
    }

    if is_translucent_window_saved(app) {
        apply_window_translucency(window, true, true);
    }

    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
pub fn toggle_maximize_window(window: tauri::Window) {
    if let Ok(is_maximized) = window.is_maximized() {
        if is_maximized {
            let _ = window.unmaximize();
        } else {
            let _ = window.maximize();
        }
    }
}

#[tauri::command]
pub fn minimize_window(window: tauri::Window) {
    let _ = window.minimize();
}

#[tauri::command]
pub fn close_window(window: tauri::Window) {
    let _ = window.close();
}

/// Asks the main window to flush unsaved work and then relaunch the app (e.g. after a
/// language change). Falls back to an immediate relaunch if the main window is gone.
#[tauri::command]
pub fn request_app_relaunch(app: tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    let delivered = app
        .get_webview_window("main")
        .map(|w| w.emit("urano:request-main-relaunch", ()).is_ok())
        .unwrap_or(false);
    if !delivered {
        relaunch_app(app);
    }
}

/// Persists window state, closes secondary windows and restarts the process.
///
/// Under `tauri dev` it reloads the main window instead: restarting the process ends the
/// `tauri dev` session and its Vite server, so the relaunched app could not load any page
/// ("localhost refused to connect"). A reload still applies the language chosen in Settings.
#[tauri::command]
pub fn relaunch_app(app: tauri::AppHandle) {
    use tauri::Manager;
    persist_main_window_state(&app);
    for (label, w) in app.webview_windows() {
        if label != "main" {
            let _ = w.close();
        }
    }

    #[cfg(dev)]
    {
        if let Some(main) = app.get_webview_window("main") {
            if main.reload().is_ok() {
                return;
            }
        }
    }

    mark_main_close_confirmed();
    app.restart();
}

#[tauri::command]
pub fn close_main_and_exit(app: tauri::AppHandle) {
    use tauri::Manager;
    mark_main_close_confirmed();
    persist_main_window_state(&app);
    for (label, w) in app.webview_windows() {
        if label != "main" {
            let _ = w.close();
        }
    }
    app.exit(0);
}

#[tauri::command]
pub fn set_window_decorations(
    app: tauri::AppHandle,
    window: tauri::Window,
    decorations: bool,
) -> Result<(), String> {
    use tauri::Manager;
    let _ = window.set_decorations(decorations);
    for (_, w) in app.webview_windows() {
        let _ = w.set_decorations(decorations);
    }
    if let Ok(config_dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&config_dir);
        let style_path = config_dir.join("window_frame_style.txt");
        let style_str = if decorations { "native" } else { "frameless" };
        let _ = std::fs::write(style_path, style_str);
    }
    Ok(())
}

/// Opaque window/webview background used when translucency is off (`--background-primary`).
const OPAQUE_BACKGROUND: tauri::window::Color = tauri::window::Color(28, 28, 28, 255);
const TRANSLUCENT_WINDOW_FILE: &str = "translucent_window.txt";

/// Reads the persisted "Translucent window" choice so windows get it before being shown.
pub fn is_translucent_window_saved(app: &tauri::AppHandle) -> bool {
    use tauri::Manager;
    app.path()
        .app_config_dir()
        .ok()
        .and_then(|dir| std::fs::read_to_string(dir.join(TRANSLUCENT_WINDOW_FILE)).ok())
        .map(|v| v.trim().eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

/// Applies (or removes) the native translucent effect on one window.
///
/// Windows: Acrylic blur behind a fully transparent webview background (Mica needs
/// Windows 11, Acrylic works from Windows 10 1809). Off restores the opaque background.
/// Other platforms keep the opaque window (Linux has no compositor-independent effect).
pub fn apply_window_translucency(window: &tauri::WebviewWindow, enabled: bool, dark: bool) {
    #[cfg(target_os = "windows")]
    {
        use tauri::utils::config::WindowEffectsConfig;
        use tauri::window::{Color, Effect};
        if enabled {
            let tint = if dark {
                Color(20, 20, 20, 110)
            } else {
                Color(243, 243, 243, 110)
            };
            let _ = window.set_background_color(Some(Color(0, 0, 0, 0)));
            let _ = window.set_effects(WindowEffectsConfig {
                effects: vec![Effect::Acrylic],
                color: Some(tint),
                ..Default::default()
            });
        } else {
            let _ = window.set_effects(None::<WindowEffectsConfig>);
            let _ = window.set_background_color(Some(OPAQUE_BACKGROUND));
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, enabled, dark);
    }
}

/// Settings → Appearance → Translucent window: applies the effect to every open window
/// and remembers it for the next launch.
#[tauri::command]
pub fn set_window_translucency(
    app: tauri::AppHandle,
    enabled: bool,
    dark: Option<bool>,
) -> Result<(), String> {
    use tauri::Manager;
    let dark = dark.unwrap_or(true);
    for (_, w) in app.webview_windows() {
        apply_window_translucency(&w, enabled, dark);
    }
    if let Ok(config_dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&config_dir);
        let _ = std::fs::write(
            config_dir.join(TRANSLUCENT_WINDOW_FILE),
            if enabled { "true" } else { "false" },
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn open_settings_window(
    app: tauri::AppHandle,
    tab_id: Option<String>,
    vault_name: Option<String>,
    frame_style: Option<String>,
) -> Result<(), String> {
    use tauri::{Emitter, Manager};

    let title = match &vault_name {
        Some(v) if !v.trim().is_empty() => format!("Preferencias - {} - Urano", v.trim()),
        _ => "Preferencias - Urano".to_string(),
    };

    if let Some(existing) = app.get_webview_window("settings") {
        let _ = existing.show();
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        let _ = existing.set_title(&title);
        if let Some(tab) = tab_id {
            let _ = existing.emit("urano:set-settings-tab", tab);
        }
        return Ok(());
    }

    let mut query_params = vec!["window=settings".to_string()];
    if let Some(tab) = &tab_id {
        query_params.push(format!("tab={}", urlencoding::encode(tab)));
    }
    if let Some(v) = &vault_name {
        if !v.trim().is_empty() {
            query_params.push(format!("vault={}", urlencoding::encode(v.trim())));
        }
    }
    let url_str = format!("index.html?{}", query_params.join("&"));

    let is_native = frame_style.as_deref() == Some("native");

    let builder = tauri::WebviewWindowBuilder::new(
        &app,
        "settings",
        tauri::WebviewUrl::App(url_str.into()),
    )
    .title(&title)
    .inner_size(900.0, 680.0)
    .min_inner_size(600.0, 450.0)
    .resizable(true)
    .decorations(is_native)
    .disable_drag_drop_handler()
    .theme(Some(tauri::Theme::Dark))
    .background_color(OPAQUE_BACKGROUND);

    // Transparent surface so "Translucent window" can show the Acrylic effect through it;
    // the opaque background color above keeps it looking solid while the option is off.
    #[cfg(target_os = "windows")]
    let builder = builder.transparent(true);

    // WebView2 refuses to open a second window whose arguments differ from the first one's
    #[cfg(target_os = "windows")]
    let builder = match app
        .config()
        .app
        .windows
        .first()
        .and_then(|w| w.additional_browser_args.as_deref())
    {
        Some(args) => builder.additional_browser_args(args),
        None => builder,
    };

    let window = builder.build().map_err(|e| e.to_string())?;
    if is_translucent_window_saved(&app) {
        apply_window_translucency(&window, true, true);
    }

    if let Some(icon) = app.default_window_icon() {
        let _ = window.set_icon(icon.clone());
    }
    let _ = window.set_focus();

    Ok(())
}

#[tauri::command]
pub fn set_custom_window_icon(
    app: tauri::AppHandle,
    window: tauri::Window,
    icon_path: Option<String>,
) -> Result<(), String> {
    use tauri::Manager;
    if let Some(path_str) = icon_path {
        let decoded = image::open(&path_str)
            .map_err(|e| format!("No se pudo cargar el icono desde {path_str}: {e}"))?
            .to_rgba8();
        let (width, height) = decoded.dimensions();
        let raw = decoded.into_raw();
        let _ = window.set_icon(tauri::image::Image::new_owned(raw.clone(), width, height));
        for (_, w) in app.webview_windows() {
            let _ = w.set_icon(tauri::image::Image::new_owned(raw.clone(), width, height));
        }
    } else if let Some(default_icon) = app.default_window_icon() {
        let _ = window.set_icon(default_icon.clone());
        for (_, w) in app.webview_windows() {
            let _ = w.set_icon(default_icon.clone());
        }
    }
    Ok(())
}

pub fn append_disable_gpu_arg(existing: &str) -> String {
    if existing.split_whitespace().any(|arg| arg == "--disable-gpu") {
        existing.trim().to_string()
    } else if existing.trim().is_empty() {
        "--disable-gpu".to_string()
    } else {
        format!("{} --disable-gpu", existing.trim())
    }
}

/// Arguments wry passes to WebView2 by default. Setting our own replaces them, so they are repeated.
#[cfg(target_os = "windows")]
const DEFAULT_BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

/// WebView2 arguments with the GPU off, or `None` while hardware acceleration is on.
#[cfg(target_os = "windows")]
pub fn gpu_off_browser_args() -> Option<String> {
    is_hardware_acceleration_disabled().then(|| append_disable_gpu_arg(DEFAULT_BROWSER_ARGS))
}

fn is_hardware_acceleration_disabled() -> bool {
    let mut candidates = Vec::new();
    if let Some(appdata) = std::env::var_os("APPDATA") {
        candidates.push(std::path::PathBuf::from(appdata).join("com.urano.desktop"));
    }
    if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME") {
        candidates.push(std::path::PathBuf::from(xdg).join("com.urano.desktop"));
    }
    if let Some(home) = std::env::var_os("HOME") {
        let home_dir = std::path::PathBuf::from(home);
        candidates.push(home_dir.join(".config").join("com.urano.desktop"));
        candidates.push(
            home_dir
                .join("Library")
                .join("Application Support")
                .join("com.urano.desktop"),
        );
    }

    candidates.into_iter().any(|dir| {
        std::fs::read_to_string(dir.join("hardware_acceleration.txt"))
            .map(|v| v.trim().eq_ignore_ascii_case("false"))
            .unwrap_or(false)
    })
}

/// Applies the saved "Hardware acceleration" setting. Must run before any window is created.
pub fn apply_saved_hardware_acceleration(config: &mut tauri::Config) {
    if !is_hardware_acceleration_disabled() {
        return;
    }

    #[cfg(target_os = "windows")]
    {
        // The WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS variable has no effect: wry always sets its own
        for window in &mut config.app.windows {
            let current = window
                .additional_browser_args
                .as_deref()
                .unwrap_or(DEFAULT_BROWSER_ARGS);
            window.additional_browser_args = Some(append_disable_gpu_arg(current));
        }
    }

    #[cfg(not(target_os = "windows"))]
    let _ = config;

    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
}

#[tauri::command]
pub fn set_hardware_acceleration(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    use tauri::Manager;
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&config_dir).map_err(|e| e.to_string())?;
    std::fs::write(
        config_dir.join("hardware_acceleration.txt"),
        if enabled { "true" } else { "false" },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_launch_args() -> Vec<String> {
    std::env::args().skip(1).map(absolute_if_path).collect()
}

/// Makes existing relative paths absolute, since only this process knows the folder it was
/// launched from. Flags, `urano://` links and anything else are returned untouched.
fn absolute_if_path(arg: String) -> String {
    let trimmed = arg.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') || !std::path::Path::new(trimmed).exists() {
        return arg;
    }
    std::path::absolute(trimmed)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or(arg)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rect_visibility_accepts_primary_and_negative_secondary_monitors() {
        let monitors = vec![(0, 0, 1920, 1080), (-1920, 0, 1920, 1080)];
        assert!(is_rect_visible_on_monitors(100, 100, 1200, 800, &monitors));
        assert!(is_rect_visible_on_monitors(-1500, 80, 1200, 800, &monitors));
    }

    #[test]
    fn rect_visibility_rejects_minimized_and_unplugged_monitors() {
        let monitors = vec![(0, 0, 1920, 1080)];
        assert!(!is_rect_visible_on_monitors(-32_000, -32_000, 1200, 800, &monitors));
        assert!(!is_rect_visible_on_monitors(2400, 100, 1200, 800, &monitors));
        assert!(!is_rect_visible_on_monitors(100, 100, 200, 150, &monitors));
    }

    #[test]
    fn append_disable_gpu_arg_is_idempotent_and_preserves_existing_flags() {
        assert_eq!(append_disable_gpu_arg(""), "--disable-gpu");
        assert_eq!(
            append_disable_gpu_arg("--autoplay-policy=no-user-gesture-required"),
            "--autoplay-policy=no-user-gesture-required --disable-gpu"
        );
        assert_eq!(
            append_disable_gpu_arg("--disable-gpu --foo"),
            "--disable-gpu --foo"
        );
    }
}
