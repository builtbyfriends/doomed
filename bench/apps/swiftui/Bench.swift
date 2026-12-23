import SwiftUI

struct Row: Identifiable {
    let id: Int
    let name: String
    let detail: String
    let price: String
}

let allRows = (0..<5_000).map { id in
    Row(id: id, name: "Item \(id)", detail: "Category \(id % 12), shelf \((id * 7) % 90)", price: "$\((id * 37) % 90 + 1)")
}

extension Color {
    init(rgb: Int) {
        self.init(.sRGB, red: Double((rgb >> 16) & 0xff) / 255, green: Double((rgb >> 8) & 0xff) / 255, blue: Double(rgb & 0xff) / 255)
    }
}

let surface = Color(rgb: 0x222220)
let ink = Color(rgb: 0xededea)
let muted = Color(rgb: 0xa0a09a)
let line = Color(rgb: 0x3d3d39)
let accent = Color(rgb: 0x3b6bdc)

struct RowView: View {
    let row: Row
    let picked: Bool
    let pick: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Text(row.name)
            Text(row.detail).foregroundStyle(muted)
            Text(row.price)
            Button(action: pick) {
                Text(verbatim: "Pick \(row.id)")
                    .foregroundStyle(picked ? .white : ink)
                    .padding(.horizontal, 13)
                    .frame(height: 36)
                    .background(RoundedRectangle(cornerRadius: 7).fill(picked ? accent : surface).stroke(picked ? accent : line))
            }
            .buttonStyle(.plain)
        }
        .frame(height: 44)
    }
}

struct Field: View {
    let label: String
    @Binding var text: String
    let focused: Bool

    var body: some View {
        TextField(label, text: $text)
            .textFieldStyle(.plain)
            .autocorrectionDisabled()
            .padding(.horizontal, 13)
            .frame(width: 220, height: 36)
            .background(RoundedRectangle(cornerRadius: 7).fill(surface).stroke(focused ? accent : line, lineWidth: focused ? 2 : 1))
    }
}

/// For `bun bench:fps`: a heading of only sevens shows moving squares, and each seven doubles how many.
func squareCount(_ echo: String) -> Int {
    !echo.isEmpty && echo.allSatisfy { $0 == "7" } ? 125 << echo.count : 0
}

struct Squares: View {
    let count: Int
    private let start = Date()

    var body: some View {
        TimelineView(.animation) { timeline in
            Canvas { context, _ in
                let step = Int(timeline.date.timeIntervalSince(start) * 120)
                let colors = [accent, ink, muted].map { GraphicsContext.Shading.color($0) }
                for i in 0..<count {
                    let square = CGRect(x: (i * 37 + step * (1 + i % 5)) % 840, y: (i * 59 + step * (1 + i % 3)) % 488, width: 12, height: 12)
                    context.fill(Path(square), with: colors[i % 3])
                }
            }
        }
        .frame(width: 852, height: 500)
    }
}

struct Bench: View {
    enum Input { case echo, filter }

    @State private var echo = ""
    @State private var query = ""
    @State private var shown = allRows
    @State private var picked: Int?
    @FocusState private var focus: Input?
    private var squares: Int { squareCount(echo) }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(echo.isEmpty ? "Bench" : echo).font(.system(size: 34, weight: .semibold)).frame(height: 49)
                    HStack(spacing: 8) {
                        Field(label: "Echo", text: $echo, focused: focus == .echo).focused($focus, equals: .echo)
                        Field(label: "Filter", text: $query, focused: focus == .filter).focused($focus, equals: .filter)
                    }
                    Text(verbatim: squares > 0 ? "\(squares) squares" : "\(shown.count) rows").frame(height: 22)
                }
                .padding(.bottom, 8)
                if squares > 0 {
                    Squares(count: squares).id(squares)
                } else {
                    ForEach(shown) { row in
                        RowView(row: row, picked: row.id == picked) { picked = row.id }
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.system(size: 15))
        .foregroundStyle(ink)
        .background(Color(rgb: 0x161615))
        .preferredColorScheme(.dark)
        .onChange(of: query) { shown = query.isEmpty ? allRows : allRows.filter { $0.name.contains(query) } }
        // Setting it once is ignored when the window isn't ready yet.
        .task {
            while focus != .echo {
                focus = .echo
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
    }
}

@main
struct BenchApp: App {
    var body: some Scene {
        Window("Bench", id: "bench") { Bench().frame(minWidth: 300, minHeight: 300) }
            .defaultSize(width: 900, height: 732) // with the title bar
            .restorationBehavior(.disabled)
    }
}
