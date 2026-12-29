//! Window icons. On Windows a window has two: the small one (title bar) and the big one
//! (Alt+Tab). Tauri only sets the small one, so the big one is set here.

use tauri::{image::Image, AppHandle, WebviewWindow};

/// Shows the Urano icon.
pub fn apply_default(app: &AppHandle, window: &WebviewWindow) {
    if let Some(icon) = app.default_window_icon() {
        let _ = window.set_icon(icon.clone());
    }
    #[cfg(target_os = "windows")]
    big::set(window, big::from_executable());
}

/// Shows an image chosen by the user.
pub fn apply_custom(window: &WebviewWindow, image: &image::RgbaImage) {
    let (width, height) = image.dimensions();
    let _ = window.set_icon(Image::new_owned(image.as_raw().clone(), width, height));
    #[cfg(target_os = "windows")]
    big::set(window, big::from_image(image));
}

#[cfg(target_os = "windows")]
mod big {
    use std::collections::HashMap;
    use std::sync::Mutex;
    use tauri::WebviewWindow;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateIcon, DestroyIcon, GetSystemMetrics, LoadImageW, SendMessageW, HICON, ICON_BIG,
        IMAGE_ICON, LR_DEFAULTCOLOR, SM_CXICON, WM_SETICON,
    };

    /// Id that tauri-build gives to icon.ico inside the executable.
    const EXECUTABLE_ICON_ID: usize = 32512;

    /// Icon in use by each window, by label, to free it when it is replaced.
    static IN_USE: Mutex<Option<HashMap<String, isize>>> = Mutex::new(None);

    fn size() -> i32 {
        unsafe { GetSystemMetrics(SM_CXICON) }.max(32)
    }

    pub fn from_executable() -> Option<HICON> {
        unsafe {
            let module = GetModuleHandleW(None).ok()?;
            LoadImageW(
                Some(module.into()),
                PCWSTR(EXECUTABLE_ICON_ID as *const u16),
                IMAGE_ICON,
                size(),
                size(),
                LR_DEFAULTCOLOR,
            )
            .ok()
            .map(|handle| HICON(handle.0))
        }
    }

    pub fn from_image(image: &image::RgbaImage) -> Option<HICON> {
        let side = size() as u32;
        let (pixels, mask) = icon_pixels(image, side);
        unsafe {
            CreateIcon(None, side as i32, side as i32, 1, 32, mask.as_ptr(), pixels.as_ptr()).ok()
        }
    }

    /// Fits the image in a transparent square and returns its BGRA pixels and the 1-bit mask.
    pub(super) fn icon_pixels(image: &image::RgbaImage, side: u32) -> (Vec<u8>, Vec<u8>) {
        let fitted = image::DynamicImage::ImageRgba8(image.clone())
            .resize(side, side, image::imageops::FilterType::Lanczos3)
            .to_rgba8();
        let mut square = image::RgbaImage::new(side, side);
        let left = (side - fitted.width()) / 2;
        let top = (side - fitted.height()) / 2;
        image::imageops::replace(&mut square, &fitted, left.into(), top.into());

        let mut pixels = square.into_raw();
        for pixel in pixels.chunks_exact_mut(4) {
            pixel.swap(0, 2);
        }
        // The alpha channel already says what is transparent; rows are padded to 16 bits
        let mask = vec![0; (side.div_ceil(16) * 2 * side) as usize];
        (pixels, mask)
    }

    pub fn set(window: &WebviewWindow, icon: Option<HICON>) {
        let (Some(icon), Ok(hwnd)) = (icon, window.hwnd()) else {
            return;
        };
        unsafe {
            SendMessageW(
                hwnd,
                WM_SETICON,
                Some(WPARAM(ICON_BIG as usize)),
                Some(LPARAM(icon.0 as isize)),
            );
        }
        let previous = IN_USE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get_or_insert_with(HashMap::new)
            .insert(window.label().to_string(), icon.0 as isize);
        if let Some(previous) = previous {
            let _ = unsafe { DestroyIcon(HICON(previous as *mut _)) };
        }
    }
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::big::{from_image, icon_pixels};

    #[test]
    fn big_icon_keeps_the_proportions_and_uses_bgra() {
        let red = image::RgbaImage::from_pixel(64, 32, image::Rgba([255, 0, 0, 255]));
        let (pixels, mask) = icon_pixels(&red, 32);
        assert_eq!(pixels.len(), 32 * 32 * 4);
        assert_eq!(mask.len(), 32 * 4);
        // Empty strip above, image in the middle
        assert_eq!(&pixels[..4], &[0, 0, 0, 0]);
        let middle = (16 * 32 + 16) * 4;
        assert_eq!(&pixels[middle..middle + 4], &[0, 0, 255, 255]);
        assert!(from_image(&red).is_some());
    }
}
