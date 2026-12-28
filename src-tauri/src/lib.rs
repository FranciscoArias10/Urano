pub mod commands;
pub mod services;
pub mod spellcheck;

pub use services::vault::validate_vault_path;


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // `.env` (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) before anything reads the environment.
    commands::drive_sync::load_dotenv();
    let mut context = tauri::generate_context!();
    commands::window::apply_saved_hardware_acceleration(context.config_mut());

    tauri::Builder::default()
        .manage(commands::window::MainWindowBoundsState::default())
        .manage(commands::watcher::VaultWatcher::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .on_window_event(|window, event| {
            use tauri::{Emitter, Manager};
            if window.label() == "main" {
                match event {
                    tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                        commands::window::update_tracked_window_bounds(window);
                    }
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        commands::window::persist_main_window_state(window.app_handle());
                        if !commands::window::is_main_close_confirmed() {
                            api.prevent_close();
                            if window.emit("urano:request-main-close", ()).is_err() {
                                commands::window::mark_main_close_confirmed();
                                window.app_handle().exit(0);
                            }
                        }
                    }
                    tauri::WindowEvent::Destroyed => {
                        let app_handle = window.app_handle();
                        commands::window::persist_main_window_state(app_handle);
                        for (label, w) in app_handle.webview_windows() {
                            if label != "main" {
                                let _ = w.close();
                            }
                        }
                        app_handle.exit(0);
                    }
                    _ => {}
                }
            }
        })
        .setup(|app| {
            use tauri::Manager;

            // Diccionarios Hunspell: registrar resource_dir() antes de buscarlos (builds instalados en Windows)
            if let Ok(resource_dir) = app.path().resource_dir() {
                commands::spellcheck::register_resource_dir(resource_dir);
            }
            commands::spellcheck::setup_hunspell_dictionaries();

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            if let Some(window) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon() {
                    let _ = window.set_icon(icon.clone());
                }
                commands::window::restore_main_window_state(app.handle(), &window);
            }

            // Linux / WebKitGTK: el pellizco del touchpad escala la página entera
            // de forma nativa. Mientras el puntero esté sobre un Canvas lo
            // interceptamos y se lo reenviamos al lienzo (ver commands/canvas.rs).
            #[cfg(target_os = "linux")]
            {
                if let Some(window) = app.get_webview_window("main") {
                    commands::canvas::install_touchpad_pinch_interceptor(&window);
                    let _ = commands::spellcheck::set_spellcheck_language(window.clone(), "en".to_string(), true);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::webviewer::webviewer_open,
            commands::webviewer::webviewer_set_bounds,
            commands::webviewer::webviewer_set_visible,
            commands::webviewer::webviewer_navigate,
            commands::webviewer::webviewer_action,
            commands::webviewer::webviewer_state,
            commands::webviewer::webviewer_retain,
            commands::watcher::watch_vault,
            commands::microphone::set_microphone_allowed,
            commands::vault::get_vault_welcome_status,
            commands::vault::mark_vault_welcome_created,
            commands::vault::open_vault,
            commands::vault::list_vault_files,
            commands::vault::read_file,
            commands::vault::write_file,
            commands::vault::read_file_binary,
            commands::vault::write_file_binary,
            commands::vault::read_clipboard_image,
            commands::vault::create_file,
            commands::vault::create_folder,
            commands::vault::delete_item,
            commands::vault::move_to_system_trash,
            commands::vault::open_file_in_default_app,
            commands::vault::rename_item,
            commands::vault::rename_file,
            commands::vault::get_vault_notes_content,
            commands::vault::get_notes_index,
            commands::vault::read_notes,
            commands::vault::search_notes,
            commands::drive_sync::auth::google_oauth_login,
            commands::drive_sync::auth::google_check_auth,
            commands::drive_sync::auth::google_logout,
            commands::drive_sync::download::list_remote_drive_vaults,
            commands::drive_sync::sync::sync_vault_with_drive,
            commands::drive_sync::download::download_remote_vault,
            commands::canvas::set_canvas_pinch_capture,
            commands::locales::list_custom_locales,
            commands::locales::get_custom_locales_dir,
            commands::locales::open_path,
            commands::spellcheck::set_spellcheck_language,
            commands::spellcheck::check_words_batch,
            commands::spellcheck::suggest_word,
            commands::window::toggle_maximize_window,
            commands::window::minimize_window,
            commands::window::close_window,
            commands::window::close_main_and_exit,
            commands::window::set_window_decorations,
            commands::window::open_settings_window,
            commands::window::set_custom_window_icon,
            commands::window::set_hardware_acceleration,
            commands::window::set_window_translucency,
            commands::window::request_app_relaunch,
            commands::window::relaunch_app,
            commands::window::get_launch_args,
            commands::theme::list_installed_themes,
            commands::theme::read_theme_css,
            commands::theme::uninstall_theme,
            commands::theme::open_themes_folder,
            commands::theme::list_css_snippets,
            commands::theme::read_snippet_css,
            commands::theme::open_snippets_folder,
            commands::theme::install_community_theme,
            spellcheck::load_hunspell_dictionary,
        ])
        .run(context)
        .expect("error while building tauri application");
}
