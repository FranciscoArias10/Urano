//! Microphone permission of Urano's own pages.
//!
//! WebView2 asks with its own popup ("http://… wants to"), in the Windows language and with an
//! internal address. Urano asks with its own dialog instead and stores the answer here, in the
//! WebView2 profile, so that popup never shows.

/// Allows or forgets the microphone permission for the calling window's origin only: pages
/// opened in the web viewer keep asking on their own.
#[cfg(windows)]
#[tauri::command]
pub async fn set_microphone_allowed(
    window: tauri::WebviewWindow,
    allowed: bool,
) -> Result<(), String> {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, SetPermissionStateCompletedHandler};
    use windows_core::{Interface, HSTRING};

    let origin = window
        .url()
        .map_err(|e| e.to_string())?
        .origin()
        .ascii_serialization();
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();

    window
        .with_webview(move |webview| {
            // The callback runs at most once, but both paths below need the sender
            let tx = std::rc::Rc::new(std::cell::Cell::new(Some(tx)));
            let done = tx.clone();
            let started = (|| -> windows_core::Result<()> {
                let state = if allowed {
                    COREWEBVIEW2_PERMISSION_STATE_ALLOW
                } else {
                    COREWEBVIEW2_PERMISSION_STATE_DEFAULT
                };
                let handler = SetPermissionStateCompletedHandler::create(Box::new(move |result| {
                    if let Some(tx) = done.take() {
                        let _ = tx.send(result.map_err(|e| e.to_string()));
                    }
                    Ok(())
                }));
                unsafe {
                    webview
                        .controller()
                        .CoreWebView2()?
                        .cast::<ICoreWebView2_13>()?
                        .Profile()?
                        .cast::<ICoreWebView2Profile4>()?
                        .SetPermissionState(
                            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                            &HSTRING::from(origin),
                            state,
                            &handler,
                        )
                }
            })();
            if let Err(err) = started {
                if let Some(tx) = tx.take() {
                    let _ = tx.send(Err(err.to_string()));
                }
            }
        })
        .map_err(|e| e.to_string())?;

    rx.await.map_err(|e| e.to_string())?
}

/// Elsewhere the system asks by itself; there is nothing to store.
#[cfg(not(windows))]
#[tauri::command]
pub async fn set_microphone_allowed(_allowed: bool) -> Result<(), String> {
    Ok(())
}
