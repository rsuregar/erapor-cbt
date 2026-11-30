use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct PosisiDesktop {
    pub lat: f64,
    pub lng: f64,
    pub akurasi_m: i64,
    pub palsu: bool,
}

/// Petakan nilai `CLAuthorizationStatus` CoreLocation macOS ke kontrak `PermissionState` web.
/// - 0 (`NotDetermined`) => `"prompt"`
/// - 1 (`Restricted`) | 2 (`Denied`) => `"denied"`
/// - 3 (`AuthorizedAlways`) | 4 (`AuthorizedWhenInUse`) => `"granted"`
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn peta_status_izin(status: i32) -> &'static str {
    match status {
        3 | 4 => "granted",
        1 | 2 => "denied",
        _ => "prompt",
    }
}

/// Validasi bacaan `CLLocation`: akurasi negatif menandakan bacaan belum valid.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn validasi_koordinat(lat: f64, lng: f64, akurasi_m: f64) -> Option<PosisiDesktop> {
    if !lat.is_finite() || !lng.is_finite() || !akurasi_m.is_finite() || akurasi_m < 0.0 {
        return None;
    }
    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lng) {
        return None;
    }
    Some(PosisiDesktop {
        lat,
        lng,
        akurasi_m: akurasi_m.round() as i64,
        palsu: false,
    })
}

#[cfg(target_os = "macos")]
mod core_location {
    use super::{peta_status_izin, validasi_koordinat, PosisiDesktop};
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, Bool, ProtocolObject};
    use objc2::{define_class, msg_send, AllocAnyThread, DefinedClass, Encode, Encoding};
    use objc2_foundation::{NSArray, NSDate, NSError, NSObject, NSObjectProtocol};
    use std::sync::mpsc::{self, Sender};
    use std::sync::Mutex;
    use std::time::Duration;
    use tauri::Manager;

    #[link(name = "CoreLocation", kind = "framework")]
    unsafe extern "C" {}

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct CLLocationCoordinate2D {
        latitude: f64,
        longitude: f64,
    }

    unsafe impl Encode for CLLocationCoordinate2D {
        const ENCODING: Encoding =
            Encoding::Struct("CLLocationCoordinate2D", &[f64::ENCODING, f64::ENCODING]);
    }

    struct DelegateIvars {
        tx: Mutex<Option<Sender<Result<PosisiDesktop, String>>>>,
    }

    define_class!(
        #[unsafe(super(NSObject))]
        #[ivars = DelegateIvars]
        struct CbtLokasiDelegate;

        unsafe impl NSObjectProtocol for CbtLokasiDelegate {}

        impl CbtLokasiDelegate {
            #[unsafe(method(locationManager:didUpdateLocations:))]
            fn did_update_locations(&self, manager: &AnyObject, locations: &NSArray<AnyObject>) {
                if let Some(terakhir) = locations.lastObject() {
                    if let Some(posisi) = baca_cllocation(&terakhir) {
                        unsafe {
                            let _: () = msg_send![manager, stopUpdatingLocation];
                        }
                        self.selesaikan(Ok(posisi));
                    }
                }
            }

            #[unsafe(method(locationManager:didFailWithError:))]
            fn did_fail_with_error(&self, manager: &AnyObject, error: &NSError) {
                let code = error.code();
                // kCLErrorLocationUnknown (0): CoreLocation masih mencari sinyal Wi-Fi/GPS.
                if code == 0 {
                    return;
                }
                unsafe {
                    let _: () = msg_send![manager, stopUpdatingLocation];
                }
                // kCLErrorDenied (1)
                let pesan = if code == 1 { "DITOLAK" } else { "TIDAK_ADA" };
                self.selesaikan(Err(pesan.to_string()));
            }

            #[unsafe(method(locationManagerDidChangeAuthorization:))]
            fn did_change_authorization(&self, manager: &AnyObject) {
                let status = baca_status_manager(manager);
                if status == 1 || status == 2 {
                    unsafe {
                        let _: () = msg_send![manager, stopUpdatingLocation];
                    }
                    self.selesaikan(Err("DITOLAK".to_string()));
                } else if status == 3 || status == 4 {
                    unsafe {
                        let _: () = msg_send![manager, startUpdatingLocation];
                    }
                }
            }

            #[unsafe(method(locationManager:didChangeAuthorizationStatus:))]
            fn did_change_authorization_legacy(&self, manager: &AnyObject, status: i32) {
                if status == 1 || status == 2 {
                    unsafe {
                        let _: () = msg_send![manager, stopUpdatingLocation];
                    }
                    self.selesaikan(Err("DITOLAK".to_string()));
                } else if status == 3 || status == 4 {
                    unsafe {
                        let _: () = msg_send![manager, startUpdatingLocation];
                    }
                }
            }
        }
    );

    impl CbtLokasiDelegate {
        fn new(tx: Sender<Result<PosisiDesktop, String>>) -> Retained<Self> {
            let this = Self::alloc().set_ivars(DelegateIvars {
                tx: Mutex::new(Some(tx)),
            });
            unsafe { msg_send![super(this), init] }
        }

        fn selesaikan(&self, hasil: Result<PosisiDesktop, String>) {
            if let Ok(mut guard) = self.ivars().tx.lock() {
                if let Some(tx) = guard.take() {
                    let _ = tx.send(hasil);
                }
            }
        }
    }

    fn baca_cllocation(loc: &AnyObject) -> Option<PosisiDesktop> {
        let coord: CLLocationCoordinate2D = unsafe { msg_send![loc, coordinate] };
        let akurasi: f64 = unsafe { msg_send![loc, horizontalAccuracy] };
        validasi_koordinat(coord.latitude, coord.longitude, akurasi)
    }

    fn baca_cllocation_segar(loc: &AnyObject, maks_umur_ms: u64) -> Option<PosisiDesktop> {
        if maks_umur_ms == 0 {
            return None;
        }
        let timestamp: Option<Retained<NSDate>> = unsafe { msg_send![loc, timestamp] };
        let ts = timestamp?;
        let umur_detik = -ts.timeIntervalSinceNow();
        if !umur_detik.is_finite() || umur_detik < 0.0 || umur_detik * 1000.0 > maks_umur_ms as f64
        {
            return None;
        }
        baca_cllocation(loc)
    }

    fn baca_status_manager(manager: &AnyObject) -> i32 {
        let responds: Bool = unsafe {
            msg_send![manager, respondsToSelector: objc2::sel!(authorizationStatus)]
        };
        if responds.as_bool() {
            unsafe { msg_send![manager, authorizationStatus] }
        } else if let Some(cls) = AnyClass::get(c"CLLocationManager") {
            unsafe { msg_send![cls, authorizationStatus] }
        } else {
            0
        }
    }

    fn layanan_lokasi_aktif() -> bool {
        let Some(cls) = AnyClass::get(c"CLLocationManager") else {
            return false;
        };
        let aktif: Bool = unsafe { msg_send![cls, locationServicesEnabled] };
        aktif.as_bool()
    }

    pub fn izin(app: &tauri::AppHandle) -> Result<String, String> {
        let (tx, rx) = mpsc::sync_channel::<String>(1);
        app.run_on_main_thread(move || {
            if !layanan_lokasi_aktif() {
                let _ = tx.send("denied".to_string());
                return;
            }
            let Some(cls) = AnyClass::get(c"CLLocationManager") else {
                let _ = tx.send("denied".to_string());
                return;
            };
            let manager: Retained<AnyObject> = unsafe { msg_send![cls, new] };
            let status = baca_status_manager(&manager);
            let _ = tx.send(peta_status_izin(status).to_string());
        })
        .map_err(|e| e.to_string())?;

        rx.recv_timeout(Duration::from_secs(3))
            .map_err(|_| "TIDAK_ADA".to_string())
    }

    struct SesiCoreLocation {
        manager: Retained<AnyObject>,
        _delegate: Retained<CbtLokasiDelegate>,
    }

    // Hanya dibuat dan dijatuhkan di main thread lewat `run_on_main_thread`.
    unsafe impl Send for SesiCoreLocation {}

    pub fn ambil(
        app: &tauri::AppHandle,
        maks_umur_ms: u64,
        batas_ms: u64,
    ) -> Result<PosisiDesktop, String> {
        let (tx_hasil, rx_hasil) = mpsc::channel::<Result<PosisiDesktop, String>>();
        let (tx_sesi, rx_sesi) = mpsc::sync_channel::<Option<SesiCoreLocation>>(1);
        let handle_awal = app.clone();

        app.run_on_main_thread(move || {
            if !layanan_lokasi_aktif() {
                let _ = tx_hasil.send(Err("DITOLAK".to_string()));
                let _ = tx_sesi.send(None);
                return;
            }
            let Some(cls) = AnyClass::get(c"CLLocationManager") else {
                let _ = tx_hasil.send(Err("TIDAK_DIDUKUNG".to_string()));
                let _ = tx_sesi.send(None);
                return;
            };

            let manager: Retained<AnyObject> = unsafe { msg_send![cls, new] };
            let status = baca_status_manager(&manager);
            if status == 1 || status == 2 {
                let _ = tx_hasil.send(Err("DITOLAK".to_string()));
                let _ = tx_sesi.send(None);
                return;
            }

            if status == 3 || status == 4 {
                let cached: Option<Retained<AnyObject>> = unsafe { msg_send![&manager, location] };
                if let Some(loc) = cached {
                    if let Some(posisi) = baca_cllocation_segar(&loc, maks_umur_ms) {
                        let _ = tx_hasil.send(Ok(posisi));
                        let _ = tx_sesi.send(None);
                        return;
                    }
                }
            }

            // Jika belum diizinkan (NotDetermined), turunkan sementara always_on_top agar dialog izin
            // sistem macOS tidak pernah tertutup jendela Exam Browser.
            if status == 0 {
                if let Some(jendela) = handle_awal.get_webview_window("main") {
                    let _ = jendela.set_always_on_top(false);
                }
            }

            let delegate = CbtLokasiDelegate::new(tx_hasil);
            let delegate_proto: &ProtocolObject<dyn NSObjectProtocol> =
                ProtocolObject::from_ref(&*delegate);
            unsafe {
                // kCLLocationAccuracyNearestTenMeters = 10.0 (cepat di Wi-Fi macOS, cukup akurat untuk radius sekolah)
                let _: () = msg_send![&manager, setDesiredAccuracy: 10.0f64];
                let _: () = msg_send![&manager, setDelegate: delegate_proto];
                if status == 0 {
                    let _: () = msg_send![&manager, requestWhenInUseAuthorization];
                }
                let _: () = msg_send![&manager, startUpdatingLocation];
            }

            let _ = tx_sesi.send(Some(SesiCoreLocation {
                manager,
                _delegate: delegate,
            }));
        })
        .map_err(|_| "TIDAK_ADA".to_string())?;

        let sesi = rx_sesi.recv_timeout(Duration::from_secs(3)).ok().flatten();
        let durasi = Duration::from_millis(batas_ms.clamp(3_000, 30_000));
        let hasil = match rx_hasil.recv_timeout(durasi) {
            Ok(res) => res,
            Err(_) => Err("WAKTU_HABIS".to_string()),
        };

        let handle_akhir = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(s) = sesi {
                unsafe {
                    let _: () = msg_send![&s.manager, stopUpdatingLocation];
                    let nil: *const AnyObject = std::ptr::null();
                    let _: () = msg_send![&s.manager, setDelegate: nil];
                }
                drop(s);
            }
            if crate::kios_macos::sedang_aktif() {
                if let Some(jendela) = handle_akhir.get_webview_window("main") {
                    let _ = jendela.set_always_on_top(true);
                }
            }
        });

        hasil
    }
}

#[tauri::command]
pub async fn izin_lokasi_desktop(app: tauri::AppHandle) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(move || core_location::izin(&app))
            .await
            .map_err(|_| "TIDAK_ADA".to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("TIDAK_DIDUKUNG".to_string())
    }
}

#[tauri::command]
pub async fn ambil_lokasi_desktop(
    app: tauri::AppHandle,
    maks_umur_ms: Option<u64>,
    batas_ms: Option<u64>,
) -> Result<PosisiDesktop, String> {
    #[cfg(target_os = "macos")]
    {
        let maks = maks_umur_ms.unwrap_or(0);
        let batas = batas_ms.unwrap_or(20_000);
        tauri::async_runtime::spawn_blocking(move || core_location::ambil(&app, maks, batas))
            .await
            .map_err(|_| "TIDAK_ADA".to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, maks_umur_ms, batas_ms);
        Err("TIDAK_DIDUKUNG".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memetakan_status_izin_core_location_dengan_benar() {
        assert_eq!(peta_status_izin(0), "prompt");
        assert_eq!(peta_status_izin(1), "denied");
        assert_eq!(peta_status_izin(2), "denied");
        assert_eq!(peta_status_izin(3), "granted");
        assert_eq!(peta_status_izin(4), "granted");
    }

    #[test]
    fn menolak_koordinat_atau_akurasi_tidak_valid() {
        assert!(validasi_koordinat(-5.15, 119.43, -1.0).is_none());
        assert!(validasi_koordinat(f64::NAN, 119.43, 12.0).is_none());
        assert!(validasi_koordinat(95.0, 119.43, 12.0).is_none());
        let valid = validasi_koordinat(-5.15, 119.43, 18.6).unwrap();
        assert_eq!(valid.akurasi_m, 19);
        assert!(!valid.palsu);
    }
}
