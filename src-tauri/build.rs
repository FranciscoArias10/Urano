use std::{env, fs, path::Path};

fn main() {
    embed_google_client();
    tauri_build::build();
}

/// Puts the Google OAuth client in the binary, so people who install Urano can sign in without
/// configuring anything. It comes from the environment or from the project's `.env`, which is
/// never committed. Google does not treat the secret of a desktop client as confidential.
fn embed_google_client() {
    let dotenv = Path::new("../.env");
    let file = fs::read_to_string(dotenv).unwrap_or_default();
    if dotenv.exists() {
        println!("cargo:rerun-if-changed=../.env");
    }
    for key in ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] {
        println!("cargo:rerun-if-env-changed={key}");
        let from_file = || {
            file.lines().find_map(|line| {
                let (name, value) = line.trim().split_once('=')?;
                (name.trim_start_matches('\u{feff}').trim() == key).then(|| value.to_string())
            })
        };
        let value = env::var(key).ok().filter(|v| !v.trim().is_empty()).or_else(from_file);
        let value = value.unwrap_or_default();
        let value = value.trim().trim_matches(['"', '\'']);
        if value.is_empty() {
            println!("cargo:warning={key} is not set: this build cannot sign in with Google");
        }
        println!("cargo:rustc-env=URANO_{key}={value}");
    }
}
