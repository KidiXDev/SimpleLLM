use std::{collections::HashMap, sync::Mutex};

use tauri::{
    Manager, Runtime, State, UriSchemeContext,
    http::{Request, Response, StatusCode, header},
};

pub const SCHEME: &str = "pluginview";

// Plugin pages get no network, no app origin and no IPC; scripts and styles stay inline.
const CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; \
    img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; \
    form-action 'none'; sandbox allow-scripts";

/// Plugin view documents, by the token the frame loads them with.
#[derive(Default)]
pub struct Views(Mutex<HashMap<String, String>>);

#[tauri::command]
pub fn view_set(views: State<'_, Views>, id: String, html: Option<String>) {
    let mut docs = views.0.lock().unwrap_or_else(|e| e.into_inner());
    match html {
        Some(html) => docs.insert(id, html),
        None => docs.remove(&id),
    };
}

pub fn serve<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_start_matches('/');
    let views = ctx.app_handle().state::<Views>();
    let doc = views
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(id)
        .cloned();
    let builder = Response::builder()
        .header(header::CONTENT_SECURITY_POLICY, CSP)
        .header(header::CACHE_CONTROL, "no-store");
    match doc {
        Some(html) => builder
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .body(html.into_bytes()),
        None => builder.status(StatusCode::NOT_FOUND).body(Vec::new()),
    }
    .unwrap_or_default()
}
