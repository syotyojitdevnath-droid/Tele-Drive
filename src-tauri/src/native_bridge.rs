//! Bridge to the Android parts of the app: the foreground service, the scheduled jobs and the system
//! pickers. The Kotlin side is `NativeBridgePlugin.kt`.
//!
//! The page calls one command with a method name from a fixed list. No Telegram session, key or token
//! crosses this bridge: native code receives texts, counts and the addresses of files the user picked.

use serde_json::Value;
use tauri::{plugin::TauriPlugin, AppHandle, Wry};

/// Event the page listens to. Its payload is what the Kotlin side sent.
#[cfg(target_os = "android")]
const EVENT: &str = "teledrive-native";

/// Methods the page may call. Anything else is refused before it reaches native code.
const METHODS: &[&str] = &[
    "appState",
    "backgroundWorkDone",
    "configure",
    "createMappedDownload",
    "finishUploads",
    "listFolder",
    "notificationStatus",
    "openAppSettings",
    "openFile",
    "pickFiles",
    "pickFolder",
    "releaseUri",
    "reportUploads",
    "requestNotifications",
    "setBackgroundLock",
    "setFolderChecks",
    "setWatching",
    "thumbnail",
];

fn is_allowed(method: &str) -> bool {
    METHODS.contains(&method)
}

#[tauri::command]
pub async fn native_bridge(
    app: AppHandle,
    method: String,
    args: Option<Value>,
) -> Result<Value, String> {
    if !is_allowed(&method) {
        return Err(format!("Unknown native method: {method}"));
    }
    call(&app, &method, args.unwrap_or_else(|| serde_json::json!({}))).await
}

#[cfg(target_os = "android")]
struct Bridge(tauri::plugin::PluginHandle<Wry>);

#[cfg(target_os = "android")]
async fn call(app: &AppHandle, method: &str, args: Value) -> Result<Value, String> {
    use tauri::Manager;
    let bridge = app
        .try_state::<Bridge>()
        .ok_or_else(|| "The Android bridge is not ready".to_string())?;
    bridge
        .0
        .run_mobile_plugin_async::<Value>(method, args)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(not(target_os = "android"))]
async fn call(_app: &AppHandle, _method: &str, _args: Value) -> Result<Value, String> {
    Err("unsupported: this feature is only available on Android".to_string())
}

/// Registers the Kotlin plugin and forwards its events to the page. Does nothing on other platforms.
pub fn init() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("teledrive-native")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::{
                    ipc::{Channel, InvokeResponseBody},
                    Emitter, Manager,
                };

                #[derive(serde::Serialize)]
                struct EventChannel {
                    channel: Channel,
                }

                let handle = _api.register_android_plugin("com.teledrive.app", "NativeBridgePlugin")?;
                let events = _app.clone();
                let channel = Channel::new(move |body| {
                    if let InvokeResponseBody::Json(json) = body {
                        if let Ok(payload) = serde_json::from_str::<Value>(&json) {
                            let _ = events.emit(EVENT, payload);
                        }
                    }
                    Ok(())
                });
                handle.run_mobile_plugin::<()>("setEventChannel", EventChannel { channel })?;
                _app.manage(Bridge(handle));
            }
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_listed_methods_reach_native_code() {
        assert!(is_allowed("reportUploads"));
        // The event channel is set up by Rust itself and must not be replaceable from the page.
        assert!(!is_allowed("setEventChannel"));
        assert!(!is_allowed("registerListener"));
        assert!(!is_allowed("ReportUploads"));
        assert!(!is_allowed(""));
    }

    #[test]
    fn every_listed_method_exists_on_the_kotlin_side() {
        let kotlin = include_str!(
            "../gen/android/app/src/main/java/com/teledrive/app/NativeBridgePlugin.kt"
        );
        for method in METHODS {
            assert!(
                kotlin.contains(&format!("@Command\n  fun {method}(invoke: Invoke)")),
                "NativeBridgePlugin.kt has no command {method}"
            );
        }
    }
}
