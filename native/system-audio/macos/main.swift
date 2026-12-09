import Accelerate
import CoreAudio
import Darwin
import Foundation

private let windowSize = 2048
private let ringCapacity = 8192 // power of 2 for lock-free SPSC ring buffer
private let ringMask = ringCapacity - 1
private let binCount = 48
private let hannPowerComp: Float = 1.0 / 0.375

private struct AudioFailure: Error {
    let operation: String
    let status: OSStatus
}

private func check(_ status: OSStatus, _ operation: String) throws {
    if status != noErr { throw AudioFailure(operation: operation, status: status) }
}

/// Lock-free single-producer / single-consumer ring buffer for Core Audio's RT IOProc thread.
/// Avoids NSLock/ObjC calls on the real-time audio thread while preserving full stereo clamping.
private final class SampleWindow {
    private let buffer: UnsafeMutablePointer<SIMD2<Float>>
    private var writeIndex: Int64 = 0
    private var readIndex: Int64 = 0

    init() {
        buffer = .allocate(capacity: ringCapacity)
        buffer.initialize(repeating: .zero, count: ringCapacity)
    }

    deinit {
        buffer.deinitialize(count: ringCapacity)
        buffer.deallocate()
    }

    @inline(__always)
    private static func clampSample(_ v: Float) -> Float {
        if !v.isFinite { return 0 }
        return max(-1.0, min(1.0, v))
    }

    func push(_ input: UnsafePointer<AudioBufferList>) {
        let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
        guard let first = buffers.first, let data = first.mData, first.mNumberChannels > 0 else { return }
        let left = data.assumingMemoryBound(to: Float.self)
        let stride = Int(first.mNumberChannels)
        var count = Int(first.mDataByteSize) / (stride * MemoryLayout<Float>.stride)
        var right = left.advanced(by: stride > 1 && count > 0 ? 1 : 0)
        var rightStride = stride
        if stride == 1, buffers.count > 1, let second = buffers[1].mData, buffers[1].mNumberChannels > 0 {
            right = second.assumingMemoryBound(to: Float.self)
            rightStride = Int(buffers[1].mNumberChannels)
            count = min(count, Int(buffers[1].mDataByteSize) / (rightStride * MemoryLayout<Float>.stride))
        }
        guard count > 0 else { return }
        var w = writeIndex
        let start = max(0, count - ringCapacity)
        for frame in start..<count {
            let a = Self.clampSample(left[frame * stride])
            let b = Self.clampSample(right[frame * rightStride])
            buffer[Int(w) & ringMask] = SIMD2(a, b)
            w &+= 1
        }
        OSMemoryBarrier()
        writeIndex = w
    }

    func copy(to target: inout [SIMD2<Float>]) -> Bool {
        OSMemoryBarrier()
        let w = writeIndex
        if w == readIndex { return false }
        readIndex = w
        let start = w &- Int64(windowSize)
        for index in 0..<windowSize {
            let pos = start &+ Int64(index)
            target[index] = pos >= 0 ? buffer[Int(pos) & ringMask] : .zero
        }
        return true
    }
}

private struct Spectrum: Encodable {
    let bass: Float
    let mid: Float
    let high: Float
    let rms: Float
    let bins: [Float]
    let ts_ms: UInt64
}

private struct LogBinSpec {
    let loIdx: Int
    let hiIdx: Int
    let centerF: Float
}

private func dbNormalize(_ power: Float, _ floorDb: Float, _ ceilDb: Float) -> Float {
    if power <= 1e-10 { return 0 }
    let db = 10.0 * log10f(power)
    return max(0, min(1, (db - floorDb) / (ceilDb - floorDb)))
}

private final class Analyzer {
    private let fft: FFTSetup
    private let order = vDSP_Length(windowSize.trailingZeroBitCount)
    private let window = (0..<windowSize).map { 0.5 - 0.5 * cos(2 * Float.pi * Float($0) / Float(windowSize)) }
    private let bandRanges: [(Int, Int)]
    private let logBins: [LogBinSpec]
    private var samples = [SIMD2<Float>](repeating: .zero, count: windowSize)
    private var real = [Float](repeating: 0, count: windowSize)
    private var imag = [Float](repeating: 0, count: windowSize)
    private var powerBuf = [Float](repeating: 0, count: windowSize / 2)

    init(sampleRate: Float) throws {
        guard let fft = vDSP_create_fftsetup(order, FFTRadix(kFFTRadix2)) else {
            throw AudioFailure(operation: "vDSP_create_fftsetup", status: -1)
        }
        self.fft = fft
        let safeRate = max(8_000, min(384_000, sampleRate))
        let nyquist = safeRate / 2
        let binHz = safeRate / Float(windowSize)
        let maxIdx = min(windowSize / 2 - 1, max(2, Int(floor(min(16_000, nyquist) / binHz))))
        func hzToIdx(_ hz: Float) -> Int { max(1, min(maxIdx, Int(round(hz / binHz)))) }
        let bassEnd = hzToIdx(220)
        let midEnd = min(maxIdx, max(bassEnd + 1, hzToIdx(2400)))
        bandRanges = [(1, bassEnd), (bassEnd + 1, midEnd), (min(maxIdx, midEnd + 1), maxIdx)]

        let top = max(60, min(16_000, nyquist))
        let low: Float = 30
        let ratio = top / low
        logBins = (0..<binCount).map { b in
            let f0 = low * powf(ratio, Float(b) / Float(binCount))
            let f1 = low * powf(ratio, Float(b + 1) / Float(binCount))
            let centerF = max(1, min(Float(maxIdx), sqrt(f0 * f1) / binHz))
            let loIdx = max(1, min(maxIdx, Int(floor(f0 / binHz))))
            let hiIdx = max(loIdx, min(maxIdx, Int(ceil(f1 / binHz))))
            return LogBinSpec(loIdx: loIdx, hiIdx: hiIdx, centerF: centerF)
        }
    }

    deinit { vDSP_destroy_fftsetup(fft) }

    func analyze(_ input: SampleWindow, tsMs: UInt64) -> Spectrum? {
        guard input.copy(to: &samples) else { return nil }
        var sum: Float = 0
        for index in 0..<windowSize {
            let value = samples[index]
            sum += value.x * value.x + value.y * value.y
            real[index] = value.x * window[index]
            imag[index] = value.y * window[index]
        }
        let rms = sqrt(sum / Float(2 * windowSize))
        var bins = [Float](repeating: 0, count: binCount)
        if rms <= 0.001 { return Spectrum(bass: 0, mid: 0, high: 0, rms: rms, bins: bins, ts_ms: tsMs) }

        real.withUnsafeMutableBufferPointer { real in
            imag.withUnsafeMutableBufferPointer { imag in
                var split = DSPSplitComplex(realp: real.baseAddress!, imagp: imag.baseAddress!)
                vDSP_fft_zip(fft, &split, 1, order, FFTDirection(kFFTDirection_Forward))
            }
        }
        let scale = (2 * hannPowerComp) / Float(windowSize * windowSize)
        for idx in 1..<(windowSize / 2) {
            let rev = windowSize - idx
            let a = real[idx] * real[idx] + imag[idx] * imag[idx]
            let b = real[rev] * real[rev] + imag[rev] * imag[rev]
            powerBuf[idx] = (a + b) * scale
        }
        var bandPower = [Float](repeating: 0, count: 3)
        for (b, range) in bandRanges.enumerated() {
            var s: Float = 0
            for idx in range.0...range.1 { s += powerBuf[idx] }
            bandPower[b] = s
        }
        for (i, spec) in logBins.enumerated() {
            let value: Float
            if spec.hiIdx - spec.loIdx <= 1 {
                let f = spec.centerF
                let idx0 = max(1, min(windowSize / 2 - 2, Int(floor(f))))
                let frac = max(0, min(1, f - Float(idx0)))
                value = powerBuf[idx0] * (1 - frac) + powerBuf[idx0 + 1] * frac
            } else {
                var peak: Float = 0
                var s: Float = 0
                for idx in spec.loIdx...spec.hiIdx {
                    let p = powerBuf[idx]
                    if p > peak { peak = p }
                    s += p
                }
                value = peak * 0.65 + (s / Float(spec.hiIdx - spec.loIdx + 1)) * 0.35
            }
            bins[i] = dbNormalize(value, -58, -8)
        }
        return Spectrum(
            bass: dbNormalize(bandPower[0], -52, -6),
            mid: dbNormalize(bandPower[1], -54, -8),
            high: dbNormalize(bandPower[2], -58, -10),
            rms: rms,
            bins: bins,
            ts_ms: tsMs
        )
    }
}

private func capture(until stopped: DispatchSemaphore) throws {
    let description = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
    description.name = "Terpsi"
    description.isPrivate = true
    description.muteBehavior = .unmuted
    var tap = AudioObjectID(kAudioObjectUnknown)
    try check(AudioHardwareCreateProcessTap(description, &tap), "AudioHardwareCreateProcessTap")
    defer { AudioHardwareDestroyProcessTap(tap) }

    var format = AudioStreamBasicDescription()
    var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    var property = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat,
                                               mScope: kAudioObjectPropertyScopeGlobal,
                                               mElement: kAudioObjectPropertyElementMain)
    try check(AudioObjectGetPropertyData(tap, &property, 0, nil, &size, &format), "kAudioTapPropertyFormat")
    guard format.mFormatID == kAudioFormatLinearPCM, format.mBitsPerChannel == 32,
          format.mFormatFlags & kAudioFormatFlagIsFloat != 0,
          format.mFormatFlags & kAudioFormatFlagIsBigEndian == 0,
          format.mSampleRate.isFinite, format.mSampleRate >= 8_000 else {
        throw AudioFailure(operation: "Unsupported Core Audio stream format", status: -1)
    }

    let input = SampleWindow()
    let analyzer = try Analyzer(sampleRate: Float(format.mSampleRate))
    let config: [String: Any] = [
        kAudioAggregateDeviceNameKey: "Terpsi Audio Capture",
        kAudioAggregateDeviceUIDKey: "com.terpsi.desktop.capture." + UUID().uuidString,
        kAudioAggregateDeviceIsPrivateKey: true,
        kAudioAggregateDeviceTapListKey: [[
            kAudioSubTapUIDKey: description.uuid.uuidString,
            kAudioSubTapDriftCompensationKey: true,
        ]],
    ]
    var device = AudioObjectID(kAudioObjectUnknown)
    try check(AudioHardwareCreateAggregateDevice(config as CFDictionary, &device), "AudioHardwareCreateAggregateDevice")
    defer { AudioHardwareDestroyAggregateDevice(device) }

    var ioProc: AudioDeviceIOProcID?
    try check(AudioDeviceCreateIOProcIDWithBlock(&ioProc, device, nil) { _, samples, _, _, _ in
        input.push(samples)
    }, "AudioDeviceCreateIOProcIDWithBlock")
    guard let ioProc else { throw AudioFailure(operation: "Missing audio callback", status: -1) }
    defer { AudioDeviceDestroyIOProcID(device, ioProc) }
    try check(AudioDeviceStart(device, ioProc), "AudioDeviceStart")
    defer { AudioDeviceStop(device, ioProc) }

    print("{\"status\":\"ready\"}")
    fflush(stdout)
    let encoder = JSONEncoder()
    let startedAt = DispatchTime.now().uptimeNanoseconds
    var emittedSilence = false
    var missedTicks = 0
    while stopped.wait(timeout: .now() + .milliseconds(33)) == .timedOut {
        let tsMs = (DispatchTime.now().uptimeNanoseconds - startedAt) / 1_000_000
        guard let spectrum = analyzer.analyze(input, tsMs: tsMs) else {
            missedTicks += 1
            if !emittedSilence && missedTicks >= 8 {
                let zero = Spectrum(bass: 0, mid: 0, high: 0, rms: 0, bins: [Float](repeating: 0, count: binCount), ts_ms: tsMs)
                print(String(decoding: try encoder.encode(zero), as: UTF8.self))
                fflush(stdout)
                emittedSilence = true
            }
            continue
        }
        missedTicks = 0
        let quiet = spectrum.rms <= 0.001
        if !quiet || !emittedSilence {
            print(String(decoding: try encoder.encode(spectrum), as: UTF8.self))
            fflush(stdout)
        }
        emittedSilence = quiet
    }
}

if CommandLine.arguments.count > 1 && CommandLine.arguments[1] == "--move-file" {
    guard CommandLine.arguments.count == 4 else { exit(EXIT_FAILURE) }
    let result = CommandLine.arguments[2].withCString { from in
        CommandLine.arguments[3].withCString { to in renamex_np(from, to, UInt32(RENAME_EXCL)) }
    }
    exit(result == 0 ? EXIT_SUCCESS : EXIT_FAILURE)
}

let stopped = DispatchSemaphore(value: 0)
DispatchQueue.global(qos: .utility).async {
    _ = FileHandle.standardInput.readData(ofLength: 1)
    stopped.signal()
}
// Reconnect loop mirrors Windows WASAPI helper: recovers automatically after sleep/wake or device changes.
var waiting = false
while true {
    do {
        waiting = false
        try capture(until: stopped)
        break
    } catch {
        if !waiting {
            waiting = true
            print("{\"status\":\"waiting\"}")
            fflush(stdout)
            FileHandle.standardError.write(Data("Core Audio: \(error)\n".utf8))
        }
        if stopped.wait(timeout: .now() + .milliseconds(1000)) != .timedOut {
            break
        }
    }
}
