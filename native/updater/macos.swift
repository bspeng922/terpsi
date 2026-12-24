// Ad-hoc signed Terpsi builds use a same-volume swap. No administrator access,
// changes to system security settings, or removal of quarantine attributes.
import Foundation
import Darwin

let fm = FileManager.default
let parent = getppid()
let helper = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
let installed = helper.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

enum UpdateError: Error { case invalidBundle, launchFailed }

func run(_ executable: String, _ arguments: [String]) throws {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: executable)
    task.arguments = arguments
    task.standardInput = FileHandle.nullDevice
    task.standardOutput = FileHandle.nullDevice
    try task.run()
    task.waitUntilExit()
    guard task.terminationStatus == 0 else { throw UpdateError.launchFailed }
}

func validate(_ app: URL, version: String? = nil) throws {
    let plist = app.appendingPathComponent("Contents/Info.plist")
    guard app.pathExtension == "app", app.resolvingSymlinksInPath().path == app.path,
          let info = NSDictionary(contentsOf: plist),
          info["CFBundleIdentifier"] as? String == "com.terpsi.desktop",
          info["CFBundleExecutable"] as? String == "Terpsi",
          let build = info["CFBundleShortVersionString"] as? String,
          version == nil || version == build else { throw UpdateError.invalidBundle }
}

func update() throws {
    guard CommandLine.arguments.count == 3, parent > 1 else { throw UpdateError.invalidBundle }
    try validate(installed)
    guard !installed.path.contains("/AppTranslocation/"),
          fm.isWritableFile(atPath: installed.deletingLastPathComponent().path),
          fm.isWritableFile(atPath: installed.path) else { exit(77) }
    let workspace = try fm.url(for: .itemReplacementDirectory, in: .userDomainMask,
                               appropriateFor: installed, create: true).resolvingSymlinksInPath()
    var cleanup = true
    defer { if cleanup { try? fm.removeItem(at: workspace) } }
    let replacement = workspace.appendingPathComponent("Terpsi.app", isDirectory: true)
    try run("/usr/bin/ditto", ["-x", "-k", CommandLine.arguments[1], workspace.path])
    try validate(replacement, version: CommandLine.arguments[2])
    try run("/usr/bin/codesign", ["--verify", "--deep", "--strict", replacement.path])
    FileHandle.standardOutput.write(Data([1]))
    guard readLine() == "install" else { return }
    for _ in 0..<300 {
        if getppid() != parent { break }
        usleep(100_000)
    }
    guard getppid() != parent else { return }

    func swap() -> Bool {
        renamex_np(installed.path, replacement.path, UInt32(RENAME_SWAP)) == 0
    }
    let swapped = swap()
    do {
        try run("/usr/bin/open", [installed.path])
    } catch {
        // Keep both copies if the filesystem cannot restore the previous bundle.
        guard swapped else { throw error }
        guard swap() else { cleanup = false; throw error }
        try run("/usr/bin/open", [installed.path])
    }
}

do { try update() } catch { exit(1) }
