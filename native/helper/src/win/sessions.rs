//! `audio sessions`: the apps that have sound sessions open on active playback endpoints.

use super::endpoints;
use super::{Context, Result};
use serde_json::{json, Value};
use windows::core::{Interface, PWSTR};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::Media::Audio::{
    eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2, DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::CLSCTX_ALL;
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};

pub struct Session {
    pub pid: u32,
    /// The executable's file name, for example `Spotify.exe`; empty when Windows will not say.
    pub exe: String,
    pub device: String,
    pub device_id: String,
    pub active: bool,
}

/// The file name of a running process's executable.
fn exe_name(pid: u32) -> Option<String> {
    // SAFETY: the handle is closed before returning; the buffer length is passed in and updated.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let done = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(process);
        done.ok()?;
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit('\\').next().map(str::to_string)
    }
}

/// Every sound session on every active playback endpoint, skipping the system sounds session (pid 0).
pub fn list() -> Result<Vec<Session>> {
    let en = endpoints::enumerator()?;
    let mut out = Vec::new();
    for endpoint in endpoints::list(&en, eRender, DEVICE_STATE_ACTIVE)? {
        // SAFETY: plain COM calls on live objects.
        unsafe {
            let Ok(manager) = endpoint.device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let sessions = manager.GetSessionEnumerator().context("GetSessionEnumerator")?;
            let count = sessions.GetCount().context("IAudioSessionEnumerator::GetCount")?;
            for i in 0..count {
                let control = sessions.GetSession(i).context("IAudioSessionEnumerator::GetSession")?;
                let Ok(control) = control.cast::<IAudioSessionControl2>() else { continue };
                let Ok(pid) = control.GetProcessId() else { continue };
                if pid == 0 {
                    continue;
                }
                let active = control.GetState().map(|s| s == AudioSessionStateActive).unwrap_or(false);
                out.push(Session {
                    pid,
                    exe: exe_name(pid).unwrap_or_default(),
                    device: endpoint.name.clone(),
                    device_id: endpoint.id.clone(),
                    active,
                });
            }
        }
    }
    Ok(out)
}

pub fn sessions_json() -> Result<Value> {
    let items: Vec<Value> = list()?
        .iter()
        .map(|s| json!({ "pid": s.pid, "exe": s.exe, "device": s.device, "deviceId": s.device_id, "active": s.active }))
        .collect();
    Ok(json!({ "sessions": items }))
}
