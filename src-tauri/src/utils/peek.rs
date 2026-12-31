use super::fault_gate::Reason;
use tauri::{App, AppHandle, Listener, Manager, WebviewUrl, WebviewWindowBuilder};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetWindowLongW, SW_SHOWNOACTIVATE, SetWindowLongW, ShowWindowAsync, WS_EX_LAYERED, WS_EX_TRANSPARENT,
};

pub fn setup(app: &App) {
    let handle = app.handle().clone();
    app.listen("ririko-peek-ready", move |_| {
        if let Some(window) = handle.get_webview_window("ririko-peek")
            && let Ok(hwnd) = window.hwnd()
        {
            // Tauri's show() activates the WebView even when focus is disabled.
            // SAFETY: this is a live, in-process preview window.
            unsafe { ShowWindowAsync(hwnd.0, SW_SHOWNOACTIVATE) };
        }
    });

    let handle = app.handle().clone();
    app.listen("ririko-peek-hit", move |event| {
        let Some(window) = handle.get_webview_window("ririko-peek") else {
            return;
        };
        let Ok(hwnd) = window.hwnd() else { return };
        // Changing Tao window flags would restore the initial hidden state.
        // SAFETY: only toggle mouse pass-through on our own preview HWND.
        unsafe {
            let style = GetWindowLongW(hwnd.0, GWL_EXSTYLE) as u32;
            let mask = WS_EX_TRANSPARENT | WS_EX_LAYERED;
            let next = if event.payload() == "true" {
                style & !mask
            } else {
                style | mask
            };
            SetWindowLongW(hwnd.0, GWL_EXSTYLE, next as i32);
        }
    });
}

pub async fn show_fault(app: &AppHandle, reason: Reason) -> bool {
    let script = match reason {
        Reason::Recommend(index, delay) => {
            return show(app, &format!("window.__RIRIKO_RECOMMEND__=[{index},{delay}];"), 2).await;
        }
        Reason::Slow => return show(app, "window.__RIRIKO_FAULT__='slow';", 3).await,
        Reason::Recovered => "window.__RIRIKO_RECOVERED__=true;",
        Reason::Unclassified => "window.__RIRIKO_FAULT__='unclassified';",
        Reason::Crash => "window.__RIRIKO_FAULT__='crash';",
        Reason::Route => "window.__RIRIKO_FAULT__='route';",
        Reason::Dns => "window.__RIRIKO_FAULT__='dns';",
        Reason::Certificate => "window.__RIRIKO_FAULT__='certificate';",
        Reason::Authentication => "window.__RIRIKO_FAULT__='authentication';",
        Reason::Refused => "window.__RIRIKO_FAULT__='refused';",
        Reason::Timeout => "window.__RIRIKO_FAULT__='timeout';",
        Reason::Core => "window.__RIRIKO_FAULT__='core';",
        Reason::Delay => "window.__RIRIKO_FAULT__='delay';",
        Reason::Requests => "window.__RIRIKO_FAULT__='requests';",
    };
    // Recovery is informational and must not replace a first-connection invitation.
    show(app, script, if reason == Reason::Recovered { 0 } else { 2 }).await
}

// The holiday WebView is created by the frontend. Serialize native invitations
// and wait for the previous label to be released before building its replacement.
pub(super) async fn show(app: &AppHandle, script: &str, priority: u8) -> bool {
    static CLAIM: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = CLAIM.lock().await;
    if let Some(existing) = app.get_webview_window("ririko-peek") {
        let holiday = existing.url().is_ok_and(|url| url.query() == Some("holiday=1"));
        let first = existing.url().is_ok_and(|url| url.query() == Some("first=1"));
        let slow = existing.url().is_ok_and(|url| url.query() == Some("slow=1"));
        if !((holiday && priority != 3) || (priority == 2 && first) || (slow && matches!(priority, 1 | 2)))
            || existing.destroy().is_err()
        {
            return false;
        }
        for _ in 0..20 {
            if app.get_webview_window("ririko-peek").is_none() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        if app.get_webview_window("ririko-peek").is_some() {
            return false;
        }
    }
    WebviewWindowBuilder::new(
        app,
        "ririko-peek",
        WebviewUrl::App(
            if priority == 1 {
                "peek.html?first=1"
            } else if priority == 3 {
                "peek.html?slow=1"
            } else {
                "peek.html"
            }
            .into(),
        ),
    )
    .title(if priority == 1 {
        "莉莉子 · 首次连接"
    } else {
        "莉莉子 · 桌面探头"
    })
    .initialization_script(script)
    .inner_size(418., 288.)
    .visible(false)
    .transparent(true)
    .decorations(false)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(false)
    .focusable(false)
    .build()
    .is_ok()
}
