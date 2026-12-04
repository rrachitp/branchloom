//! Branchloom desktop shell.
//!
//! The Rust side is intentionally thin: the story engine and UI live in the
//! TypeScript frontend. Rust provides what a webview cannot do safely on its
//! own: the OS credential store for API keys, the Windows accent colour, and
//! file dialogs whose chosen paths never leave Rust.

mod files;
mod secrets;
mod system;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            secrets::secret_get,
            secrets::secret_set,
            secrets::secret_delete,
            system::windows_accent_color,
            files::save_text_file,
            files::open_text_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Branchloom");
}
