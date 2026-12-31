use tauri::WebviewWindow;
use widget_core::types::WindowGeometry;

/// Applies Windows 11 (including 24H2) desktop pinning:
/// - `WS_EX_TOOLWINDOW` hides the widget from Alt+Tab and the taskbar.
/// - When `pinned == true`, installs a window subclass intercepting
///   `WM_WINDOWPOSCHANGING` to keep `hwndInsertAfter = HWND_BOTTOM`,
///   so clicking the widget never covers normal app windows (and avoids
///   WebView2 reparenting glitches under Win11 24H2 WorkerW).
#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{MonitorFromRect, GetMonitorInfoW, MONITORINFO, MONITOR_DEFAULTTONULL};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_BOTTOM,
        HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WINDOWPOS,
        WM_WINDOWPOSCHANGING, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };

    static PINNED_STATE: AtomicBool = AtomicBool::new(true);
    static SUBCLASS_INSTALLED: AtomicBool = AtomicBool::new(false);
    const SUBCLASS_ID: usize = 0x5641_4E47; // "VANG"

    unsafe extern "system" fn subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid: usize,
        _ref_data: usize,
    ) -> LRESULT {
        if msg == WM_WINDOWPOSCHANGING && PINNED_STATE.load(Ordering::Relaxed) && lparam.0 != 0 {
            let wp = &mut *(lparam.0 as *mut WINDOWPOS);
            wp.hwndInsertAfter = HWND_BOTTOM;
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub fn setup_tool_window(window: &WebviewWindow, pinned: bool) {
        if let Ok(hwnd_raw) = window.hwnd() {
            let hwnd = HWND(hwnd_raw.0);
            unsafe {
                let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                let desired = (ex_style | (WS_EX_TOOLWINDOW.0 as isize)) & !(WS_EX_APPWINDOW.0 as isize);
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);

                if !SUBCLASS_INSTALLED.swap(true, Ordering::SeqCst) {
                    let _ = SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0);
                }
            }
            set_window_mode(window, pinned);
        }
    }

    pub fn set_window_mode(window: &WebviewWindow, pinned: bool) {
        PINNED_STATE.store(pinned, Ordering::SeqCst);
        if let Ok(hwnd_raw) = window.hwnd() {
            let hwnd = HWND(hwnd_raw.0);
            unsafe {
                if pinned {
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_BOTTOM,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                } else {
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
        }
    }

    pub fn is_geometry_visible(geo: &WindowGeometry) -> bool {
        let rect = RECT {
            left: geo.x,
            top: geo.y,
            right: geo.x + geo.width as i32,
            bottom: geo.y + geo.height as i32,
        };
        unsafe {
            let mon = MonitorFromRect(&rect, MONITOR_DEFAULTTONULL);
            if mon.is_invalid() {
                return false;
            }
            let mut info = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            GetMonitorInfoW(mon, &mut info).as_bool()
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;

    pub fn setup_tool_window(window: &WebviewWindow, pinned: bool) {
        set_window_mode(window, pinned);
    }

    pub fn set_window_mode(window: &WebviewWindow, pinned: bool) {
        let _ = window.set_always_on_top(!pinned);
    }

    pub fn is_geometry_visible(_geo: &WindowGeometry) -> bool {
        true
    }
}

pub use imp::{is_geometry_visible, set_window_mode, setup_tool_window};
