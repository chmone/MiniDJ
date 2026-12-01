//! `corner-hud`: tells whether the Corner HUD is running, by the named mutex it holds while it runs.

use super::{HelperError, Result};
use serde_json::{json, Value};
use windows::core::{w, HRESULT};
use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, ERROR_FILE_NOT_FOUND};
use windows::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};

/// What opening the mutex came to: it exists, it does not, or Windows said something else.
#[derive(Debug, PartialEq, Eq)]
enum Seen { Held, Absent, Failed }

/// A mutex that is refused for lack of rights exists; only "not found" means it does not.
fn classify(code: HRESULT) -> Seen {
    if code == HRESULT::from_win32(ERROR_ACCESS_DENIED.0) { Seen::Held }
    else if code == HRESULT::from_win32(ERROR_FILE_NOT_FOUND.0) { Seen::Absent }
    else { Seen::Failed }
}

pub fn run() -> Result<Value> {
    // SAFETY: the name is a valid, nul-terminated wide string; a handle that opens is closed at once.
    match unsafe { OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, w!("Local\\VoicemeeterCornerHUD_OneInstance")) } {
        Ok(handle) => {
            let _ = unsafe { CloseHandle(handle) };
            Ok(json!({ "running": true }))
        }
        Err(e) => match classify(e.code()) {
            Seen::Held => Ok(json!({ "running": true })),
            Seen::Absent => Ok(json!({ "running": false })),
            Seen::Failed => Err(HelperError::Other(format!("OpenMutexW: {} (0x{:08X})", e.message(), e.code().0 as u32))),
        },
    }
}

#[cfg(test)] mod tests { use super::*;
  #[test] fn only_not_found_means_not_running() {
    assert_eq!(classify(HRESULT::from_win32(ERROR_ACCESS_DENIED.0)), Seen::Held);
    assert_eq!(classify(HRESULT::from_win32(ERROR_FILE_NOT_FOUND.0)), Seen::Absent);
    assert_eq!(classify(HRESULT::from_win32(87)), Seen::Failed);
  }
}
