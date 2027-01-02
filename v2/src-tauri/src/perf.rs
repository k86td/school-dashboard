//! Mesures de performance (feature `perf`), lancées et lues par `outils/perf.mjs`.

pub fn scenario<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    // Lancée à la main, sans les données fictives, cette version ne joue rien.
    let joue = std::env::var_os("DASHBOARD_PERF");
    tauri::plugin::Builder::new("perf")
        .js_init_script(joue.map_or("", |_| include_str!("../../outils/perf-page.js")))
        .build()
}

/// Commande : écrit les chiffres et ferme l'app.
#[tauri::command]
pub fn perf_rapport(app: tauri::AppHandle, mesures: serde_json::Value) {
    println!("PERF {mesures}");
    app.exit(0);
}
