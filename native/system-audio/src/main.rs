mod spectrum;

use spectrum::{Analyzer, QUIET_RMS, SampleEncoding};
use std::error::Error;
use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use wasapi::{DeviceEnumerator, Direction, Role, SampleType, StreamMode, initialize_mta};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
static STOPPED: AtomicBool = AtomicBool::new(false);

fn main() -> Result<()> {
    let arguments: Vec<_> = std::env::args_os().collect();
    if arguments.get(1).is_some_and(|argument| argument == "--move-file") {
        return move_file(&arguments);
    }
    // Electron keeps stdin open while it owns the capture process.
    thread::spawn(|| {
        let _ = io::stdin().read(&mut [0; 1]);
        STOPPED.store(true, Ordering::Relaxed);
    });
    initialize_mta().ok()?;
    let enumerator = DeviceEnumerator::new()?;
    let mut output = io::BufWriter::new(io::stdout().lock());
    let mut waiting = false;
    while !STOPPED.load(Ordering::Relaxed) {
        match capture(&enumerator, &mut output, &mut waiting) {
            Ok(()) => {}
            Err(error) if !waiting => {
                waiting = true;
                status(&mut output, "waiting")?;
                eprintln!("WASAPI: {error}");
            }
            Err(_) => {}
        }
        if waiting {
            thread::sleep(Duration::from_millis(800));
        }
    }
    Ok(())
}

fn move_file(arguments: &[std::ffi::OsString]) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn MoveFileW(from: *const u16, to: *const u16) -> i32;
    }

    let [_, _, from, to] = arguments else {
        return Err("The move command requires a source and destination".into());
    };
    let from: Vec<_> = from.encode_wide().chain([0]).collect();
    let to: Vec<_> = to.encode_wide().chain([0]).collect();
    // MoveFileW fails atomically when the destination already exists.
    if unsafe { MoveFileW(from.as_ptr(), to.as_ptr()) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    Ok(())
}

fn status(output: &mut impl Write, state: &str) -> io::Result<()> {
    writeln!(output, "{{\"status\":\"{state}\"}}")?;
    output.flush()
}

fn capture(
    enumerator: &DeviceEnumerator,
    output: &mut impl Write,
    waiting: &mut bool,
) -> Result<()> {
    let device = enumerator.get_default_device_for_role(Direction::Render, Role::Multimedia)?;
    let device_id = device.get_id()?;
    let mut client = device.get_iaudioclient()?;
    let format = client.get_mixformat()?;
    let encoding = match (format.get_subformat()?, format.get_bitspersample()) {
        (SampleType::Float, 32) => SampleEncoding::Float32,
        (SampleType::Int, 16) => SampleEncoding::Pcm16,
        (SampleType::Int, 24) => SampleEncoding::Pcm24,
        (SampleType::Int, 32) => SampleEncoding::Pcm32,
        _ => return Err("Unsupported output sample format".into()),
    };
    let block = format.get_blockalign() as usize;
    let mut analyzer = Analyzer::new(format.get_samplespersec());
    // A capture stream opened on a render endpoint uses AUDCLNT_STREAMFLAGS_LOOPBACK.
    let mode = StreamMode::EventsShared {
        autoconvert: false,
        buffer_duration_hns: 0,
    };
    client.initialize_client(&format, Direction::Capture, mode, None)?;
    let event = client.set_get_eventhandle()?;
    let capture = client.get_audiocaptureclient()?;
    let mut buffer = vec![0; client.get_buffer_size()? as usize * block];
    client.start_stream()?;
    *waiting = false;
    status(output, "ready")?;

    let started_at = Instant::now();
    let mut last_device_check = Instant::now();
    let mut last_emit = Instant::now();
    let mut last_packet_at = Instant::now();
    let mut has_samples = false;
    let mut emitted_silence = false;
    while !STOPPED.load(Ordering::Relaxed) {
        // An idle render endpoint may stop signalling. A timeout is normal.
        let _ = event.wait_for_event(70);
        loop {
            let (frames, info) = capture.read_from_device(&mut buffer)?;
            if frames == 0 {
                break;
            }
            if info.flags.data_discontinuity {
                analyzer.clear();
            }
            analyzer.push(
                &buffer[..frames as usize * block],
                block,
                encoding,
                info.flags.silent,
            );
            has_samples = true;
            last_packet_at = Instant::now();
        }
        // Clear stale ring buffer and emit one silence frame when packets cease
        if !has_samples && !emitted_silence && last_packet_at.elapsed() >= Duration::from_millis(240) {
            analyzer.clear();
            let frame = analyzer.analyze_at(started_at.elapsed().as_millis() as u64);
            serde_json::to_writer(&mut *output, &frame)?;
            writeln!(output)?;
            output.flush()?;
            emitted_silence = true;
            last_emit = Instant::now();
        }
        if last_emit.elapsed() >= Duration::from_millis(33) && has_samples {
            let frame = analyzer.analyze_at(started_at.elapsed().as_millis() as u64);
            let quiet = frame.rms <= QUIET_RMS;
            if !quiet || !emitted_silence {
                serde_json::to_writer(&mut *output, &frame)?;
                writeln!(output)?;
                output.flush()?;
            }
            emitted_silence = quiet;
            has_samples = false;
            last_emit = Instant::now();
        }
        if last_device_check.elapsed() >= Duration::from_millis(800) {
            let active_device =
                enumerator.get_default_device_for_role(Direction::Render, Role::Multimedia)?;
            if active_device.get_id()? != device_id {
                break;
            }
            last_device_check = Instant::now();
        }
    }
    client.stop_stream()?;
    Ok(())
}
