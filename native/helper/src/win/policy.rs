//! The undocumented `IPolicyConfig` interface, used to switch endpoints on and off and to set defaults.
// The interface keeps the method names Windows gives them.
#![allow(non_snake_case)]

use super::{Context, Result};
use windows::core::{BOOL, GUID, HRESULT, HSTRING, PCWSTR};
use windows::Win32::Media::Audio::ERole;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows_core::{interface, IUnknown, IUnknown_Vtbl};

#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: IUnknown {
    fn GetMixFormat(&self, device: PCWSTR, format: *mut *mut core::ffi::c_void) -> HRESULT;
    fn GetDeviceFormat(&self, device: PCWSTR, default: BOOL, format: *mut *mut core::ffi::c_void) -> HRESULT;
    fn ResetDeviceFormat(&self, device: PCWSTR) -> HRESULT;
    fn SetDeviceFormat(&self, device: PCWSTR, endpoint: *mut core::ffi::c_void, mix: *mut core::ffi::c_void) -> HRESULT;
    fn GetProcessingPeriod(&self, device: PCWSTR, default: BOOL, a: *mut i64, b: *mut i64) -> HRESULT;
    fn SetProcessingPeriod(&self, device: PCWSTR, a: *mut i64) -> HRESULT;
    fn GetShareMode(&self, device: PCWSTR, mode: *mut core::ffi::c_void) -> HRESULT;
    fn SetShareMode(&self, device: PCWSTR, mode: *mut core::ffi::c_void) -> HRESULT;
    fn GetPropertyValue(&self, device: PCWSTR, store: BOOL, key: *const core::ffi::c_void, value: *mut core::ffi::c_void) -> HRESULT;
    fn SetPropertyValue(&self, device: PCWSTR, store: BOOL, key: *const core::ffi::c_void, value: *mut core::ffi::c_void) -> HRESULT;
    fn SetDefaultEndpoint(&self, device: PCWSTR, role: ERole) -> HRESULT;
    fn SetEndpointVisibility(&self, device: PCWSTR, visible: BOOL) -> HRESULT;
}

const CLSID_POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

pub struct PolicyConfig(IPolicyConfig);

impl PolicyConfig {
    pub fn new() -> Result<PolicyConfig> {
        // SAFETY: COM is initialised in `win::run`.
        let inner = unsafe { CoCreateInstance(&CLSID_POLICY_CONFIG, None, CLSCTX_ALL) }.context("PolicyConfig")?;
        Ok(PolicyConfig(inner))
    }

    /// Switches an endpoint on (`true`) or off (`false`).
    pub fn set_enabled(&self, id: &str, enabled: bool) -> Result<()> {
        let id = HSTRING::from(id);
        // SAFETY: `id` is a null-terminated string that outlives the call.
        unsafe { self.0.SetEndpointVisibility(PCWSTR(id.as_ptr()), BOOL::from(enabled)) }.ok().context("SetEndpointVisibility")
    }

    pub fn set_default(&self, id: &str, role: ERole) -> Result<()> {
        let id = HSTRING::from(id);
        // SAFETY: `id` is a null-terminated string that outlives the call.
        unsafe { self.0.SetDefaultEndpoint(PCWSTR(id.as_ptr()), role) }.ok().context("SetDefaultEndpoint")
    }
}
