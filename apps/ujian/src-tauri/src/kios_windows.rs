use std::sync::atomic::{AtomicBool, Ordering};

#[cfg_attr(debug_assertions, allow(dead_code))]
static HOOK_AKTIF: AtomicBool = AtomicBool::new(false);
#[cfg_attr(debug_assertions, allow(dead_code))]
static UKURAN_TERKUNCI: AtomicBool = AtomicBool::new(false);

#[cfg(all(target_os = "windows", not(debug_assertions)))]
static HOOK_TERPASANG: std::sync::Once = std::sync::Once::new();
#[cfg(all(target_os = "windows", not(debug_assertions)))]
static SUBCLASS_TERPASANG: std::sync::Once = std::sync::Once::new();

#[allow(dead_code)]
pub fn sedang_aktif() -> bool {
    HOOK_AKTIF.load(Ordering::SeqCst)
}

#[allow(dead_code)]
pub fn atur_ukuran_terkunci(aktif: bool) {
    UKURAN_TERKUNCI.store(aktif, Ordering::SeqCst);
}

#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_TAB: u32 = 0x09;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_ESCAPE: u32 = 0x1B;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_SPACE: u32 = 0x20;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_SNAPSHOT: u32 = 0x2C;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_LWIN: u32 = 0x5B;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_RWIN: u32 = 0x5C;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_APPS: u32 = 0x5D;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_SLEEP: u32 = 0x5F;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_F4: u32 = 0x73;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_F11: u32 = 0x7A;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_BROWSER_BACK: u32 = 0xA6;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const VK_LAUNCH_APP2: u32 = 0xB7;

#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_SIZE: usize = 0xF000;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_MOVE: usize = 0xF010;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_MINIMIZE: usize = 0xF020;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_MAXIMIZE: usize = 0xF030;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_KEYMENU: usize = 0xF100;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_RESTORE: usize = 0xF120;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SC_TASKLIST: usize = 0xF130;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SWP_NOSIZE: u32 = 0x0001;
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
const SWP_NOMOVE: u32 = 0x0002;

/// Blokir perintah jendela Windows (Snap, Restore, Minimize, Move, Size, Alt+Space menu, Task List)
/// termasuk yang dipicu oleh gestur touchpad 3-jari atau layar sentuh.
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
pub fn apakah_syscommand_diblokir(w_param: usize) -> bool {
    let cmd = w_param & 0xFFF0;
    matches!(
        cmd,
        SC_SIZE | SC_MOVE | SC_MINIMIZE | SC_MAXIMIZE | SC_RESTORE | SC_KEYMENU | SC_TASKLIST
    )
}

/// Deteksi perubahan `WINDOWPOS` yang mengecilkan atau menggeser jendela keluar dari monitor penuh.
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
#[allow(clippy::too_many_arguments)]
pub fn apakah_posisi_jendela_menyusut(
    x: i32,
    y: i32,
    cx: i32,
    cy: i32,
    flags: u32,
    mon_left: i32,
    mon_top: i32,
    mon_right: i32,
    mon_bottom: i32,
) -> bool {
    let mon_w = mon_right - mon_left;
    let mon_h = mon_bottom - mon_top;
    if mon_w <= 0 || mon_h <= 0 {
        return false;
    }
    let ubah_ukuran = (flags & SWP_NOSIZE) == 0;
    let ubah_posisi = (flags & SWP_NOMOVE) == 0;
    (ubah_ukuran && (cx < mon_w || cy < mon_h))
        || (ubah_posisi && (x != mon_left || y != mon_top))
}

/// Evaluasi status aktif Exam Browser Windows (terlihat, tidak minimize, tidak di-cloak DWM di
/// Virtual Desktop lain oleh gestur touchpad 4-jari, dan foreground window adalah jendela kita).
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
pub fn evaluasi_aktif_jendela_windows(
    terlihat: bool,
    diminimalkan: bool,
    cloaked: u32,
    fg_milik_kita: bool,
) -> bool {
    terlihat && !diminimalkan && cloaked == 0 && fg_milik_kita
}

/// Tentukan apakah tombol/kombinasi tombol harus diblokir saat Exam Browser Windows aktif:
/// - `Win` kiri/kanan (Start Menu, Win+D, Win+E, Win+R, Win+Tab, Win+G)
/// - `Apps` (menu konteks), `Sleep`, `PrintScreen` (`VK_SNAPSHOT`), `F11`, tombol peluncur perangkat keras
/// - `Alt+Tab`, `Alt+Esc`, `Alt+Space`, `Alt+F4`, `Ctrl+Esc` / `Ctrl+Shift+Esc`
#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
pub fn apakah_tombol_kios_diblokir(vk_code: u32, alt_down: bool, ctrl_down: bool) -> bool {
    if vk_code == VK_LWIN
        || vk_code == VK_RWIN
        || vk_code == VK_APPS
        || vk_code == VK_SLEEP
        || vk_code == VK_SNAPSHOT
        || vk_code == VK_F11
        || (VK_BROWSER_BACK..=VK_LAUNCH_APP2).contains(&vk_code)
    {
        return true;
    }
    if alt_down && (vk_code == VK_TAB || vk_code == VK_ESCAPE || vk_code == VK_SPACE || vk_code == VK_F4) {
        return true;
    }
    if ctrl_down && vk_code == VK_ESCAPE {
        return true;
    }
    false
}

#[cfg(all(target_os = "windows", not(debug_assertions)))]
mod win32 {
    use super::{
        apakah_posisi_jendela_menyusut, apakah_syscommand_diblokir, apakah_tombol_kios_diblokir,
        HOOK_AKTIF, SUBCLASS_TERPASANG, SWP_NOMOVE, SWP_NOSIZE, UKURAN_TERKUNCI,
    };
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicIsize, Ordering};

    const WH_KEYBOARD_LL: i32 = 13;
    const WM_KEYDOWN: usize = 0x0100;
    const WM_KEYUP: usize = 0x0101;
    const WM_SYSKEYDOWN: usize = 0x0104;
    const WM_SYSKEYUP: usize = 0x0105;
    const WM_WINDOWPOSCHANGING: u32 = 0x0046;
    const WM_SYSCOMMAND: u32 = 0x0112;
    const GWLP_WNDPROC: i32 = -4;
    const MONITOR_DEFAULTTONEAREST: u32 = 0x0000_0002;
    const LLKHF_ALTDOWN: u32 = 0x0000_0020;
    const VK_CONTROL: i32 = 0x11;

    static PREV_WNDPROC: AtomicIsize = AtomicIsize::new(0);

    #[repr(C)]
    struct RECT {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct MONITORINFO {
        cb_size: u32,
        rc_monitor: RECT,
        rc_work: RECT,
        dw_flags: u32,
    }

    #[repr(C)]
    struct WINDOWPOS {
        hwnd: *mut c_void,
        hwnd_insert_after: *mut c_void,
        x: i32,
        y: i32,
        cx: i32,
        cy: i32,
        flags: u32,
    }

    #[repr(C)]
    #[allow(non_snake_case)]
    struct KBDLLHOOKSTRUCT {
        vkCode: u32,
        scanCode: u32,
        flags: u32,
        time: u32,
        dwExtraInfo: usize,
    }

    #[repr(C)]
    #[allow(non_snake_case)]
    struct POINT {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[allow(non_snake_case)]
    struct MSG {
        hwnd: *mut c_void,
        message: u32,
        wParam: usize,
        lParam: isize,
        time: u32,
        pt: POINT,
    }

    type HookProc = unsafe extern "system" fn(i32, usize, isize) -> isize;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetWindowsHookExW(
            id_hook: i32,
            lpfn: Option<HookProc>,
            hmod: *mut c_void,
            dw_thread_id: u32,
        ) -> *mut c_void;
        fn CallNextHookEx(
            hhk: *mut c_void,
            n_code: i32,
            w_param: usize,
            l_param: isize,
        ) -> isize;
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn GetMessageW(
            lp_msg: *mut MSG,
            h_wnd: *mut c_void,
            w_msg_filter_min: u32,
            w_msg_filter_max: u32,
        ) -> i32;
        fn TranslateMessage(lp_msg: *const MSG) -> i32;
        fn DispatchMessageW(lp_msg: *const MSG) -> isize;
        fn SetWindowLongPtrW(h_wnd: *mut c_void, n_index: i32, dw_new_long: isize) -> isize;
        fn CallWindowProcW(
            lp_prev_wnd_func: isize,
            h_wnd: *mut c_void,
            msg: u32,
            w_param: usize,
            l_param: isize,
        ) -> isize;
        fn DefWindowProcW(h_wnd: *mut c_void, msg: u32, w_param: usize, l_param: isize) -> isize;
        fn MonitorFromWindow(hwnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(h_monitor: *mut c_void, lpmi: *mut MONITORINFO) -> i32;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        fn IsIconic(hwnd: *mut c_void) -> i32;
        fn GetForegroundWindow() -> *mut c_void;
        fn IsChild(hwnd_parent: *mut c_void, hwnd: *mut c_void) -> i32;
    }

    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmGetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *mut c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    const DWMWA_CLOAKED: u32 = 14;

    pub fn status_cloaked_hwnd(hwnd: *mut c_void) -> u32 {
        if hwnd.is_null() {
            return 0;
        }
        let mut cloaked: u32 = 0;
        let hr = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                (&mut cloaked as *mut u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            )
        };
        if hr == 0 {
            cloaked
        } else {
            0
        }
    }

    pub fn jendela_masih_aktif_hwnd(hwnd: *mut c_void) -> bool {
        if hwnd.is_null() {
            return true;
        }
        let terlihat = unsafe { IsWindowVisible(hwnd) } != 0;
        let diminimalkan = unsafe { IsIconic(hwnd) } != 0;
        let cloaked = status_cloaked_hwnd(hwnd);
        let fg = unsafe { GetForegroundWindow() };
        let fg_milik_kita = !fg.is_null() && (fg == hwnd || unsafe { IsChild(hwnd, fg) } != 0);
        super::evaluasi_aktif_jendela_windows(terlihat, diminimalkan, cloaked, fg_milik_kita)
    }

    unsafe extern "system" fn kiosk_wnd_proc(
        hwnd: *mut c_void,
        msg: u32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        if HOOK_AKTIF.load(Ordering::Acquire) {
            if msg == WM_SYSCOMMAND && apakah_syscommand_diblokir(w_param) {
                return 0;
            }
            if msg == WM_WINDOWPOSCHANGING && UKURAN_TERKUNCI.load(Ordering::Acquire) && l_param != 0
            {
                let hmon = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
                if !hmon.is_null() {
                    let mut mi = MONITORINFO {
                        cb_size: std::mem::size_of::<MONITORINFO>() as u32,
                        rc_monitor: RECT {
                            left: 0,
                            top: 0,
                            right: 0,
                            bottom: 0,
                        },
                        rc_work: RECT {
                            left: 0,
                            top: 0,
                            right: 0,
                            bottom: 0,
                        },
                        dw_flags: 0,
                    };
                    if unsafe { GetMonitorInfoW(hmon, &mut mi) } != 0 {
                        let wp = unsafe { &mut *(l_param as *mut WINDOWPOS) };
                        if apakah_posisi_jendela_menyusut(
                            wp.x,
                            wp.y,
                            wp.cx,
                            wp.cy,
                            wp.flags,
                            mi.rc_monitor.left,
                            mi.rc_monitor.top,
                            mi.rc_monitor.right,
                            mi.rc_monitor.bottom,
                        ) {
                            wp.x = mi.rc_monitor.left;
                            wp.y = mi.rc_monitor.top;
                            wp.cx = mi.rc_monitor.right - mi.rc_monitor.left;
                            wp.cy = mi.rc_monitor.bottom - mi.rc_monitor.top;
                            wp.flags &= !(SWP_NOSIZE | SWP_NOMOVE);
                        }
                    }
                }
            }
        }
        let prev = PREV_WNDPROC.load(Ordering::Acquire);
        if prev != 0 {
            unsafe { CallWindowProcW(prev, hwnd, msg, w_param, l_param) }
        } else {
            unsafe { DefWindowProcW(hwnd, msg, w_param, l_param) }
        }
    }

    pub fn pasang_kunci_jendela_hwnd(hwnd: *mut c_void) {
        if hwnd.is_null() {
            return;
        }
        SUBCLASS_TERPASANG.call_once(|| unsafe {
            let prev = SetWindowLongPtrW(hwnd, GWLP_WNDPROC, kiosk_wnd_proc as usize as isize);
            if prev != 0 {
                PREV_WNDPROC.store(prev, Ordering::Release);
            }
        });
    }

    unsafe extern "system" fn ll_keyboard_proc(
        n_code: i32,
        w_param: usize,
        l_param: isize,
    ) -> isize {
        if n_code >= 0 && HOOK_AKTIF.load(Ordering::Acquire) {
            let kb = unsafe { &*(l_param as *const KBDLLHOOKSTRUCT) };
            if w_param == WM_KEYDOWN || w_param == WM_SYSKEYDOWN {
                let alt_down = (kb.flags & LLKHF_ALTDOWN) != 0;
                let ctrl_down = (unsafe { GetAsyncKeyState(VK_CONTROL) } as u16 & 0x8000) != 0;
                if apakah_tombol_kios_diblokir(kb.vkCode, alt_down, ctrl_down) {
                    return 1;
                }
            } else if w_param == WM_KEYUP || w_param == WM_SYSKEYUP {
                // Blokir juga KEYUP tombol mandiri (terutama Win) agar Start Menu tidak terbuka saat tombol dilepas.
                if apakah_tombol_kios_diblokir(kb.vkCode, false, false) {
                    return 1;
                }
            }
        }
        unsafe { CallNextHookEx(std::ptr::null_mut(), n_code, w_param, l_param) }
    }

    pub fn pasang_hook_latar() {
        std::thread::spawn(|| unsafe {
            let hook = SetWindowsHookExW(
                WH_KEYBOARD_LL,
                Some(ll_keyboard_proc),
                std::ptr::null_mut(),
                0,
            );
            if hook.is_null() {
                return;
            }
            let mut msg = std::mem::zeroed::<MSG>();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }
}

#[cfg_attr(any(debug_assertions, not(target_os = "windows")), allow(dead_code))]
pub fn apakah_jendela_tersembunyi_dwm(window: &tauri::WebviewWindow) -> bool {
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    if let Ok(hwnd) = window.hwnd() {
        return win32::status_cloaked_hwnd(hwnd.0) != 0;
    }
    #[cfg(not(all(target_os = "windows", not(debug_assertions))))]
    let _ = window;
    false
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn jendela_masih_aktif(window: &tauri::WebviewWindow) -> bool {
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    if let Ok(hwnd) = window.hwnd() {
        return win32::jendela_masih_aktif_hwnd(hwnd.0);
    }
    window.is_focused().unwrap_or(true)
}

#[cfg_attr(debug_assertions, allow(dead_code))]
pub fn pasang_kunci_jendela(window: &tauri::WebviewWindow) {
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    if let Ok(hwnd) = window.hwnd() {
        win32::pasang_kunci_jendela_hwnd(hwnd.0);
    }
    #[cfg(not(all(target_os = "windows", not(debug_assertions))))]
    let _ = window;
}

pub fn atur_aktif(aktif: bool) {
    if !aktif {
        UKURAN_TERKUNCI.store(false, Ordering::SeqCst);
    }
    HOOK_AKTIF.store(aktif, Ordering::SeqCst);
    #[cfg(all(target_os = "windows", not(debug_assertions)))]
    if aktif {
        HOOK_TERPASANG.call_once(win32::pasang_hook_latar);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memblokir_tombol_windows_dan_pintasan_pindah_aplikasi() {
        assert!(apakah_tombol_kios_diblokir(VK_LWIN, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_RWIN, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_APPS, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_SLEEP, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_SNAPSHOT, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_F11, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_BROWSER_BACK, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_LAUNCH_APP2, false, false));
        assert!(apakah_tombol_kios_diblokir(VK_TAB, true, false));
        assert!(apakah_tombol_kios_diblokir(VK_ESCAPE, true, false));
        assert!(apakah_tombol_kios_diblokir(VK_SPACE, true, false));
        assert!(apakah_tombol_kios_diblokir(VK_F4, true, false));
        assert!(apakah_tombol_kios_diblokir(VK_ESCAPE, false, true));
    }

    #[test]
    fn mengizinkan_tombol_ketik_dan_pintasan_pengawas() {
        // Huruf biasa, Spasi/Tab/Esc tanpa Alt/Ctrl, Ctrl+Shift+Q/X tetap lolos.
        assert!(!apakah_tombol_kios_diblokir(0x41, false, false));
        assert!(!apakah_tombol_kios_diblokir(VK_SPACE, false, false));
        assert!(!apakah_tombol_kios_diblokir(VK_TAB, false, false));
        assert!(!apakah_tombol_kios_diblokir(VK_ESCAPE, false, false));
        assert!(!apakah_tombol_kios_diblokir(0x51, false, true));
        assert!(!apakah_tombol_kios_diblokir(VK_F4, false, false));
    }

    #[test]
    fn memblokir_syscommand_resize_minimize_restore_dan_menjaga_ukuran_monitor() {
        assert!(apakah_syscommand_diblokir(SC_RESTORE));
        assert!(apakah_syscommand_diblokir(SC_RESTORE | 0x0002));
        assert!(apakah_syscommand_diblokir(SC_MINIMIZE));
        assert!(apakah_syscommand_diblokir(SC_MAXIMIZE));
        assert!(apakah_syscommand_diblokir(SC_SIZE));
        assert!(apakah_syscommand_diblokir(SC_MOVE));
        assert!(apakah_syscommand_diblokir(SC_KEYMENU));
        assert!(apakah_syscommand_diblokir(SC_TASKLIST));
        assert!(!apakah_syscommand_diblokir(0xF140)); // SC_SCREENSAVE dll

        // Menyusut ke setengah layar (960x1080 atau 1280x800 di 1920x1080) -> harus terdeteksi
        assert!(apakah_posisi_jendela_menyusut(0, 0, 960, 1080, 0, 0, 0, 1920, 1080));
        assert!(apakah_posisi_jendela_menyusut(320, 140, 1280, 800, 0, 0, 0, 1920, 1080));
        // Hanya perubahan z-order (SWP_NOSIZE | SWP_NOMOVE) -> tidak dicegat
        assert!(!apakah_posisi_jendela_menyusut(
            0,
            0,
            0,
            0,
            SWP_NOSIZE | SWP_NOMOVE,
            0,
            0,
            1920,
            1080
        ));
        // Full monitor penuh -> tidak menyusut
        assert!(!apakah_posisi_jendela_menyusut(0, 0, 1920, 1080, 0, 0, 0, 1920, 1080));
    }

    #[test]
    fn evaluasi_aktif_jendela_windows_deteksi_virtual_desktop_cloaked_dan_fokus() {
        assert!(evaluasi_aktif_jendela_windows(true, false, 0, true));
        assert!(!evaluasi_aktif_jendela_windows(false, false, 0, true));
        assert!(!evaluasi_aktif_jendela_windows(true, true, 0, true));
        // DWM_CLOAKED_SHELL (2) saat pengguna menggeser 4 jari ke Virtual Desktop lain
        assert!(!evaluasi_aktif_jendela_windows(true, false, 2, true));
        assert!(!evaluasi_aktif_jendela_windows(true, false, 0, false));
    }
}
