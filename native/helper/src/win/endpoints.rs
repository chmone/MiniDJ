//! Listing sound endpoints (playback and recording devices) and their defaults.

use super::{Context, Result};
use serde_json::{json, Value};
use windows::core::{HRESULT, PWSTR};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Foundation::ERROR_NOT_FOUND;
use windows::Win32::Media::Audio::{
    eCapture, eConsole, eRender, EDataFlow, ERole, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE,
    DEVICE_STATEMASK_ALL, DEVICE_STATE_ACTIVE, DEVICE_STATE_DISABLED, DEVICE_STATE_NOTPRESENT, DEVICE_STATE_UNPLUGGED,
};
use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PropVariantToStringAlloc};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL, STGM_READ};

pub struct Endpoint {
    pub id: String,
    pub name: String,
    pub state: DEVICE_STATE,
    pub device: IMMDevice,
}

impl Endpoint {
    pub fn active(&self) -> bool { self.state == DEVICE_STATE_ACTIVE }

    /// `{"id","name","state"}`, the shape `cable` prints.
    pub fn json(&self) -> Value { json!({ "id": self.id, "name": self.name, "state": state_name(self.state) }) }
}

pub fn state_name(state: DEVICE_STATE) -> &'static str {
    match state {
        DEVICE_STATE_ACTIVE => "active",
        DEVICE_STATE_DISABLED => "disabled",
        DEVICE_STATE_NOTPRESENT => "notpresent",
        DEVICE_STATE_UNPLUGGED => "unplugged",
        _ => "unknown",
    }
}

pub fn enumerator() -> Result<IMMDeviceEnumerator> {
    // SAFETY: COM is initialised in `win::run`.
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.context("MMDeviceEnumerator")
}

/// Takes ownership of a string Windows allocated with `CoTaskMemAlloc`.
///
/// # Safety
/// `p` must be null or a null-terminated string allocated with `CoTaskMemAlloc`.
pub unsafe fn take_co_string(p: PWSTR) -> String {
    if p.is_null() {
        return String::new();
    }
    let text = unsafe { p.to_string() }.unwrap_or_default();
    unsafe { CoTaskMemFree(Some(p.0 as *const _)) };
    text
}

fn friendly_name(device: &IMMDevice) -> Option<String> {
    // SAFETY: plain COM calls on a live device; the PROPVARIANT is cleared after use.
    unsafe {
        let store = device.OpenPropertyStore(STGM_READ).ok()?;
        let mut value = store.GetValue(&PKEY_Device_FriendlyName).ok()?;
        let text = PropVariantToStringAlloc(&value).map(|p| take_co_string(p));
        let _ = PropVariantClear(&mut value);
        text.ok()
    }
}

/// Every endpoint of one direction whose state is in `mask`.
pub fn list(en: &IMMDeviceEnumerator, flow: EDataFlow, mask: DEVICE_STATE) -> Result<Vec<Endpoint>> {
    let mut out = Vec::new();
    // SAFETY: plain COM calls; the id string is freed by `take_co_string`.
    unsafe {
        let collection = en.EnumAudioEndpoints(flow, mask).context("EnumAudioEndpoints")?;
        let count = collection.GetCount().context("IMMDeviceCollection::GetCount")?;
        for i in 0..count {
            let device = collection.Item(i).context("IMMDeviceCollection::Item")?;
            let id = take_co_string(device.GetId().context("IMMDevice::GetId")?);
            let state = device.GetState().context("IMMDevice::GetState")?;
            let name = friendly_name(&device).unwrap_or_default();
            out.push(Endpoint { id, name, state, device });
        }
    }
    Ok(out)
}

/// Every endpoint of one direction, in any state.
pub fn list_all(en: &IMMDeviceEnumerator, flow: EDataFlow) -> Result<Vec<Endpoint>> {
    list(en, flow, DEVICE_STATE(DEVICE_STATEMASK_ALL))
}

/// The id of the default endpoint for a direction and role, or `None` when there is none.
pub fn default_id(en: &IMMDeviceEnumerator, flow: EDataFlow, role: ERole) -> Result<Option<String>> {
    // SAFETY: plain COM calls; the id string is freed by `take_co_string`.
    unsafe {
        match en.GetDefaultAudioEndpoint(flow, role) {
            Ok(device) => Ok(Some(take_co_string(device.GetId().context("IMMDevice::GetId")?))),
            Err(e) if e.code() == HRESULT::from_win32(ERROR_NOT_FOUND.0) => Ok(None),
            Err(e) => Err(e).context("GetDefaultAudioEndpoint"),
        }
    }
}

/// The first endpoint whose friendly name contains `matcher`.
pub fn find<'a>(endpoints: &'a [Endpoint], matcher: &str) -> Option<&'a Endpoint> {
    endpoints.iter().find(|e| e.name.contains(matcher))
}

/// `audio devices`
pub fn devices_json() -> Result<Value> {
    let en = enumerator()?;
    let mut out = serde_json::Map::new();
    for (key, flow) in [("render", eRender), ("capture", eCapture)] {
        let default = default_id(&en, flow, eConsole)?;
        let items: Vec<Value> = list_all(&en, flow)?
            .iter()
            .map(|e| {
                json!({
                    "id": e.id,
                    "name": e.name,
                    "state": state_name(e.state),
                    "default": default.as_deref() == Some(e.id.as_str()),
                })
            })
            .collect();
        out.insert(key.into(), Value::Array(items));
    }
    Ok(Value::Object(out))
}
