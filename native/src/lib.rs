//! Opens a native window and paints one square into it.
//!
//! TypeScript drives this library through a small C interface. Every function
//! must be called from the main thread, which macOS requires for windows.

use std::cell::RefCell;
use std::ffi::{CStr, c_char};
use std::num::NonZeroU32;
use std::rc::Rc;
use std::time::Duration;

use softbuffer::{Context, Surface};
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::platform::pump_events::{EventLoopExtPumpEvents, PumpStatus};
use winit::window::{Window, WindowId};

/// Position and size in logical pixels, color as 0xRRGGBB.
#[derive(Clone, Copy)]
struct Square {
    x: f64,
    y: f64,
    size: f64,
    color: u32,
}

struct App {
    title: String,
    size: LogicalSize<f64>,
    background: u32,
    square: Option<Square>,
    window: Option<Rc<Window>>,
    surface: Option<Surface<Rc<Window>, Rc<Window>>>,
}

impl App {
    fn create_window(&mut self, event_loop: &ActiveEventLoop) -> Result<(), Box<dyn std::error::Error>> {
        let attributes = Window::default_attributes()
            .with_title(&self.title)
            .with_inner_size(self.size);
        let window = Rc::new(event_loop.create_window(attributes)?);
        let context = Context::new(window.clone())?;
        self.surface = Some(Surface::new(&context, window.clone())?);
        window.request_redraw();
        self.window = Some(window);
        Ok(())
    }

    fn paint(&mut self) -> Result<(), softbuffer::SoftBufferError> {
        let (Some(window), Some(surface)) = (&self.window, &mut self.surface) else {
            return Ok(());
        };
        let size = window.inner_size();
        let (Some(width), Some(height)) = (NonZeroU32::new(size.width), NonZeroU32::new(size.height)) else {
            return Ok(()); // Minimized.
        };

        surface.resize(width, height)?;
        let mut pixels = surface.buffer_mut()?;
        pixels.fill(self.background);
        if let Some(square) = self.square {
            fill_square(&mut pixels, size.width as usize, square, window.scale_factor());
        }
        window.pre_present_notify();
        pixels.present()
    }
}

/// Fills the part of the square that is inside the window.
fn fill_square(pixels: &mut [u32], width: usize, square: Square, scale: f64) {
    // `as usize` turns negative values into 0, which clips the top and left.
    let edge = |logical: f64| (logical * scale).round() as usize;
    let left = edge(square.x).min(width);
    let right = edge(square.x + square.size).min(width);
    let top = edge(square.y);
    let bottom = edge(square.y + square.size);

    for row in pixels.chunks_exact_mut(width).take(bottom).skip(top) {
        row[left..right.max(left)].fill(square.color);
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_none()
            && let Err(error) = self.create_window(event_loop)
        {
            eprintln!("could not create the window: {error}");
            event_loop.exit();
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                if let Some(window) = &self.window {
                    window.request_redraw();
                }
            }
            WindowEvent::RedrawRequested => {
                if let Err(error) = self.paint() {
                    eprintln!("could not paint the window: {error}");
                    event_loop.exit();
                }
            }
            _ => {}
        }
    }
}

struct Host {
    event_loop: EventLoop<()>,
    app: App,
}

impl Host {
    /// Handles pending events without waiting. Returns false once the app exits.
    fn pump(&mut self) -> bool {
        let status = self.event_loop.pump_app_events(Some(Duration::ZERO), &mut self.app);
        matches!(status, PumpStatus::Continue)
    }
}

thread_local! {
    static HOST: RefCell<Option<Host>> = const { RefCell::new(None) };
}

/// Opens the window. Returns false if that fails or a window is already open.
///
/// # Safety
/// `title` must point to a NUL-terminated string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn window_open(title: *const c_char, width: f64, height: f64, background: u32) -> bool {
    let title = unsafe { CStr::from_ptr(title) }.to_string_lossy().into_owned();
    HOST.with_borrow_mut(|slot| {
        if slot.is_some() {
            return false;
        }
        let event_loop = match EventLoop::new() {
            Ok(event_loop) => event_loop,
            Err(error) => {
                eprintln!("could not start the event loop: {error}");
                return false;
            }
        };
        let app = App {
            title,
            size: LogicalSize::new(width, height),
            background,
            square: None,
            window: None,
            surface: None,
        };
        let mut host = Host { event_loop, app };
        let opened = host.pump() && host.app.window.is_some();
        *slot = Some(host);
        opened
    })
}

/// Sets the square to draw and asks for a repaint.
#[unsafe(no_mangle)]
pub extern "C" fn window_set_square(x: f64, y: f64, size: f64, color: u32) {
    HOST.with_borrow_mut(|slot| {
        if let Some(host) = slot {
            host.app.square = Some(Square { x, y, size, color });
            if let Some(window) = &host.app.window {
                window.request_redraw();
            }
        }
    });
}

/// Handles pending window events. Returns false once the window has closed.
#[unsafe(no_mangle)]
pub extern "C" fn window_pump() -> bool {
    HOST.with_borrow_mut(|slot| {
        let open = slot.as_mut().is_some_and(Host::pump);
        if !open {
            *slot = None;
        }
        open
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn painted(x: f64, y: f64, scale: f64) -> Vec<u32> {
        let mut pixels = vec![0; 4 * 4];
        fill_square(&mut pixels, 4, Square { x, y, size: 2.0, color: 1 }, scale);
        pixels
    }

    #[test]
    fn fills_the_square() {
        assert_eq!(painted(1.0, 1.0, 1.0), [0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]);
    }

    #[test]
    fn scales_to_physical_pixels() {
        assert_eq!(painted(0.0, 0.0, 2.0), [1; 16]);
    }

    #[test]
    fn clips_to_the_window() {
        assert_eq!(painted(-1.0, 3.0, 1.0), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
        assert_eq!(painted(9.0, 9.0, 1.0), [0; 16]);
    }
}
