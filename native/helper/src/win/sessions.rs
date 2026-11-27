//! `audio sessions`: the apps that have sound sessions open on active playback endpoints.

use super::endpoints::{self, Endpoint};
use super::{Context, HelperError, Result};
use serde_json::{json, Value};
use windows::core::{Interface, PWSTR};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::Media::Audio::{
    eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2, ISimpleAudioVolume, DEVICE_STATE_ACTIVE,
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

/// Visits every sound session on every active playback endpoint with its process id,
/// skipping the system sounds session (pid 0). An endpoint or a session that Windows will not
/// describe is skipped, so one bad device cannot hide the sessions on the others.
fn each(mut visit: impl FnMut(&Endpoint, &IAudioSessionControl2, u32) -> Result<()>) -> Result<()> {
    let en = endpoints::enumerator()?;
    for endpoint in endpoints::list(&en, eRender, DEVICE_STATE_ACTIVE)? {
        // SAFETY: plain COM calls on live objects.
        unsafe {
            let Ok(manager) = endpoint.device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let Ok(sessions) = manager.GetSessionEnumerator() else { continue };
            let Ok(count) = sessions.GetCount() else { continue };
            for i in 0..count {
                let Ok(control) = sessions.GetSession(i) else { continue };
                let Ok(control) = control.cast::<IAudioSessionControl2>() else { continue };
                let Ok(pid) = control.GetProcessId() else { continue };
                if pid != 0 {
                    visit(&endpoint, &control, pid)?;
                }
            }
        }
    }
    Ok(())
}

/// Every sound session on every active playback endpoint, skipping the system sounds session (pid 0).
pub fn list() -> Result<Vec<Session>> {
    let mut out = Vec::new();
    each(|endpoint, control, pid| {
        // SAFETY: plain COM call on a live session.
        let active = unsafe { control.GetState() }.map(|s| s == AudioSessionStateActive).unwrap_or(false);
        out.push(Session {
            pid,
            exe: exe_name(pid).unwrap_or_default(),
            device: endpoint.name.clone(),
            device_id: endpoint.id.clone(),
            active,
        });
        Ok(())
    })?;
    Ok(out)
}

/// Applies `change` to the simple volume control of every sound session of process `pid`.
fn each_volume(pid: u32, mut change: impl FnMut(&ISimpleAudioVolume) -> Result<()>) -> Result<()> {
    let mut found = false;
    each(|_, control, session_pid| {
        if session_pid == pid {
            change(&control.cast::<ISimpleAudioVolume>().context("ISimpleAudioVolume")?)?;
            found = true;
        }
        Ok(())
    })?;
    if found { Ok(()) } else { Err(HelperError::Other(format!("no sound session for process {pid}"))) }
}

/// Mutes or unmutes every sound session of process `pid`.
pub fn set_mute(pid: u32, mute: bool) -> Result<()> {
    // SAFETY: plain COM call on a live session; no event context.
    each_volume(pid, |v| unsafe { v.SetMute(mute, std::ptr::null()) }.context("ISimpleAudioVolume::SetMute"))
}

/// Unmutes every sound session of process `pid` and sets it to full session volume.
pub fn unmute_full(pid: u32) -> Result<()> {
    each_volume(pid, |v| {
        // SAFETY: plain COM calls on a live session; no event context.
        unsafe {
            v.SetMute(false, std::ptr::null()).context("ISimpleAudioVolume::SetMute")?;
            v.SetMasterVolume(1.0, std::ptr::null()).context("ISimpleAudioVolume::SetMasterVolume")
        }
    })
}

pub fn sessions_json() -> Result<Value> {
    let items: Vec<Value> = list()?
        .iter()
        .map(|s| json!({ "pid": s.pid, "exe": s.exe, "device": s.device, "deviceId": s.device_id, "active": s.active }))
        .collect();
    Ok(json!({ "sessions": items }))
}
