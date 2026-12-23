// The least that a Mac app can do for each scenario. It shows what the measuring itself adds, and the best possible result.
import AppKit

final class ControlView: NSView {
    private let heading = CALayer()
    private let list = CALayer()
    private var headingOn = false
    private var listOn = false
    private var inFilter = false
    private var offset: CGFloat = 0

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }

    init() {
        super.init(frame: NSRect(x: 0, y: 0, width: 900, height: 700))
        wantsLayer = true
        layer!.backgroundColor = NSColor(srgbRed: 0x16 / 255, green: 0x16 / 255, blue: 0x15 / 255, alpha: 1).cgColor
        heading.frame = CGRect(x: 24, y: 24, width: 200, height: 49)
        list.frame = CGRect(x: 24, y: 160, width: 600, height: 6_000)
        for index in 0..<136 {
            let stripe = CALayer()
            stripe.frame = CGRect(x: 0, y: CGFloat(index) * 44, width: 600, height: 20)
            stripe.backgroundColor = NSColor.lightGray.cgColor
            list.addSublayer(stripe)
        }
        layer!.addSublayer(list)
        layer!.addSublayer(heading)
        paint()
    }

    required init?(coder: NSCoder) { fatalError() }

    private func paint() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        heading.backgroundColor = (headingOn ? NSColor.systemBlue : NSColor.white).cgColor
        list.opacity = listOn ? 0.3 : 1
        // The stripes repeat, so the list never ends.
        list.frame.origin.y = 160 - offset.truncatingRemainder(dividingBy: 1_056)
        CATransaction.commit()
    }

    override func keyDown(with event: NSEvent) {
        if event.charactersIgnoringModifiers == "\t" { inFilter.toggle() } else if inFilter { listOn.toggle() } else { headingOn.toggle() }
        paint()
    }

    override func scrollWheel(with event: NSEvent) {
        offset = max(0, offset - event.scrollingDeltaY)
        paint()
    }
}

final class Delegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow!

    func applicationDidFinishLaunching(_: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 700), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Bench"
        let view = ControlView()
        window.contentView = view
        window.center()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(view)
        NSApp.activate()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_: NSApplication) -> Bool { true }
}

let app = NSApplication.shared
app.appearance = NSAppearance(named: .darkAqua)
let delegate = Delegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
