use tauri::WebviewWindow;
use widget_core::types::WindowGeometry;

/// Manages Windows 11 window layering while keeping the widget natively accessible
/// via Alt+Tab and the Taskbar (no `WS_EX_TOOLWINDOW` override).
/// Supported modes:
/// - `"normal"` (default): standard focusable window visible in Alt+Tab and Taskbar.
/// - `"always_on_top"`: floats above normal windows, still accessible in Alt+Tab.
/// - `"desktop_pinned"`: stays behind normal windows via `WM_WINDOWPOSCHANGING` → `HWND_BOTTOM`,
///   still accessible in Alt+Tab without reparenting WebView2 into `Progman`/`WorkerW`.
#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL,
    };
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_BOTTOM, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, WINDOWPOS, WM_WINDOWPOSCHANGING,
    };

    static PINNED_STATE: AtomicBool = AtomicBool::new(false);
    static TOPMOST_STATE: AtomicBool = AtomicBool::new(false);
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
        if msg == WM_WINDOWPOSCHANGING && lparam.0 != 0 {
            let wp = &mut *(lparam.0 as *mut WINDOWPOS);
            if PINNED_STATE.load(Ordering::Relaxed) {
                wp.hwndInsertAfter = HWND_BOTTOM;
            } else if TOPMOST_STATE.load(Ordering::Relaxed) {
                wp.hwndInsertAfter = HWND_TOPMOST;
            }
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub fn setup_tool_window(window: &WebviewWindow, mode: &str) {
        if let Ok(hwnd_raw) = window.hwnd() {
            let hwnd = HWND(hwnd_raw.0);
            unsafe {
                if !SUBCLASS_INSTALLED.swap(true, Ordering::SeqCst) {
                    let _ = SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0);
                }
            }
            set_window_mode(window, mode);
        }
    }

    pub fn set_window_mode(window: &WebviewWindow, mode: &str) {
        let pinned = mode == "desktop_pinned";
        let topmost = mode == "always_on_top";
        PINNED_STATE.store(pinned, Ordering::SeqCst);
        TOPMOST_STATE.store(topmost, Ordering::SeqCst);
        if let Ok(hwnd_raw) = window.hwnd() {
            let hwnd = HWND(hwnd_raw.0);
            unsafe {
                match mode {
                    "desktop_pinned" => {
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
                            HWND_BOTTOM,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }
                    "always_on_top" => {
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
                    _ => {
                        // "normal": standard Alt+Tab window above desktop, below focused apps
                        let _ = SetWindowPos(
                            hwnd,
                            HWND_NOTOPMOST,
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

    pub fn setup_tool_window(window: &WebviewWindow, mode: &str) {
        set_window_mode(window, mode);
    }

    pub fn set_window_mode(window: &WebviewWindow, mode: &str) {
        let _ = window.set_always_on_top(mode == "always_on_top");
    }

    pub fn is_geometry_visible(_geo: &WindowGeometry) -> bool {
        true
    }
}

pub use imp::{is_geometry_visible, set_window_mode, setup_tool_window};
