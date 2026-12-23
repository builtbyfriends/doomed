use std::borrow::Cow;

use rune::{AppSpec, Color, Cx, El, GrowthSpec, ScrollSpec, Shape, TextEdit, TextStyle, Tx, canvas, col, row, text, text_input};

const BODY: TextStyle = TextStyle::new(15.0, 400.0);
// An input starts at the top, so its line is as high as the input.
const FIELD: TextStyle = TextStyle::new(15.0, 400.0).lh(34.0);
const ROW_HEIGHT: f32 = 44.0;
const TITLE_BAR: f32 = 32.0;

struct Row {
    key: String,
    name: String,
    detail: String,
    price: String,
    pick: String,
}

struct State {
    rows: Vec<Row>,
    shown: Vec<usize>,
    echo: TextEdit,
    query: TextEdit,
    picked: Option<usize>,
    step: usize,
}

impl Default for State {
    fn default() -> Self {
        let rows: Vec<Row> = (0..5_000)
            .map(|id| Row {
                key: format!("row-{id}"),
                name: format!("Item {id}"),
                detail: format!("Category {}, shelf {}", id % 12, (id * 7) % 90),
                price: format!("${}", (id * 37) % 90 + 1),
                pick: format!("Pick {id}"),
            })
            .collect();
        State { shown: (0..rows.len()).collect(), rows, echo: TextEdit::new(""), query: TextEdit::new(""), picked: None, step: 0 }
    }
}

fn rgb(value: u32) -> Color {
    Color::srgb(value)
}

fn field(edit: &TextEdit, label: &'static str) -> El {
    text_input(edit, FIELD)
        .key(label)
        .label(label)
        .placeholder(label, rgb(0xa0a09a))
        .single_line()
        .color(rgb(0xededea))
        .size(220.0, 36.0)
        .px(13.0)
        .radius(7.0)
        .fill(rgb(0x222220))
        .border(1.0, rgb(0x3d3d39))
        .focus_border(rgb(0x3b6bdc))
}

fn list_row(s: &State, index: usize) -> El {
    let id = s.shown[index];
    let item = &s.rows[id];
    let picked = s.picked == Some(id);
    let button = row()
        .key("pick")
        .role("button")
        .label(item.pick.as_str())
        .focusable(true)
        .h(36.0)
        .px(13.0)
        .center_y()
        .radius(7.0)
        .fill(if picked { rgb(0x3b6bdc) } else { rgb(0x222220) })
        .border(1.0, if picked { rgb(0x3b6bdc) } else { rgb(0x3d3d39) })
        .on_press(move |s: &mut State| s.picked = Some(id))
        .child(text(item.pick.as_str()).font(BODY).color(if picked { Color::WHITE } else { rgb(0xededea) }));
    row()
        .w_full()
        .h(ROW_HEIGHT)
        .gap(8.0)
        .center_y()
        .child(text(item.name.as_str()).font(BODY).color(rgb(0xededea)))
        .child(text(item.detail.as_str()).font(BODY).color(rgb(0xa0a09a)))
        .child(text(item.price.as_str()).font(BODY).color(rgb(0xededea)))
        .child(button)
}

/// For `bun bench:fps`: a heading of only sevens shows moving squares, and each seven doubles how many.
fn square_count(s: &State) -> usize {
    let echo = s.echo.text.to_string();
    if !echo.is_empty() && echo.bytes().all(|byte| byte == b'7') { 125 << echo.len() } else { 0 }
}

fn squares(count: usize, step: usize) -> El {
    let colors = [rgb(0x3b6bdc), rgb(0xededea), rgb(0xa0a09a)];
    let shape = (0..count).fold(Shape::new(), |shape, i| {
        let x = (i * 37 + step * (1 + i % 5)) % 840;
        let y = (i * 59 + step * (1 + i % 3)) % 488;
        shape.rect([x as f32, y as f32, 12.0, 12.0], colors[i % 3])
    });
    canvas(shape).key("squares").size(852.0, 500.0)
}

/// Rune calls this for each frame.
fn poll(s: &mut State, _: f64, tx: &mut Tx) -> bool {
    if square_count(s) == 0 {
        return false;
    }
    s.step += 1;
    tx.wake_at(0.0);
    true
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    let heading = if s.echo.text.is_empty() { "Bench".to_string() } else { s.echo.text.to_string() };
    let inputs = row()
        .gap(8.0)
        .child(field(&s.echo, "Echo").on_edit(|s: &mut State| &mut s.echo))
        .child(field(&s.query, "Filter").on_edit(|s: &mut State| &mut s.query).on_input_change(|s: &mut State, _| {
            let query = s.query.text.to_string();
            s.shown = (0..s.rows.len()).filter(|&id| s.rows[id].name.contains(&query)).collect();
        }));
    let rows = col().key("rows").w_full().growth(GrowthSpec::default()).virtual_rows(
        s.shown.len(),
        ROW_HEIGHT,
        |s: &State, index| Cow::Borrowed(s.rows[s.shown[index]].key.as_str()),
        list_row,
    );
    let count = square_count(s);
    let page = col()
        .w_full()
        .padding(24.0)
        .gap(8.0)
        .child(text(heading).key("heading").font(TextStyle::new(34.0, 600.0)).color(rgb(0xededea)).h(49.0))
        .child(inputs)
        .child(text(if count > 0 { format!("{count} squares") } else { format!("{} rows", s.shown.len()) }).font(BODY).color(rgb(0xededea)).h(22.0))
        .child(if count > 0 { squares(count, s.step) } else { rows });
    col()
        .w_full()
        .h_full()
        .fill(rgb(0x161615))
        // The window has no title bar of its own, so the content would be under its buttons.
        .child(col().w_full().h(TITLE_BAR))
        .child(col().key("page").w_full().grow(1.0).min_h(0.0).scroll(ScrollSpec { stick_bottom: false }).child(page))
}

fn main() {
    rune::prewarm_gpu();
    rune::run(AppSpec::<State> {
        scenes: &[("default", |_| {})],
        poll: Some(poll),
        ..AppSpec::new("Bench", (900.0, 700.0 + TITLE_BAR), State::default, view)
    });
}
