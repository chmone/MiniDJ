//! `audio route set|clear`: the per-app output device, as Windows' Volume mixer page sets it.

use super::cable::Cable;
use super::{endpoints, sessions};
use super::{Context, HelperError, Result};
use crate::cli::Target;
use serde_json::{json, Value};
use std::ffi::c_void;
use windows::core::{Interface, GUID, HRESULT, HSTRING, IUnknown};
use windows::Wdk::System::SystemServices::RtlGetVersion;
use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
use windows::Win32::System::WinRT::{IActivationFactory, RoGetActivationFactory};

const CLASS_ID: &str = "Windows.Media.Internal.AudioPolicyConfig";
const IID_21H2: GUID = GUID::from_u128(0xab3d4648_e242_459f_b02f_541c70306324);
const IID_DOWNLEVEL: GUID = GUID::from_u128(0x2a59116d_6c4f_45e0_a74f_707e3fef9258);
const BUILD_21H2: u32 = 21390;
const BUILD_1803: u32 = 17134;
/// Vtable slot of `SetPersistedDefaultAudioEndpoint`.
const SLOT_SET_PERSISTED_DEFAULT: usize = 25;
const FLOW_RENDER: i32 = 0;
const ROLES: [i32; 2] = [0 /* console */, 1 /* multimedia */];

type SetPersistedDefault = unsafe extern "system" fn(this: *mut c_void, pid: u32, flow: i32, role: i32, device: *mut c_void) -> HRESULT;

fn windows_build() -> u32 {
    let mut info = OSVERSIONINFOW { dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32, ..Default::default() };
    // SAFETY: `info` is a correctly sized, writable structure.
    let status = unsafe { RtlGetVersion(&mut info) };
    if status.is_ok() { info.dwBuildNumber } else { 0 }
}

/// The string the routing interface wants for a playback endpoint id.
fn packed_render_id(id: &str) -> String { format!(r"\\?\SWD#MMDEVAPI#{id}#{{e6327cad-dcec-4949-ae8a-991e976a79d2}}") }

/// The `AudioPolicyConfig` activation factory, as the interface that holds the routing methods.
struct AppRouting(IUnknown);

impl AppRouting {
    fn new() -> Result<AppRouting> {
        let build = windows_build();
        if build < BUILD_1803 {
            return Err(HelperError::Other(format!("per-app routing needs Windows 10 1803 or later (build {build})")));
        }
        let iid = if build >= BUILD_21H2 { IID_21H2 } else { IID_DOWNLEVEL };
        // SAFETY: COM is initialised in `win::run`; `raw` receives an owned reference on success.
        unsafe {
            let factory: IActivationFactory = RoGetActivationFactory(&HSTRING::from(CLASS_ID)).context("RoGetActivationFactory")?;
            let mut raw: *mut c_void = std::ptr::null_mut();
            factory.query(&iid, &mut raw).ok().context("AudioPolicyConfig QueryInterface")?;
            Ok(AppRouting(IUnknown::from_raw(raw)))
        }
    }

    /// Sends `pid`'s playback to `device` (a packed id), or back to the default when `None`.
    fn set(&self, pid: u32, device: Option<&HSTRING>) -> Result<()> {
        let this = self.0.as_raw();
        // SAFETY: slot 25 of this interface is `SetPersistedDefaultAudioEndpoint` with this signature;
        // the device string (or null) outlives each call.
        unsafe {
            let vtable = *(this as *const *const *const c_void);
            let call: SetPersistedDefault = std::mem::transmute(*vtable.add(SLOT_SET_PERSISTED_DEFAULT));
            let device_abi: *mut c_void = match device {
                Some(h) => std::mem::transmute_copy(h),
                None => std::ptr::null_mut(),
            };
            for role in ROLES {
                call(this, pid, FLOW_RENDER, role, device_abi).ok().context("SetPersistedDefaultAudioEndpoint")?;
            }
        }
        Ok(())
    }
}

fn pids_for(target: &Target) -> Result<Vec<u32>> {
    match target {
        Target::Pid(pid) => Ok(vec![*pid]),
        Target::Exe(name) => {
            let mut pids: Vec<u32> =
                sessions::list()?.into_iter().filter(|s| s.exe.eq_ignore_ascii_case(name)).map(|s| s.pid).collect();
            pids.sort_unstable();
            pids.dedup();
            Ok(pids)
        }
    }
}

pub fn run(set: bool, target: &Target, matcher: &str) -> Result<Value> {
    // Resolve the processes first: nothing to route is not an error, cable or no cable.
    let pids = pids_for(target)?;
    if pids.is_empty() {
        return Ok(json!({ "pids": pids }));
    }
    let device = if set {
        let en = endpoints::enumerator()?;
        let cable = Cable::find(&en, matcher)?;
        let Some(render) = cable.render.as_ref() else { return Err(HelperError::CableMissing(cable.json())) };
        Some(HSTRING::from(packed_render_id(&render.id)))
    } else {
        None
    };
    let routing = AppRouting::new()?;
    for &pid in &pids {
        routing.set(pid, device.as_ref())?;
    }
    Ok(json!({ "pids": pids }))
}
