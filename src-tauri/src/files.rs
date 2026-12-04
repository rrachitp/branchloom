//! Import/export through native file dialogs. The chosen path is used and
//! discarded inside Rust, so the webview never gets general file access.

use std::fs;
use std::path::Path;
use tauri_plugin_dialog::DialogExt;

/// Largest file we are willing to import (matches MAX_FILE_BYTES in TypeScript).
const MAX_IMPORT_BYTES: u64 = 50 * 1024 * 1024;

#[derive(serde::Deserialize)]
pub struct Filter {
    name: String,
    extensions: Vec<String>,
}

/// Writes `contents` to a temporary file next to `path`, then renames it, so a
/// crash mid-write never leaves a half-written export behind.
pub fn write_atomic(path: &Path, contents: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp-branchloom");
    fs::write(&tmp, contents)?;
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

/// Shows a Save dialog and writes the file. Returns the file name, or None if cancelled.
#[tauri::command]
pub async fn save_text_file(
    app: tauri::AppHandle,
    default_name: String,
    contents: String,
    filters: Vec<Filter>,
) -> Result<Option<String>, String> {
    let mut dialog = app.dialog().file().set_file_name(&default_name);
    for f in &filters {
        let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(&f.name, &exts);
    }
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    write_atomic(&path, &contents).map_err(|e| e.to_string())?;
    Ok(path.file_name().map(|n| n.to_string_lossy().into_owned()))
}

#[derive(serde::Serialize)]
pub struct OpenedFile {
    name: String,
    contents: String,
}

/// Shows an Open dialog and returns the file's text, or None if cancelled.
#[tauri::command]
pub async fn open_text_file(
    app: tauri::AppHandle,
    filters: Vec<Filter>,
) -> Result<Option<OpenedFile>, String> {
    let mut dialog = app.dialog().file();
    for f in &filters {
        let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(&f.name, &exts);
    }
    let Some(chosen) = dialog.blocking_pick_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    read_limited(&path).map(Some)
}

pub fn read_limited(path: &Path) -> Result<OpenedFile, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_IMPORT_BYTES {
        return Err("The file is too large to import.".into());
    }
    let contents =
        fs::read_to_string(path).map_err(|_| "The file is not a text file.".to_string())?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(OpenedFile { name, contents })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_replaces_existing_file() {
        let dir = std::env::temp_dir().join(format!("branchloom-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("story.json");
        write_atomic(&path, "one").unwrap();
        write_atomic(&path, "two").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "two");
        assert!(!path.with_extension("tmp-branchloom").exists());
        let opened = read_limited(&path).unwrap();
        assert_eq!(opened.name, "story.json");
        assert_eq!(opened.contents, "two");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn read_rejects_binary() {
        let dir = std::env::temp_dir().join(format!("branchloom-bin-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("x.bin");
        fs::write(&path, [0xff, 0xfe, 0x00, 0xc3]).unwrap();
        assert!(read_limited(&path).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }
}
