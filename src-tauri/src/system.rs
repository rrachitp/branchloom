//! Small OS integrations.

/// Converts the DWM `AccentColor` DWORD (0xAABBGGRR) to `#rrggbb`.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn abgr_to_hex(value: u32) -> String {
    let r = value & 0xFF;
    let g = (value >> 8) & 0xFF;
    let b = (value >> 16) & 0xFF;
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// The user's Windows accent colour, or `None` on other systems.
#[tauri::command]
pub fn windows_accent_color() -> Option<String> {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey("Software\\Microsoft\\Windows\\DWM")
            .ok()?;
        let value: u32 = key.get_value("AccentColor").ok()?;
        Some(abgr_to_hex(value))
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::abgr_to_hex;

    #[test]
    fn converts_abgr() {
        // Windows stores blue-green-red with alpha in the top byte.
        assert_eq!(abgr_to_hex(0xFFD77800), "#0078d7");
        assert_eq!(abgr_to_hex(0x00000000), "#000000");
    }
}
