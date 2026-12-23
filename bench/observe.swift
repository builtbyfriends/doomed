// Opens an app like a person does, uses it with real clicks and keys, and times what appears on the screen.
// It only looks from outside, so every framework is measured in the same way. Prints JSON.
//
//   observe <App.app> <launches> <tab-first|focused> <folder for pictures>
//   observe <App.app> fps <tab-first|focused> <folder for pictures>
import AppKit
import CoreMedia
import ScreenCaptureKit

// MARK: Time

let millisecondsPerTick: Double = {
    var info = mach_timebase_info_data_t()
    mach_timebase_info(&info)
    return Double(info.numer) / Double(info.denom) / 1_000_000
}()

func now() -> Double { Double(mach_absolute_time()) * millisecondsPerTick }
func sleep(_ milliseconds: Double) async { try? await Task.sleep(nanoseconds: UInt64(max(0, milliseconds) * 1_000_000)) }

struct Problem: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

// MARK: What is on the screen

struct Frame {
    /// When the display showed it.
    let time: Double
    let width: Int
    let height: Int
    let brightness: [UInt8]

    /// The pixels in some rows and columns that look different.
    func changes(from other: Frame, rows: Range<Int>, columns: Range<Int>, by threshold: Int = 24) -> Int {
        guard width == other.width, height == other.height else { return rows.count * columns.count }
        var count = 0
        brightness.withUnsafeBufferPointer { a in
            other.brightness.withUnsafeBufferPointer { b in
                for y in rows.clamped(to: 0..<height) {
                    for index in columns.clamped(to: 0..<width) where abs(Int(a[y * width + index]) - Int(b[y * width + index])) > threshold { count += 1 }
                }
            }
        }
        return count
    }

    /// Where the text in some rows ends. It is brighter than what is behind it.
    func textEnd(rows: Range<Int>) -> Int {
        (0..<width).last { x in rows.clamped(to: 0..<height).contains { brightness[$0 * width + x] > 150 } } ?? 0
    }

    /// Only this part, so that nothing else on the screen is ever saved.
    func cropped(to area: CGRect) -> Frame {
        let area = area.integral.intersection(CGRect(x: 0, y: 0, width: width, height: height))
        guard !area.isEmpty else { return Frame(time: time, width: 1, height: 1, brightness: [0]) }
        let columns = Int(area.minX)..<Int(area.maxX)
        let part = (Int(area.minY)..<Int(area.maxY)).flatMap { brightness[($0 * width + columns.lowerBound)..<($0 * width + columns.upperBound)] }
        return Frame(time: time, width: columns.count, height: Int(area.height), brightness: part)
    }

    func save(to path: String) {
        let provider = CGDataProvider(data: Data(brightness) as CFData)!
        let image = CGImage(
            width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(),
            bitmapInfo: [], provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
        try? NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
    }
}

/// Gets every new picture of the display or of an area on it. macOS sends nothing while nothing changes. Capturing only a
/// window would miss up to a third of the pictures of apps that hand them to Core Animation, although the display shows them.
final class Capture: NSObject, SCStreamOutput, @unchecked Sendable {
    private var stream: SCStream!
    private let queue = DispatchQueue(label: "frames", qos: .userInteractive)
    private let onFrame: (Frame) -> Void

    init(_ display: SCDisplay, area: CGRect? = nil, width: Int, height: Int, onFrame: @escaping (Frame) -> Void) async throws {
        self.onFrame = onFrame
        super.init()
        let settings = SCStreamConfiguration()
        if let area { settings.sourceRect = area }
        settings.width = width
        settings.height = height
        settings.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
        settings.minimumFrameInterval = .zero
        settings.queueDepth = 8
        settings.showsCursor = false
        stream = SCStream(filter: SCContentFilter(display: display, excludingWindows: []), configuration: settings, delegate: nil)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        try await stream.startCapture()
    }

    func stop() async { try? await stream.stopCapture() }

    /// Reads something that `onFrame` writes.
    func read<T>(_ body: () -> T) -> T { queue.sync(execute: body) }

    func stream(_: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of _: SCStreamOutputType) {
        guard let info = (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first,
            let status = info[.status] as? Int, status == SCFrameStatus.complete.rawValue,
            let displayed = info[.displayTime] as? UInt64, let image = CMSampleBufferGetImageBuffer(sample)
        else { return }
        CVPixelBufferLockBaseAddress(image, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
        let width = CVPixelBufferGetWidthOfPlane(image, 0)
        let height = CVPixelBufferGetHeightOfPlane(image, 0)
        let stride = CVPixelBufferGetBytesPerRowOfPlane(image, 0)
        let base = CVPixelBufferGetBaseAddressOfPlane(image, 0)!
        let brightness = [UInt8](unsafeUninitializedCapacity: width * height) { buffer, count in
            for y in 0..<height { memcpy(buffer.baseAddress! + y * width, base + y * stride, width) }
            count = width * height
        }
        onFrame(Frame(time: Double(displayed) * millisecondsPerTick, width: width, height: height, brightness: brightness))
    }
}

struct Window {
    let id: CGWindowID
    let pid: pid_t
    let bounds: CGRect
}

/// The app's window, and whether it is in front of those of all other apps.
func findWindow() -> (window: Window, isInFront: Bool)? {
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    // The order is from front to back.
    let normal = all.filter { $0[kCGWindowLayer as String] as? Int == 0 }
    for info in normal {
        guard let title = info[kCGWindowName as String] as? String, title.hasPrefix("Bench"),
            let id = info[kCGWindowNumber as String] as? CGWindowID, let pid = info[kCGWindowOwnerPID as String] as? pid_t,
            let bounds = (info[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0) }), bounds.width >= 600
        else { continue }
        // macOS can put small windows of the app itself above it, such as one for the buttons in the title bar.
        return (Window(id: id, pid: pid, bounds: bounds), normal.first?[kCGWindowOwnerPID as String] as? pid_t == pid)
    }
    return nil
}

func frontOwner() -> String? {
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    return all.first { $0[kCGWindowLayer as String] as? Int == 0 }?[kCGWindowOwnerName as String] as? String
}

/// The app's window, if a run can go on with it.
func windowInFront() throws -> Window {
    if let (window, isInFront) = findWindow() {
        guard isInFront else { throw Problem("A window of \(frontOwner() ?? "another app") is in front") }
        return window
    }
    // Windows in other Spaces exist, but they aren't on the screen.
    let all = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    let isElsewhere = all.contains { $0[kCGWindowLayer as String] as? Int == 0 && ($0[kCGWindowName as String] as? String)?.hasPrefix("Bench") == true }
    throw Problem(isElsewhere ? "The display switched to another Space or to a full screen app" : "The window closed")
}

/// Keys, clicks and mouse moves that came from the hardware. The keys that this program sends to the app don't count.
func inputByHand() -> UInt32 {
    let types: [CGEventType] = [.keyDown, .flagsChanged, .leftMouseDown, .rightMouseDown, .mouseMoved, .leftMouseDragged]
    return types.reduce(0) { $0 &+ CGEventSource.counterForEventType(.hidSystemState, eventType: $1) }
}

// MARK: What the app costs

typealias ResponsiblePid = @convention(c) (pid_t) -> pid_t
/// macOS runs the web views of an app in processes that aren't its children. This is how Activity Monitor finds whose they are.
let responsiblePid = unsafeBitCast(dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_get_pid_responsible_for_pid"), to: ResponsiblePid.self)

func parentPid(_ pid: pid_t) -> pid_t {
    var info = proc_bsdinfo()
    let size = Int32(MemoryLayout<proc_bsdinfo>.size)
    return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size ? pid_t(info.pbi_ppid) : 0
}

/// macOS also counts some of its own services as the app's. Those aren't what the framework costs, but its web views are.
func isOnlyAttributed(_ pid: pid_t) -> Bool {
    var buffer = [CChar](repeating: 0, count: 4_096)
    guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return false }
    let path = String(cString: buffer)
    return ["/System/", "/usr/"].contains { path.hasPrefix($0) } && !path.contains("com.apple.WebKit")
}

func processes(of opened: Set<pid_t>) -> [pid_t] {
    // The window can belong to a child of the app's first process, and then the web views belong to that first one.
    let roots = opened.union(opened.filter { parentPid($0) == responsiblePid($0) && parentPid($0) > 1 }.map(responsiblePid))
    var pids = [pid_t](repeating: 0, count: 8_192)
    let count = Int(proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size)))
    return pids.prefix(max(0, count)).filter { pid in
        guard pid > 1, !isOnlyAttributed(pid) else { return false }
        if roots.contains(responsiblePid(pid)) { return true }
        var ancestor = pid
        while ancestor > 1 {
            if roots.contains(ancestor) { return true }
            ancestor = parentPid(ancestor)
        }
        return false
    }
}

func name(of pid: pid_t) -> String {
    var buffer = [CChar](repeating: 0, count: 256)
    proc_name(pid, &buffer, 256)
    return String(cString: buffer)
}

func usage(of pid: pid_t) -> (cpu: Double, memory: Double) {
    var info = rusage_info_v4()
    let result = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) }
    }
    guard result == 0 else { return (0, 0) }
    return (Double(info.ri_user_time + info.ri_system_time) * millisecondsPerTick, Double(info.ri_phys_footprint) / 1_000_000)
}

struct Cost {
    let at = now()
    let cpu: [pid_t: Double]
    let memory: Double

    init(_ roots: Set<pid_t>) {
        let all = processes(of: roots).map { ($0, usage(of: $0)) }
        cpu = Dictionary(uniqueKeysWithValues: all.map { ($0.0, $0.1.cpu) })
        memory = all.reduce(0) { $0 + $1.1.memory }
    }

    /// 100 is one CPU core that is always busy.
    func percent(since earlier: Cost) -> Double {
        cpu.reduce(0) { $0 + $1.value - (earlier.cpu[$1.key] ?? 0) } / (at - earlier.at) * 100
    }
    var total: Double { cpu.values.reduce(0, +) }
}

/// The two ways to read this program's own CPU time must agree, because Apple doesn't document the unit of one of them.
func checkCpuUnit() throws {
    var own = Darwin.rusage()
    let until = now() + 100
    while now() < until {}
    let read = usage(of: getpid()).cpu
    getrusage(RUSAGE_SELF, &own)
    let expected = Double(own.ru_utime.tv_sec + own.ru_stime.tv_sec) * 1_000 + Double(own.ru_utime.tv_usec + own.ru_stime.tv_usec) / 1_000
    if abs(read / expected - 1) > 0.1 { throw Problem("CPU time reads \(read) ms, but it is \(expected) ms") }
}

// MARK: Using the app

enum Key: CGKeyCode {
    case a = 0, seven = 26, tab = 48, delete = 51
}

/// Only the app gets these, so a wrong focus can't type into anything else. Returns when it was pressed.
@discardableResult
func press(_ key: Key, _ pid: pid_t) -> Double {
    let down = CGEvent(keyboardEventSource: nil, virtualKey: key.rawValue, keyDown: true)!
    let up = CGEvent(keyboardEventSource: nil, virtualKey: key.rawValue, keyDown: false)!
    down.flags = []
    up.flags = []
    let time = now()
    down.postToPid(pid)
    up.postToPid(pid)
    return time
}

// MARK: Results

func rounded(_ value: Double) -> Double { (value * 100).rounded() / 100 }

struct Launch: Encodable {
    /// From asking macOS to open the app until its window is on the screen.
    let window: Double
    /// Until the window looks as it does two seconds later.
    let content: Double
    /// The CPU time that all of its processes used until the end of the measurement.
    let cpu: Double
}

struct Scroll: Encodable {
    let framesPerSecond: Double
    /// The time between new frames, in ms.
    let intervals: [Double]
    let cpuPercent: Double
}

struct Result: Encodable {
    let refreshRate: Int
    let launches: [Launch]
    let processes: [String]
    let memory: Double
    let memoryAfterUse: Double
    let idleCpuPercent: Double
    /// From the key press until the display shows the new heading, in ms.
    let typing: [Double]
    let typingMissed: Int
    /// The same for a key press that filters 5,000 rows.
    let filtering: [Double]
    let filteringMissed: Int
    let scroll: Scroll
}

struct Level: Encodable {
    let squares: Int
    let framesPerSecond: Double
    /// The longest time without a new frame, in ms.
    let longest: Double
    let cpuPercent: Double
    /// How long squares still moved after the key press that stops them, in ms.
    let late: Double
}

struct Moving: Encodable {
    let refreshRate: Int
    let levels: [Level]
}

let SETTLE = 1_500.0
let REST = 6_000.0
let SCROLL_SECONDS = 2.5
let SCROLL_STEP: Int32 = 20
/// How many refreshes the events fall behind the display while scrolling. In step with it, the result would depend on
/// when in a refresh the first event happens to come, which differs in each run.
let REFRESHES_BEHIND = 2.0
let KEYS = 20

/// How often the number of moving squares doubles, from 250.
let LEVELS = 8
/// At fewer frames than this, more squares say nothing new.
let UNUSABLE_FPS = 10.0
let START_MOVING = 700.0
let MOVING = 2_000.0
let REST_BETWEEN = 3_000.0
/// An app that can't keep up can show what it got many seconds ago.
let LONGEST_WAIT = 60_000.0
/// Without a new frame for this long, the squares have stopped.
let STOPPED = 1_000.0

@main
struct Observe {
    static func main() async {
        do {
            let result: any Encodable = CommandLine.arguments.dropFirst(2).first == "fps" ? try await observeMoving() : try await observe()
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.sortedKeys]
            print(String(data: try encoder.encode(result), encoding: .utf8)!)
        } catch {
            // Only what this run opened.
            if let opened { for pid in processes(of: [opened.processIdentifier]) { kill(pid, SIGKILL) } }
            FileHandle.standardError.write(Data("\(error)\n".utf8))
            exit(1)
        }
    }

    /// The app that is open now.
    nonisolated(unsafe) static var opened: NSRunningApplication?

    static func open(_ app: URL) async throws -> NSRunningApplication {
        let settings = NSWorkspace.OpenConfiguration()
        settings.createsNewApplicationInstance = true
        settings.addsToRecentItems = false
        let running = try await NSWorkspace.shared.openApplication(at: app, configuration: settings)
        opened = running
        return running
    }

    static func close(_ app: NSRunningApplication, _ window: Window) async throws {
        let all = processes(of: [app.processIdentifier, window.pid])
        app.terminate()
        let until = now() + 3_000
        while now() < until, all.contains(where: { kill($0, 0) == 0 }) { await sleep(20) }
        // Only what this run opened.
        for pid in all where kill(pid, 0) == 0 { kill(pid, SIGKILL) }
        opened = nil
        await sleep(300)
        if findWindow() != nil { throw Problem("The window is still there after quitting the app") }
    }

    /// Doubles how many squares move, until the app can't show them any more. A heading of only sevens shows them.
    static func observeMoving() async throws -> Moving {
        let arguments = CommandLine.arguments
        guard arguments.count == 5 else { throw Problem("observe <App.app> fps <tab-first|focused> <folder>") }
        guard CGPreflightScreenCaptureAccess(), CGPreflightPostEventAccess() else {
            throw Problem("Allow Screen Recording and Accessibility for the app that runs this, in System Settings > Privacy & Security")
        }
        if findWindow() != nil { throw Problem("Close the window named Bench first") }
        try checkCpuUnit()
        let inputBefore = inputByHand()
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == CGMainDisplayID() }), let screen = NSScreen.screens.first else { throw Problem("There is no display") }

        let running = try await open(URL(fileURLWithPath: arguments[1]))
        let start = now()
        while findWindow() == nil, now() < start + 20_000 { await sleep(20) }
        await sleep(2 * SETTLE)
        let window = try windowInFront()
        let roots: Set<pid_t> = [running.processIdentifier, window.pid]
        if arguments[3] == "tab-first" { press(.tab, window.pid) }
        await sleep(300)

        // Doomed opens with what was there when it closed.
        for _ in 0...LEVELS { press(.delete, window.pid) }
        await sleep(1_000)

        // The squares are below the inputs.
        let titleBar = Int(NSWindow.frameRect(forContentRect: .zero, styleMask: [.titled]).height)
        let area = (titleBar + 170)..<(titleBar + 640)
        let columns = 24..<Int(window.bounds.width) - 24
        let heading = titleBar + 8..<(titleBar + 68)
        func checkUndisturbed() throws {
            _ = try windowInFront()
            if inputByHand() != inputBefore { throw Problem("Someone used the keyboard or the mouse, so the times aren't valid") }
        }
        var levels: [Level] = []
        var headingEnd = 0
        for index in 0..<LEVELS {
            var shown: [Double] = []
            var previous: Frame?
            let capture = try await Capture(display, area: window.bounds, width: Int(window.bounds.width), height: Int(window.bounds.height)) { frame in
                if let previous, frame.changes(from: previous, rows: area, columns: columns) > 300 { shown.append(frame.time) }
                previous = frame
            }
            // The capture needs a moment to get up to speed.
            await sleep(300)
            if index > 0 { press(.delete, window.pid) }
            let pressed = now()
            press(.seven, window.pid)
            // Until the display shows this level: squares move, and the heading has one more seven. The first starts at 24.
            var end = 0
            while !(max(24, headingEnd) + 10..<max(24, headingEnd) + 30).contains(end) {
                if now() > pressed + LONGEST_WAIT { throw Problem("\(250 << index) squares never showed") }
                await sleep(50)
                try checkUndisturbed()
                end = capture.read { shown.last.map { $0 > pressed } == true ? previous?.textEnd(rows: heading) ?? 0 : 0 }
            }
            headingEnd = end
            await sleep(START_MOVING)
            try checkUndisturbed()
            let before = Cost(roots)
            let from = now()
            await sleep(MOVING)
            let after = Cost(roots)
            // The newest frames can still be on their way here.
            await sleep(200)
            let until = from + MOVING
            let times = capture.read { shown }.filter { $0 >= from && $0 < until }
            let last = capture.read { previous }
            // Before saving it, because the picture has whatever is in front.
            try checkUndisturbed()
            last?.save(to: "\(arguments[4])/squares-\(250 << index).png")
            // Another letter stops the squares.
            let stopped = now()
            press(.a, window.pid)
            while now() < max(stopped, capture.read { shown.last } ?? 0) + STOPPED {
                if now() > stopped + LONGEST_WAIT { break }
                await sleep(50)
                try checkUndisturbed()
            }
            let late = max(0, (capture.read { shown.last } ?? 0) - stopped)
            await capture.stop()
            let edges = [from] + times + [until]
            let level = Level(
                squares: 250 << index,
                framesPerSecond: rounded(Double(times.count) / MOVING * 1_000),
                longest: rounded(zip(edges.dropFirst(), edges).map { $0 - $1 }.max() ?? MOVING),
                cpuPercent: rounded(after.percent(since: before)),
                late: rounded(late))
            levels.append(level)
            if level.framesPerSecond < UNUSABLE_FPS { break }
            // macOS shows fewer new frames after many seconds of changes, and recovers when nothing happens.
            await sleep(REST_BETWEEN)
        }
        try await close(running, window)
        return Moving(refreshRate: screen.maximumFramesPerSecond, levels: levels)
    }

    static func observe() async throws -> Result {
        let arguments = CommandLine.arguments
        guard arguments.count == 5, let count = Int(arguments[2]) else { throw Problem("observe <App.app> <launches> <tab-first|focused> <folder>") }
        let app = URL(fileURLWithPath: arguments[1])
        let pictures = arguments[4]
        guard CGPreflightScreenCaptureAccess(), CGPreflightPostEventAccess() else {
            throw Problem("Allow Screen Recording and Accessibility for the app that runs this, in System Settings > Privacy & Security")
        }
        if findWindow() != nil { throw Problem("Close the window named Bench first") }
        try checkCpuUnit()
        let inputBefore = inputByHand()
        func checkUndisturbed() throws {
            if inputByHand() != inputBefore { throw Problem("Someone used the keyboard or the mouse, so the times aren't valid") }
        }

        // Launches
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == CGMainDisplayID() }), let screen = NSScreen.screens.first else { throw Problem("There is no display") }
        var frames: [Frame] = []
        let wholeScreen = try await Capture(display, width: display.width / 2, height: display.height / 2) { frames.append($0) }
        await sleep(300)

        var launches: [Launch] = []
        var opened: (app: NSRunningApplication, window: Window)!
        for index in 0..<count {
            wholeScreen.read { frames.removeSubrange(0..<max(0, frames.count - 1)) }
            let start = now()
            let running = try await open(app)
            var found: Window?
            while found == nil, now() < start + 20_000 {
                found = findWindow()?.window
                if found == nil { await sleep(4) }
            }
            guard found != nil else { throw Problem("No window opened within 20 seconds") }
            await sleep(SETTLE)
            // Some apps move or resize their window while they open it.
            let window = try windowInFront()
            try checkUndisturbed()
            opened = (running, window)
            let seen = wholeScreen.read { frames }
            guard let last = seen.last, let first = seen.first else { throw Problem("The screen capture gave no pictures") }
            // Without the edges, where the shadow and rounded corners are.
            let inside = window.bounds.insetBy(dx: 12, dy: 12)
            let rows = Int(inside.minY / 2)..<Int(inside.maxY / 2)
            let columns = Int(inside.minX / 2)..<Int(inside.maxX / 2)
            let pixels = Double(rows.count * columns.count)
            func differs(_ frame: Frame, from other: Frame, by share: Double) -> Bool {
                Double(frame.changes(from: other, rows: rows, columns: columns, by: 48)) > pixels * share
            }
            // It is there for good after the last frame that looked different. The text cursor is too small to count.
            let lastDifferent = seen.lastIndex { differs($0, from: last, by: 0.001) } ?? 0
            let appeared = seen.first { $0.time > start && differs($0, from: first, by: 0.3) } ?? seen[min(lastDifferent + 1, seen.count - 1)]
            launches.append(Launch(
                window: rounded(appeared.time - start),
                content: rounded(seen[min(lastDifferent + 1, seen.count - 1)].time - start),
                cpu: rounded(Cost([running.processIdentifier, window.pid]).total)))
            if index == 0 { last.cropped(to: window.bounds.applying(CGAffineTransform(scaleX: 0.5, y: 0.5))).save(to: "\(pictures)/launch.png") }
            if index < count - 1 { try await close(running, window) }
        }
        await wholeScreen.stop()

        // Doing nothing
        let (running, window) = opened!
        let roots: Set<pid_t> = [running.processIdentifier, window.pid]
        await sleep(2_000)
        _ = try windowInFront()
        let beforeIdle = Cost(roots)
        await sleep(3_000)
        let afterIdle = Cost(roots)
        let names = processes(of: roots).map(name)
        _ = try windowInFront()
        try checkUndisturbed()

        // Typing. The pictures now only have the window, at one pixel for each point.
        let titleBar = Int(NSWindow.frameRect(forContentRect: .zero, styleMask: [.titled]).height)
        let heading = titleBar..<(titleBar + 76)
        let list = (titleBar + 152)..<Int(window.bounds.height)
        let columns = 0..<Int(window.bounds.width)
        var changes: [(time: Double, heading: Int, list: Int)] = []
        var previous: Frame?
        let captureWindow = { try await Capture(display, area: window.bounds, width: Int(window.bounds.width), height: Int(window.bounds.height)) { frame in
            if let previous {
                changes.append((frame.time, frame.changes(from: previous, rows: heading, columns: columns), frame.changes(from: previous, rows: list, columns: columns)))
            }
            previous = frame
        } }
        var ofWindow = try await captureWindow()
        await sleep(500)

        func delays(_ key: Key, every pause: Double, _ hasChanged: @escaping ((time: Double, heading: Int, list: Int)) -> Bool) async throws -> (found: [Double], missed: Int) {
            _ = try windowInFront()
            try checkUndisturbed()
            var pressed: [Double] = []
            for index in 0..<KEYS {
                pressed.append(press(index % 2 == 0 ? key : .delete, window.pid))
                // Not in step with the display.
                await sleep(pause + Double.random(in: 0..<16))
            }
            await sleep(300)
            let seen = ofWindow.read { changes }
            let found = pressed.enumerated().compactMap { index, time -> Double? in
                let end = index + 1 < pressed.count ? pressed[index + 1] : time + 300
                return seen.first { $0.time > time && $0.time <= end && hasChanged($0) }.map { rounded($0.time - time) }
            }
            return (found, pressed.count - found.count)
        }

        if arguments[3] == "tab-first" { press(.tab, window.pid) }
        await sleep(300)
        press(.a, window.pid)
        await sleep(300)
        ofWindow.read { previous }?.save(to: "\(pictures)/typed.png")
        press(.delete, window.pid)
        await sleep(300)
        let typing = try await delays(.a, every: 130) { $0.heading > 60 }

        press(.tab, window.pid)
        await sleep(300)
        press(.seven, window.pid)
        await sleep(400)
        ofWindow.read { previous }?.save(to: "\(pictures)/filtered.png")
        press(.delete, window.pid)
        await sleep(400)
        let filtering = try await delays(.seven, every: 200) { $0.list > 300 }

        // Scrolling
        // macOS shows fewer new frames after many seconds of changes, and recovers when nothing happens.
        await ofWindow.stop()
        await sleep(REST)
        previous = nil
        ofWindow = try await captureWindow()
        await sleep(500)
        _ = try windowInFront()
        try checkUndisturbed()
        let mouse = CGEvent(source: nil)!.location
        let middle = CGPoint(x: window.bounds.midX, y: window.bounds.midY + 60)
        CGWarpMouseCursorPosition(middle)
        await sleep(200)
        ofWindow.read { changes.removeAll() }
        let beforeScroll = Cost(roots)
        let eventsPerSecond = Double(screen.maximumFramesPerSecond) - REFRESHES_BEHIND / SCROLL_SECONDS
        let scrolling = now()
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let thread = Thread {
                for index in 0..<Int(SCROLL_SECONDS * eventsPerSecond) {
                    let at = scrolling + Double(index) * 1_000 / eventsPerSecond
                    mach_wait_until(UInt64(at / millisecondsPerTick))
                    let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: -SCROLL_STEP, wheel2: 0, wheel3: 0)!
                    event.location = middle
                    event.post(tap: .cghidEventTap)
                }
                done.resume()
            }
            thread.qualityOfService = .userInteractive
            thread.start()
        }
        let scrolled = now()
        let afterScroll = Cost(roots)
        await sleep(300)
        CGWarpMouseCursorPosition(mouse)
        ofWindow.read { previous }?.save(to: "\(pictures)/scrolled.png")
        // Without the start, when the app and the display get up to speed.
        let shown = ofWindow.read { changes }.filter { $0.heading + $0.list > 300 && $0.time > scrolling + 250 && $0.time <= scrolled }.map(\.time)
        _ = try windowInFront()
        guard shown.count > 2 else { throw Problem("Scrolling changed nothing") }
        let intervals = zip(shown.dropFirst(), shown).map { rounded($0 - $1) }
        await ofWindow.stop()
        let afterUse = Cost(roots)
        try await close(running, window)

        return Result(
            refreshRate: screen.maximumFramesPerSecond,
            launches: launches,
            processes: names,
            memory: rounded(afterIdle.memory),
            memoryAfterUse: rounded(afterUse.memory),
            idleCpuPercent: rounded(afterIdle.percent(since: beforeIdle)),
            typing: typing.found,
            typingMissed: typing.missed,
            filtering: filtering.found,
            filteringMissed: filtering.missed,
            scroll: Scroll(
                framesPerSecond: rounded(Double(shown.count - 1) / (shown.last! - shown.first!) * 1_000),
                intervals: intervals,
                cpuPercent: rounded(afterScroll.percent(since: beforeScroll))))
    }
}
