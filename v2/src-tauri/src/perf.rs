//! Mesures de performance (feature `perf`) : la page joue `outils/perf-page.js`
//! et rend ses chiffres sur la sortie standard, lue par `outils/perf.mjs`.

pub fn scenario<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("perf")
        .js_init_script(include_str!("../../outils/perf-page.js"))
        .build()
}

/// Commande : écrit les chiffres et ferme l'app.
#[tauri::command]
pub fn perf_rapport(app: tauri::AppHandle, mesures: serde_json::Value) {
    println!("PERF {mesures}");
    app.exit(0);
}
