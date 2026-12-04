//! API keys live in the operating system's credential store, never in plain
//! files: Windows Credential Manager, macOS Keychain or the Linux keyring.

const SERVICE: &str = "dev.rrachitp.branchloom";

/// Keys are short provider ids chosen by the app; reject anything else so the
/// webview cannot probe unrelated credentials.
fn validate_key(key: &str) -> Result<(), String> {
    let ok = !key.is_empty()
        && key.len() <= 64
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if ok {
        Ok(())
    } else {
        Err("invalid secret key".into())
    }
}

#[cfg(desktop)]
fn entry(key: &str) -> Result<keyring::Entry, String> {
    validate_key(key)?;
    keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub fn secret_get(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(desktop)]
#[tauri::command]
pub fn secret_set(key: String, value: String) -> Result<(), String> {
    if value.len() > 4096 {
        return Err("secret too long".into());
    }
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
pub fn secret_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

// Mobile builds (v0.3 roadmap) will use the platform keystore via a plugin.
#[cfg(mobile)]
#[tauri::command]
pub fn secret_get(key: String) -> Result<Option<String>, String> {
    validate_key(&key)?;
    Err("secure storage is not available on this platform yet".into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn secret_set(key: String, _value: String) -> Result<(), String> {
    validate_key(&key)?;
    Err("secure storage is not available on this platform yet".into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn secret_delete(key: String) -> Result<(), String> {
    validate_key(&key)
}

#[cfg(test)]
mod tests {
    use super::validate_key;

    #[test]
    fn accepts_provider_ids() {
        assert!(validate_key("prov_abc-123").is_ok());
    }

    #[test]
    fn rejects_bad_keys() {
        assert!(validate_key("").is_err());
        assert!(validate_key("a/b").is_err());
        assert!(validate_key("x y").is_err());
        assert!(validate_key(&"a".repeat(65)).is_err());
    }
}
