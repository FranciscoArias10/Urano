//! Core plugin "Web viewer": web pages inside an Urano tab.
//!
//! Each tab owns a native WebView2 placed over the tab area. An `<iframe>` is not enough because
//! many sites refuse to be framed. The views are created with `wry` directly, not with Tauri, so
//! the visited pages get neither the Tauri IPC nor the `asset:` protocol: a website can never
//! reach the commands that read or write the vault. Their cookies live in a profile of their own.
//!
//! Only Windows has been implemented; elsewhere links keep opening in the system browser.

use serde::Deserialize;

/// Area of the tab in physical pixels, relative to the client area of the main window.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct ViewerBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Pages the viewer may load. The app's own origins are left out so a site cannot open Urano in it.
pub fn is_viewer_url_allowed(raw: &str) -> bool {
    if raw == "about:blank" {
        return true;
    }
    let Ok(url) = url::Url::parse(raw) else {
        return false;
    };
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    !host.is_empty()
        && !matches!(
            host.as_str(),
            "tauri.localhost" | "ipc.localhost" | "asset.localhost"
        )
}

#[cfg(windows)]
mod native {
    use super::{is_viewer_url_allowed, ViewerBounds};
    use serde::Serialize;
    use std::{cell::RefCell, collections::HashMap};
    use tauri::{AppHandle, Emitter, Manager};
    use wry::{
        dpi::{PhysicalPosition, PhysicalSize},
        NewWindowResponse, PageLoadEvent, Rect, WebContext, WebView, WebViewBuilder,
        WebViewBuilderExtWindows,
    };

    thread_local! {
        // `WebView` is not `Send`: the views live, and are only touched, on the main thread
        static VIEWS: RefCell<HashMap<String, WebView>> = RefCell::new(HashMap::new());
        static CONTEXT: RefCell<Option<WebContext>> = const { RefCell::new(None) };
    }

    #[derive(Clone, Serialize)]
    struct ViewerEvent {
        id: String,
        kind: &'static str,
        value: String,
    }

    fn emit(app: &AppHandle, id: &str, kind: &'static str, value: String) {
        let event = ViewerEvent {
            id: id.to_string(),
            kind,
            value,
        };
        let _ = app.emit_to("main", "urano:webviewer", event);
    }

    fn rect(b: ViewerBounds) -> Rect {
        Rect {
            position: PhysicalPosition::new(b.x.round() as i32, b.y.round() as i32).into(),
            size: PhysicalSize::new(b.width.max(1.0) as u32, b.height.max(1.0) as u32).into(),
        }
    }

    /// Runs `f` on the main thread and waits for its result. Only call it from async commands.
    async fn on_main<T: Send + 'static>(
        app: &AppHandle,
        f: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let handle = app.clone();
        app.run_on_main_thread(move || {
            let _ = tx.send(f(&handle));
        })
        .map_err(|e| e.to_string())?;
        rx.await.map_err(|e| e.to_string())?
    }

    async fn with_view(
        app: &AppHandle,
        id: String,
        f: impl FnOnce(&WebView) -> wry::Result<()> + Send + 'static,
    ) -> Result<(), String> {
        on_main(app, move |_| {
            VIEWS.with_borrow(|views| match views.get(&id) {
                Some(view) => f(view).map_err(|e| e.to_string()),
                None => Err(format!("web viewer {id} is not open")),
            })
        })
        .await
    }

    /// Shows the view of a tab, creating it with `url` the first time. Returns true if it was created.
    pub async fn open(
        app: AppHandle,
        id: String,
        url: String,
        bounds: ViewerBounds,
    ) -> Result<bool, String> {
        if !is_viewer_url_allowed(&url) {
            return Err(format!("URL not allowed: {url}"));
        }
        on_main(&app, move |app| {
            let reused = VIEWS.with_borrow(|views| {
                views.get(&id).map(|view| {
                    view.set_bounds(rect(bounds))
                        .and_then(|_| view.set_visible(true))
                        .map_err(|e| e.to_string())
                })
            });
            if let Some(result) = reused {
                return result.map(|_| false);
            }

            let main = app.get_webview_window("main").ok_or("no main window")?;
            let data_dir = app
                .path()
                .app_local_data_dir()
                .map_err(|e| e.to_string())?
                .join("webviewer");
            // Taken out while building: WebView2 pumps messages, which could re-enter this module
            let mut context = CONTEXT
                .take()
                .unwrap_or_else(|| WebContext::new(Some(data_dir)));

            let (app_new, id_new) = (app.clone(), id.clone());
            let (app_load, id_load) = (app.clone(), id.clone());
            let (app_title, id_title) = (app.clone(), id.clone());
            let mut builder = WebViewBuilder::new_with_web_context(&mut context);
            if let Some(args) = crate::commands::window::gpu_off_browser_args() {
                builder = builder.with_additional_browser_args(args);
            }
            let built = builder
                .with_url(&url)
                .with_bounds(rect(bounds))
                .with_focused(false)
                .with_hotkeys_zoom(true)
                .with_navigation_handler(|target| is_viewer_url_allowed(&target))
                .with_new_window_req_handler(move |target, _| {
                    if is_viewer_url_allowed(&target) {
                        emit(&app_new, &id_new, "new-tab", target);
                    }
                    NewWindowResponse::Deny
                })
                .with_on_page_load_handler(move |event, target| {
                    let kind = match event {
                        PageLoadEvent::Started => "loading",
                        PageLoadEvent::Finished => "loaded",
                    };
                    emit(&app_load, &id_load, kind, target);
                })
                .with_document_title_changed_handler(move |title| {
                    emit(&app_title, &id_title, "title", title);
                })
                .build_as_child(&main);
            CONTEXT.set(Some(context));
            let view = built.map_err(|e| e.to_string())?;
            VIEWS.with_borrow_mut(|views| views.insert(id, view));
            Ok(true)
        })
        .await
    }

    pub async fn set_bounds(app: AppHandle, id: String, bounds: ViewerBounds) -> Result<(), String> {
        with_view(&app, id, move |v| v.set_bounds(rect(bounds))).await
    }

    pub async fn set_visible(app: AppHandle, id: String, visible: bool) -> Result<(), String> {
        with_view(&app, id, move |v| {
            if !visible {
                // Give the keyboard back to Urano, or it would stay in a page nobody can see
                let _ = v.focus_parent();
            }
            v.set_visible(visible)
        })
        .await
    }

    pub async fn navigate(app: AppHandle, id: String, url: String) -> Result<(), String> {
        if !is_viewer_url_allowed(&url) {
            return Err(format!("URL not allowed: {url}"));
        }
        with_view(&app, id, move |v| v.load_url(&url)).await
    }

    pub async fn action(app: AppHandle, id: String, action: String) -> Result<(), String> {
        with_view(&app, id, move |v| match action.as_str() {
            "back" => v.go_back(),
            "forward" => v.go_forward(),
            "reload" => v.reload(),
            _ => Ok(()),
        })
        .await
    }

    /// Current address and history state (single page apps change the address without loading).
    pub async fn state(app: AppHandle, id: String) -> Result<(String, bool, bool), String> {
        on_main(&app, move |_| {
            VIEWS.with_borrow(|views| {
                let view = views.get(&id).ok_or("web viewer is not open")?;
                Ok((
                    view.url().map_err(|e| e.to_string())?,
                    view.can_go_back().unwrap_or(false),
                    view.can_go_forward().unwrap_or(false),
                ))
            })
        })
        .await
    }

    /// Destroys every view whose id is not in `ids`.
    pub async fn retain(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
        on_main(&app, move |_| {
            let closed: Vec<WebView> = VIEWS.with_borrow_mut(|views| {
                let gone: Vec<String> =
                    views.keys().filter(|id| !ids.contains(id)).cloned().collect();
                gone.iter().filter_map(|id| views.remove(id)).collect()
            });
            drop(closed); // outside the borrow: destroying a view pumps messages
            Ok(())
        })
        .await
    }
}

#[cfg(not(windows))]
mod native {
    use super::ViewerBounds;
    use tauri::AppHandle;

    fn unsupported<T>() -> Result<T, String> {
        Err("the web viewer is only available on Windows".into())
    }

    pub async fn open(_: AppHandle, _: String, _: String, _: ViewerBounds) -> Result<bool, String> {
        unsupported()
    }
    pub async fn set_bounds(_: AppHandle, _: String, _: ViewerBounds) -> Result<(), String> {
        unsupported()
    }
    pub async fn set_visible(_: AppHandle, _: String, _: bool) -> Result<(), String> {
        unsupported()
    }
    pub async fn navigate(_: AppHandle, _: String, _: String) -> Result<(), String> {
        unsupported()
    }
    pub async fn action(_: AppHandle, _: String, _: String) -> Result<(), String> {
        unsupported()
    }
    pub async fn state(_: AppHandle, _: String) -> Result<(String, bool, bool), String> {
        unsupported()
    }
    pub async fn retain(_: AppHandle, _: Vec<String>) -> Result<(), String> {
        Ok(())
    }
}

#[tauri::command]
pub async fn webviewer_open(
    app: tauri::AppHandle,
    id: String,
    url: String,
    bounds: ViewerBounds,
) -> Result<bool, String> {
    native::open(app, id, url, bounds).await
}

#[tauri::command]
pub async fn webviewer_set_bounds(
    app: tauri::AppHandle,
    id: String,
    bounds: ViewerBounds,
) -> Result<(), String> {
    native::set_bounds(app, id, bounds).await
}

#[tauri::command]
pub async fn webviewer_set_visible(
    app: tauri::AppHandle,
    id: String,
    visible: bool,
) -> Result<(), String> {
    native::set_visible(app, id, visible).await
}

#[tauri::command]
pub async fn webviewer_navigate(
    app: tauri::AppHandle,
    id: String,
    url: String,
) -> Result<(), String> {
    native::navigate(app, id, url).await
}

#[tauri::command]
pub async fn webviewer_action(
    app: tauri::AppHandle,
    id: String,
    action: String,
) -> Result<(), String> {
    native::action(app, id, action).await
}

#[tauri::command]
pub async fn webviewer_state(
    app: tauri::AppHandle,
    id: String,
) -> Result<(String, bool, bool), String> {
    native::state(app, id).await
}

#[tauri::command]
pub async fn webviewer_retain(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    native::retain(app, ids).await
}

#[cfg(test)]
mod tests {
    use super::is_viewer_url_allowed;

    #[test]
    fn only_websites_are_allowed() {
        for ok in ["https://example.com/a?b#c", "http://localhost:8080", "about:blank"] {
            assert!(is_viewer_url_allowed(ok), "{ok}");
        }
        for bad in [
            "file:///C:/secret.txt",
            "javascript:alert(1)",
            "asset://localhost/C:/x",
            "http://asset.localhost/C:/x",
            "http://TAURI.localhost/",
            "http://ipc.localhost/read_file",
            "no url",
        ] {
            assert!(!is_viewer_url_allowed(bad), "{bad}");
        }
    }
}
