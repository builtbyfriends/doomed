// Unified Metal renderer for boxes, packed rects/circles/lines, polylines, and CoreText glyph-atlas text.
// When shared memory is present, Metal wraps the mmap region with newBufferWithBytesNoCopy (zero copy).
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";
import { SHADOW_SPEC } from "./draw";
import { GlyphAtlas, type ShapedGlyph } from "./glyphs";
import { ImageTextures } from "./gpu/images";
import { getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "../objc";
import { isSameRound } from "../clip";
import type { ShmHost } from "../shm";
import type { Area, BatchShape, Box, Clip, ImageShape, Line, Shape, Size, TextLine } from "..";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getAt = message({ args: ["ptr", "ptr", "u64"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const setInteger = message({ args: ["ptr", "ptr", "u64"], returns: "void" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const compile = message({ args: ["ptr", "ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const makeState = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const describeTexture = message({ args: ["ptr", "ptr", "u64", "u64", "u64", "bool"], returns: "ptr" });
const makeTexture = message({ args: ["ptr", "ptr", "ptr", "ptr", "u64"], returns: "ptr" });
const makeBuffer = message({ args: ["ptr", "ptr", "u64", "u64"], returns: "ptr" });
const makeBufferNoCopy = message({ args: ["ptr", "ptr", "ptr", "u64", "u64", "ptr"], returns: "ptr" });
const setBuffer = message({ args: ["ptr", "ptr", "ptr", "u64", "u64"], returns: "void" });
const setBytes = message({ args: ["ptr", "ptr", "ptr", "u64", "u64"], returns: "void" });
const setFragmentTexture = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "void" });
const drawInstances = message({ args: ["ptr", "ptr", "u64", "u64", "u64", "u64"], returns: "void" });

// Values from the Metal headers.
const BGRA8 = 80;
const USAGE_SHADER_READ = 1;
const USAGE_RENDER_TARGET = 4;
const BLEND_ZERO = 0;
const BLEND_ONE = 1;
const BLEND_ONE_MINUS_ALPHA = 5;
const LOAD = 1;
const STORE = 1;
const TRIANGLE_STRIP = 4;
const STORAGE_SHARED = 0;

/** The GPU looks at each point of a line for each pixel in its area. A line with this many points can have any size. */
const MAX_POINTS = 32;
/** With more points, its points times its area can be this large. For more, the CPU draws it. */
const MAX_WORK = MAX_POINTS * 256 * 256;
const LINE_WORDS = 16;
const BOX_WORDS = 20;
const GLYPH_WORDS = 12;
/** Required buffer offset alignment on all macOS GPUs. */
const BUFFER_ALIGN = 256;
const SMALLEST_BUFFER = 64 * 1024;
const align = (bytes: number) => (bytes + BUFFER_ALIGN - 1) & ~(BUFFER_ALIGN - 1);

/** What the shaders for everything and the ones for images both start with. */
const SHARED_SHADERS = `
#include <metal_stdlib>
using namespace metal;

float3 rgb(uint color) {
  return float3((color >> 16) & 255, (color >> 8) & 255, color & 255) / 255;
}

float boxAlpha(float2 at, float4 rect, float radius) {
  float2 halfSize = (rect.zw - rect.xy) * 0.5;
  float2 center = (rect.xy + rect.zw) * 0.5;
  float r = max(0.0, min(radius, min(halfSize.x, halfSize.y)));
  float2 q = abs(at - center) - (halfSize - r);
  float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  return saturate(0.5 - dist);
}

// --- A box with round corners that cuts off what is drawn. Without a radius it cuts off nothing. ---

struct Round {
  float4 rect;
  float radius;
  float unused[3];
};

float inRound(float2 at, constant Round &round) {
  return round.radius > 0.0 ? boxAlpha(at, round.rect, round.radius) : 1.0;
}

`;

const SHADERS = `${SHARED_SHADERS}
// --- General polylines ---

struct Line {
  float4 room;
  float4 clip;
  uint first, count;
  float radius;
  uint color, fill, filled;
  float alpha;
  uint unused;
};

struct Corner {
  float4 position [[position]];
  uint line [[flat]];
};

vertex Corner corner(uint index [[vertex_id]], uint line [[instance_id]], constant Line *lines [[buffer(0)]], constant float2 &size [[buffer(2)]]) {
  float4 room = lines[line].room;
  float2 at = float2(index & 1 ? room.z : room.x, index & 2 ? room.w : room.y);
  return { float4(at.x / size.x * 2 - 1, 1 - at.y / size.y * 2, 0, 1), line };
}

/** The area under y = min(max(x, 0), 1), up to x. */
float areaTo(float x) {
  return x <= 0.0 ? 0.0 : x < 1.0 ? x * x * 0.5 : x - 0.5;
}

/**
 * How much of a pixel is to the right of an edge, negative for an edge that goes up. The pixel is from 0 to 1.
 * The sum for all edges is what the shape covers. An edge that goes the same way back adds nothing, so the way to a hole doesn't show.
 */
float beside(float2 a, float2 b) {
  float top = saturate(a.y), bottom = saturate(b.y);
  if (top == bottom) return 0.0;
  float slope = (b.x - a.x) / (b.y - a.y);
  float from = 1.0 - (a.x + (top - a.y) * slope), to = 1.0 - (a.x + (bottom - a.y) * slope);
  float part = abs(to - from) < 0.01 ? saturate((from + to) * 0.5) : (areaTo(to) - areaTo(from)) / (to - from);
  return (bottom - top) * part;
}

fragment float4 pixel(Corner in [[stage_in]], constant Line *lines [[buffer(0)]], constant float2 *points [[buffer(1)]], constant Round &round [[buffer(3)]]) {
  constant Line &line = lines[in.line];
  float2 at = in.position.xy;
  float toLine = INFINITY, covered = 0;
  for (uint i = 0; i < line.count; i++) {
    bool closes = i + 1 == line.count;
    float2 a = points[line.first + i], b = points[line.first + (closes ? 0 : i + 1)];
    if (line.filled) covered += beside(a - at + 0.5, b - at + 0.5);
    if (closes && line.count > 1) continue;
    float2 along = b - a, from = at - a;
    float2 away = from - along * saturate(dot(from, along) / max(dot(along, along), 1e-6));
    toLine = min(toLine, dot(away, away));
  }
  float stroke = min(saturate(line.radius - sqrt(toLine) + 0.5), 2 * line.radius);
  float fill = saturate(abs(covered));
  float2 cut = saturate(min(at - line.clip.xy, line.clip.zw - at) + 0.5);
  float4 color = float4(rgb(line.color), 1) * stroke + float4(rgb(line.fill), 1) * fill * (1 - stroke);
  return color * (cut.x * cut.y * line.alpha * inRound(at, round));
}

// --- Shared params for packed batches (rects, circles, segments) ---

struct BatchParams {
  float4 clip;
  float2 size;
  float2 offset;
  float scale;
  uint paletteMax;
  uint palette[8];
  uint2 unused;
};

// --- Packed solid rectangles ---

struct Rect {
  float x, y, w, h;
  uint color;
};

struct RectOut {
  float4 position [[position]];
  half4 color [[flat]];
};

vertex RectOut rectVertex(uint index [[vertex_id]], uint id [[instance_id]], constant Rect *rects [[buffer(0)]], constant BatchParams &p [[buffer(1)]]) {
  Rect r = rects[id];
  if (r.w <= 0.0 || r.h <= 0.0) return { float4(2, 2, 0, 1), half4(0) };
  float x0 = max((p.offset.x + r.x) * p.scale, p.clip.x);
  float y0 = max((p.offset.y + r.y) * p.scale, p.clip.y);
  float x1 = min((p.offset.x + r.x + r.w) * p.scale, p.clip.z);
  float y1 = min((p.offset.y + r.y + r.h) * p.scale, p.clip.w);
  if (x1 <= x0 || y1 <= y0) return { float4(2, 2, 0, 1), half4(0) };
  float2 at = float2((index & 1) ? x1 : x0, (index & 2) ? y1 : y0);
  uint c = p.palette[min(r.color, p.paletteMax)];
  half4 col = half4(half((c >> 16) & 255), half((c >> 8) & 255), half(c & 255), 255.0h) * (1.0h / 255.0h);
  return { float4(at.x / p.size.x * 2.0 - 1.0, 1.0 - at.y / p.size.y * 2.0, 0, 1), col };
}

fragment half4 rectFragment(RectOut in [[stage_in]]) {
  return in.color;
}

fragment half4 roundRectFragment(RectOut in [[stage_in]], constant Round &round [[buffer(3)]]) {
  return in.color * half(inRound(in.position.xy, round));
}

// --- Packed anti-aliased circles ---

struct Circle {
  float cx, cy, r;
  uint color;
};

struct CircleOut {
  float4 position [[position]];
  float2 center [[flat]];
  float radius [[flat]];
  half3 color [[flat]];
};

vertex CircleOut circleVertex(uint index [[vertex_id]], uint id [[instance_id]], constant Circle *circles [[buffer(0)]], constant BatchParams &p [[buffer(1)]]) {
  Circle c = circles[id];
  if (c.r <= 0.0) return { float4(2, 2, 0, 1), float2(0), 0.0, half3(0) };
  float2 center = (p.offset + float2(c.cx, c.cy)) * p.scale;
  float r = c.r * p.scale;
  float x0 = max(floor(center.x - r) - 1.0, floor(p.clip.x));
  float y0 = max(floor(center.y - r) - 1.0, floor(p.clip.y));
  float x1 = min(ceil(center.x + r) + 1.0, ceil(p.clip.z));
  float y1 = min(ceil(center.y + r) + 1.0, ceil(p.clip.w));
  if (x1 <= x0 || y1 <= y0) return { float4(2, 2, 0, 1), float2(0), 0.0, half3(0) };
  float2 at = float2((index & 1) ? x1 : x0, (index & 2) ? y1 : y0);
  uint col = p.palette[min(c.color, p.paletteMax)];
  half3 rgbCol = half3(half((col >> 16) & 255), half((col >> 8) & 255), half(col & 255)) * (1.0h / 255.0h);
  return { float4(at.x / p.size.x * 2.0 - 1.0, 1.0 - at.y / p.size.y * 2.0, 0, 1), center, r, rgbCol };
}

fragment half4 circleFragment(CircleOut in [[stage_in]], constant BatchParams &p [[buffer(1)]], constant Round &round [[buffer(3)]]) {
  float2 at = in.position.xy;
  float alpha = saturate(in.radius - length(at - in.center) + 0.5);
  float2 cut = saturate(min(at - p.clip.xy, p.clip.zw - at) + 0.5);
  return half4(in.color, 1.0h) * half(alpha * cut.x * cut.y * inRound(at, round));
}

// --- Packed anti-aliased line segments ---

struct Segment {
  float x1, y1, x2, y2, stroke;
  uint color;
};

struct SegmentOut {
  float4 position [[position]];
  float2 a [[flat]];
  float2 b [[flat]];
  float radius [[flat]];
  half3 color [[flat]];
};

vertex SegmentOut segmentVertex(uint index [[vertex_id]], uint id [[instance_id]], constant Segment *segs [[buffer(0)]], constant BatchParams &p [[buffer(1)]]) {
  Segment s = segs[id];
  if (s.stroke <= 0.0) return { float4(2, 2, 0, 1), float2(0), float2(0), 0.0, half3(0) };
  float2 a = (p.offset + float2(s.x1, s.y1)) * p.scale;
  float2 b = (p.offset + float2(s.x2, s.y2)) * p.scale;
  float r = s.stroke * 0.5 * p.scale;
  float x0 = max(floor(min(a.x, b.x) - r) - 1.0, floor(p.clip.x));
  float y0 = max(floor(min(a.y, b.y) - r) - 1.0, floor(p.clip.y));
  float x1 = min(ceil(max(a.x, b.x) + r) + 1.0, ceil(p.clip.z));
  float y1 = min(ceil(max(a.y, b.y) + r) + 1.0, ceil(p.clip.w));
  if (x1 <= x0 || y1 <= y0) return { float4(2, 2, 0, 1), float2(0), float2(0), 0.0, half3(0) };
  float2 at = float2((index & 1) ? x1 : x0, (index & 2) ? y1 : y0);
  uint col = p.palette[min(s.color, p.paletteMax)];
  half3 rgbCol = half3(half((col >> 16) & 255), half((col >> 8) & 255), half(col & 255)) * (1.0h / 255.0h);
  return { float4(at.x / p.size.x * 2.0 - 1.0, 1.0 - at.y / p.size.y * 2.0, 0, 1), a, b, r, rgbCol };
}

fragment half4 segmentFragment(SegmentOut in [[stage_in]], constant BatchParams &p [[buffer(1)]], constant Round &round [[buffer(3)]]) {
  float2 at = in.position.xy;
  float2 ab = in.b - in.a;
  float t = saturate(dot(at - in.a, ab) / max(dot(ab, ab), 1e-6));
  float dist = length((at - in.a) - ab * t);
  float alpha = min(saturate(in.radius - dist + 0.5), 2.0 * in.radius);
  float2 cut = saturate(min(at - p.clip.xy, p.clip.zw - at) + 0.5);
  return half4(in.color, 1.0h) * half(alpha * cut.x * cut.y * inRound(at, round));
}

// --- Rounded boxes ---

struct BoxData {
  float4 rect;
  float4 clip;
  float radius;
  float borderWidth;
  uint color;
  uint borderColor;
  uint outsideColor;
  uint flags;
  float alpha;
  /** For a shadow, which has flag 4: how far it reaches. */
  float blur;
  /** For a gradient, which has flag 8, or 24 from the middle: what it goes to, and which way, divided by its length. */
  uint toColor;
  float toAlpha;
  float2 way;
};

struct BoxOut {
  float4 position [[position]];
  uint box [[flat]];
};

vertex BoxOut boxVertex(uint index [[vertex_id]], uint box [[instance_id]], constant BoxData *boxes [[buffer(0)]], constant float2 &size [[buffer(1)]]) {
  BoxData b = boxes[box];
  bool opaque = (b.flags & 2u) != 0u;
  float edge = 1.0 + ((b.flags & 4u) ? ceil(b.blur) : 0.0);
  float x0 = opaque ? floor(b.clip.x) : max(floor(b.rect.x) - edge, floor(b.clip.x));
  float y0 = opaque ? floor(b.clip.y) : max(floor(b.rect.y) - edge, floor(b.clip.y));
  float x1 = opaque ? ceil(b.clip.z) : min(ceil(b.rect.z) + edge, ceil(b.clip.z));
  float y1 = opaque ? ceil(b.clip.w) : min(ceil(b.rect.w) + edge, ceil(b.clip.w));
  if (x1 <= x0 || y1 <= y0) return { float4(2, 2, 0, 1), box };
  float2 at = float2((index & 1) ? x1 : x0, (index & 2) ? y1 : y0);
  return { float4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0, 1), box };
}

/** The integral of a Gaussian from the middle to each of two points, from -0.5 to 0.5. */
float2 halfErf(float2 x) {
  float2 s = sign(x), a = abs(x);
  float2 d = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
  d *= d;
  return 0.5 * (s - s / (d * d));
}

/** How much of a blurred rounded box is at a point: exact from left to right, in steps from top to bottom. */
float shadowAlpha(float2 at, float4 rect, float radius, float sigma) {
  float2 halfSize = (rect.zw - rect.xy) * 0.5;
  float2 p = at - (rect.xy + rect.zw) * 0.5;
  float r = max(0.0, min(radius, min(halfSize.x, halfSize.y)));
  float from = clamp(-3.0 * sigma, p.y - halfSize.y, p.y + halfSize.y);
  float to = clamp(3.0 * sigma, p.y - halfSize.y, p.y + halfSize.y);
  float step = (to - from) / 8.0, sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float y = from + step * (float(i) + 0.5);
    float inCorner = min(halfSize.y - r - abs(p.y - y), 0.0);
    float reach = halfSize.x - r + sqrt(max(0.0, r * r - inCorner * inCorner));
    float2 ends = halfErf((p.x + float2(-reach, reach)) * (0.70710678 / sigma));
    sum += (ends.y - ends.x) * exp(-y * y / (2.0 * sigma * sigma)) * step;
  }
  return sum / (2.50662827 * sigma);
}

/** The color of a box at a point, multiplied with its alpha. */
float4 boxFill(constant BoxData &b, float2 at) {
  float3 first = rgb(b.color);
  if (!(b.flags & 8u)) return float4(first, 1.0);
  float2 from = at - (b.rect.xy + b.rect.zw) * 0.5;
  float t = (b.flags & 16u) ? length(from) / max(max(b.rect.z - b.rect.x, b.rect.w - b.rect.y) * 0.5, 1e-3) : dot(from, b.way) + 0.5;
  return mix(float4(first, 1.0), float4(rgb(b.toColor), 1.0) * b.toAlpha, saturate(t));
}

fragment half4 boxFragment(BoxOut in [[stage_in]], constant BoxData *boxes [[buffer(0)]], constant Round &round [[buffer(3)]]) {
  constant BoxData &b = boxes[in.box];
  float2 at = in.position.xy;
  float seen = b.alpha * inRound(at, round);
  if (b.flags & 4u) {
    float2 cut = saturate(min(at - b.clip.xy, b.clip.zw - at) + 0.5);
    return half4(half3(rgb(b.color)), 1.0h) * half(shadowAlpha(at, b.rect, b.radius, b.blur * 0.5) * cut.x * cut.y * seen);
  }
  float2 halfSize = (b.rect.zw - b.rect.xy) * 0.5;
  float2 center = (b.rect.xy + b.rect.zw) * 0.5;
  float margin = max(b.radius, (b.flags & 1u) ? b.borderWidth : 0.0) + 1.0;
  float2 d = abs(at - center);
  if (d.x < halfSize.x - margin && d.y < halfSize.y - margin) {
    if ((b.flags & 2u) || (at.x >= b.clip.x + 0.5 && at.x <= b.clip.z - 0.5 && at.y >= b.clip.y + 0.5 && at.y <= b.clip.w - 0.5)) {
      return half4(boxFill(b, at)) * half(seen);
    }
  }
  float outer = boxAlpha(at, b.rect, b.radius);
  float4 fillColor = boxFill(b, at);
  float4 col = fillColor;
  if (b.flags & 1u) {
    float bw = b.borderWidth;
    float4 innerRect = float4(b.rect.xy + bw, b.rect.zw - bw);
    float inner = (innerRect.z > innerRect.x && innerRect.w > innerRect.y) ? boxAlpha(at, innerRect, max(0.0, b.radius - bw)) : 0.0;
    col = mix(float4(rgb(b.borderColor), 1.0), fillColor, inner);
  }
  if (b.flags & 2u) {
    return half4(half3(mix(rgb(b.outsideColor), col.rgb, outer)), 1.0h);
  }
  float2 cut = saturate(min(at - b.clip.xy, b.clip.zw - at) + 0.5);
  return half4(col) * half(outer * cut.x * cut.y * seen);
}

// --- CoreText glyph atlas text ---

struct GlyphData {
  float4 rect;
  float4 clip;
  float2 uv;
  uint color;
  float alpha;
};

struct GlyphOut {
  float4 position [[position]];
  float2 uv;
  float4 clip [[flat]];
  half3 color [[flat]];
  half alpha [[flat]];
};

vertex GlyphOut glyphVertex(uint index [[vertex_id]], uint id [[instance_id]], constant GlyphData *glyphs [[buffer(0)]], constant float2 &size [[buffer(1)]]) {
  GlyphData g = glyphs[id];
  float x0 = max(g.rect.x, floor(g.clip.x));
  float y0 = max(g.rect.y, floor(g.clip.y));
  float x1 = min(g.rect.z, ceil(g.clip.z));
  float y1 = min(g.rect.w, ceil(g.clip.w));
  if (x1 <= x0 || y1 <= y0) return { float4(2, 2, 0, 1), float2(0), float4(0), half3(0), 0.0h };
  float2 at = float2((index & 1) ? x1 : x0, (index & 2) ? y1 : y0);
  float2 uv = g.uv + (at - g.rect.xy);
  uint c = g.color;
  half3 col = half3(half((c >> 16) & 255), half((c >> 8) & 255), half(c & 255)) * (1.0h / 255.0h);
  return { float4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0, 1), uv, g.clip, col, half(g.alpha) };
}

fragment half4 glyphFragment(GlyphOut in [[stage_in]], texture2d<half> atlas [[texture(0)]], constant Round &round [[buffer(3)]]) {
  constexpr sampler s(coord::pixel, filter::nearest);
  half a = atlas.sample(s, in.uv).r;
  float2 at = in.position.xy;
  float2 cut = saturate(min(at - in.clip.xy, in.clip.zw - at) + 0.5);
  return half4(in.color, 1.0h) * (a * in.alpha * half(cut.x * cut.y * inRound(at, round)));
}

// --- Scroll blit (copies shifted pixels from previous shown texture without CPU memmove) ---

struct BlitParams {
  float2 size;
  float y0, y1;
  float shiftY;
  float unused;
};

struct BlitOut {
  float4 position [[position]];
  float shiftY [[flat]];
};

vertex BlitOut blitVertex(uint index [[vertex_id]], constant BlitParams &p [[buffer(0)]]) {
  float2 at = float2((index & 1) ? p.size.x : 0.0, (index & 2) ? p.y1 : p.y0);
  return { float4(at.x / p.size.x * 2.0 - 1.0, 1.0 - at.y / p.size.y * 2.0, 0, 1), p.shiftY };
}

fragment half4 blitFragment(BlitOut in [[stage_in]], texture2d<half> src [[texture(0)]]) {
  constexpr sampler s(coord::pixel, filter::nearest);
  return src.sample(s, float2(in.position.x, in.position.y - in.shiftY));
}
`;

const IMAGE_SHADERS = `${SHARED_SHADERS}
struct ImageData {
  float4 rect;
  float4 clip;
  float radius;
  float alpha;
  float2 unused;
};

struct ImageOut {
  float4 position [[position]];
};

vertex ImageOut imageVertex(uint index [[vertex_id]], constant ImageData &image [[buffer(0)]], constant float2 &size [[buffer(1)]]) {
  float x0 = floor(max(image.rect.x, image.clip.x));
  float y0 = floor(max(image.rect.y, image.clip.y));
  float x1 = ceil(min(image.rect.z, image.clip.z));
  float y1 = ceil(min(image.rect.w, image.clip.w));
  if (x1 <= x0 || y1 <= y0) return { float4(2, 2, 0, 1) };
  float2 at = float2((index & 1) ? x1 : x0, (index & 2) ? y1 : y0);
  return { float4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0, 1) };
}

/** The colors in the texture are already multiplied with their alpha. */
fragment half4 imageFragment(ImageOut in [[stage_in]], constant ImageData &image [[buffer(0)]], texture2d<half> pixels [[texture(0)]], constant Round &round [[buffer(3)]]) {
  constexpr sampler s(coord::normalized, address::clamp_to_edge, filter::linear);
  float2 at = in.position.xy;
  half4 color = pixels.sample(s, (at - image.rect.xy) / (image.rect.zw - image.rect.xy));
  float2 cut = saturate(min(at - image.clip.xy, image.clip.zw - at) + 0.5);
  return color * half(boxAlpha(at, image.rect, image.radius) * cut.x * cut.y * image.alpha * inRound(at, round));
}
`;

interface Shared {
  buffer: ObjectPointer;
  bytes: number;
  raw: Uint8Array;
  floats: Float32Array;
  integers: Uint32Array;
}

interface Slot {
  lines?: Shared;
  points?: Shared;
  batch?: Shared;
  boxes?: Shared;
  glyphs?: Shared;
  pending?: ObjectPointer;
}

interface Prepared {
  device: ObjectPointer;
  lineState: ObjectPointer;
  rectState: ObjectPointer;
  roundRectState: ObjectPointer;
  circleState: ObjectPointer;
  segmentState: ObjectPointer;
  boxState: ObjectPointer;
  opaqueBoxState: ObjectPointer;
  cutState: ObjectPointer;
  glyphState: ObjectPointer;
  blitState: ObjectPointer;
  /** Without it, the CPU draws every frame that has images. */
  imageState?: ObjectPointer;
}

function buildPipeline(device: ObjectPointer, library: ObjectPointer, vertex: string, fragment: string, blend: boolean, cuts = false): ObjectPointer {
  const problem = new BigUint64Array(1);
  const description = get(getClass("MTLRenderPipelineDescriptor"), selector("new"))!;
  const vertexFn = getObject(library, selector("newFunctionWithName:"), nsString(vertex))!;
  const fragmentFn = getObject(library, selector("newFunctionWithName:"), nsString(fragment))!;
  setObject(description, selector("setVertexFunction:"), vertexFn);
  setObject(description, selector("setFragmentFunction:"), fragmentFn);
  const color = getAt(get(description, selector("colorAttachments")), selector("objectAtIndexedSubscript:"), 0);
  setInteger(color, selector("setPixelFormat:"), BGRA8);
  if (blend) {
    setBool(color, selector("setBlendingEnabled:"), true);
    for (const part of ["RGB", "Alpha"]) {
      setInteger(color, selector(`setSource${part}BlendFactor:`), cuts ? BLEND_ZERO : BLEND_ONE);
      setInteger(color, selector(`setDestination${part}BlendFactor:`), BLEND_ONE_MINUS_ALPHA);
    }
  }
  const state = makeState(device, selector("newRenderPipelineStateWithDescriptor:error:"), description, problem);
  run(vertexFn, selector("release"));
  run(fragmentFn, selector("release"));
  run(description, selector("release"));
  if (!state) throw new Error(`Metal could not prepare the ${vertex} shaders`);
  return state;
}

function withLibrary<Made>(device: ObjectPointer, shaders: string, make: (library: ObjectPointer) => Made): Made {
  const problem = new BigUint64Array(1);
  const library = compile(device, selector("newLibraryWithSource:options:error:"), nsString(shaders), null, problem);
  if (!library) throw new Error("Metal could not compile the shaders");
  try {
    return make(library);
  } finally {
    run(library, selector("release"));
  }
}

function prepareImages(device: ObjectPointer): ObjectPointer | undefined {
  try {
    return withLibrary(device, IMAGE_SHADERS, (library) => buildPipeline(device, library, "imageVertex", "imageFragment", true));
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

/** Returns nothing if this Mac has no GPU for this, such as some virtual machines. */
export function prepareGpu(): Prepared | undefined {
  const { symbols } = dlopen("/System/Library/Frameworks/Metal.framework/Metal", {
    MTLCreateSystemDefaultDevice: { args: [], returns: "ptr" },
  });
  const device = symbols.MTLCreateSystemDefaultDevice();
  if (!device) return undefined;
  return withAutoreleasePool(() =>
    withLibrary(device, SHADERS, (library) => ({
        device,
        lineState: buildPipeline(device, library, "corner", "pixel", true),
        rectState: buildPipeline(device, library, "rectVertex", "rectFragment", false),
        roundRectState: buildPipeline(device, library, "rectVertex", "roundRectFragment", true),
        circleState: buildPipeline(device, library, "circleVertex", "circleFragment", true),
        segmentState: buildPipeline(device, library, "segmentVertex", "segmentFragment", true),
        boxState: buildPipeline(device, library, "boxVertex", "boxFragment", true),
        opaqueBoxState: buildPipeline(device, library, "boxVertex", "boxFragment", false),
        cutState: buildPipeline(device, library, "boxVertex", "boxFragment", true, true),
        glyphState: buildPipeline(device, library, "glyphVertex", "glyphFragment", true),
        blitState: buildPipeline(device, library, "blitVertex", "blitFragment", false),
      imageState: prepareImages(device),
    })),
  );
}

/** Takes up to a tenth of a second, so it happens in another thread, where it can't hold up the window. */
export async function startGpu(shm?: ShmHost): Promise<Gpu | undefined> {
  const worker = new Worker(new URL("./gpu-worker.ts", import.meta.url).href);
  try {
    const prepared = await new Promise<Prepared | undefined>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = ({ message }) => reject(new Error(message));
    });
    return prepared && new Gpu(prepared, shm);
  } finally {
    worker.terminate();
  }
}

/** For the shader: where the image is, what cuts it off, its radius and its alpha. */
const IMAGE_WORDS = 12;

type Op = { round: Clip["round"] } & (
  | { kind: "boxes"; byteOffset: number; count: number; how: "blend" | "opaque" | "cut" }
  | { kind: "glyphs"; byteOffset: number; count: number }
  | { kind: "batch"; buffer: ObjectPointer; byteOffset: number; shape: BatchShape; area: Area }
  | { kind: "image"; texture: ObjectPointer; words: Float32Array }
  | { kind: "lines"; lineByteOffset: number; pointByteOffset: number; count: number }
);

export interface ScrollCopy {
  source: ObjectPointer;
  shiftY: number;
}

export class Gpu {
  private readonly device: ObjectPointer;
  private readonly lineState: ObjectPointer;
  private readonly rectState: ObjectPointer;
  private readonly roundRectState: ObjectPointer;
  private readonly circleState: ObjectPointer;
  private readonly segmentState: ObjectPointer;
  private readonly boxState: ObjectPointer;
  private readonly opaqueBoxState: ObjectPointer;
  /** Takes away what is there, as much as a box would cover. */
  private readonly cutState: ObjectPointer;
  private readonly glyphState: ObjectPointer;
  private readonly blitState: ObjectPointer;
  private readonly imageState: ObjectPointer | undefined;
  private readonly images: ImageTextures;
  private queue: ObjectPointer | undefined;
  private readonly shm: ShmHost | undefined;
  private shmBuffer: ObjectPointer | undefined;
  private atlas: GlyphAtlas | undefined;
  private readonly slots: [Slot, Slot] = [{}, {}];
  private slotIndex = 0;
  private readonly sizeBytes = new Float32Array(2);
  private readonly blitBytes = new Float32Array(6);
  private readonly roundBytes = new Float32Array(8);
  private readonly batchParamsBuf = new ArrayBuffer(80);
  private readonly batchParamsFloats = new Float32Array(this.batchParamsBuf);
  private readonly batchParamsUints = new Uint32Array(this.batchParamsBuf);
  private readonly batchParamsBytes = new Uint8Array(this.batchParamsBuf);

  constructor({ device, lineState, rectState, roundRectState, circleState, segmentState, boxState, opaqueBoxState, cutState, glyphState, blitState, imageState }: Prepared, shm?: ShmHost) {
    this.device = device;
    this.lineState = lineState;
    this.rectState = rectState;
    this.roundRectState = roundRectState;
    this.circleState = circleState;
    this.segmentState = segmentState;
    this.boxState = boxState;
    this.opaqueBoxState = opaqueBoxState;
    this.cutState = cutState;
    this.glyphState = glyphState;
    this.blitState = blitState;
    this.imageState = imageState;
    this.images = new ImageTextures(device);
    this.shm = shm;
  }

  static canDraw(line: Line): boolean {
    const count = line.points.length / 2;
    return count <= MAX_POINTS || count * line.width * line.height <= MAX_WORK;
  }

  private ensureQueue(): ObjectPointer {
    return (this.queue ??= get(this.device, selector("newCommandQueue"))!);
  }

  private ensureShmBuffer(): ObjectPointer | undefined {
    if (this.shmBuffer || !this.shm) return this.shmBuffer;
    this.shmBuffer =
      makeBufferNoCopy(this.device, selector("newBufferWithBytesNoCopy:length:options:deallocator:"), this.shm.base, this.shm.totalBytes, STORAGE_SHARED, null) ??
      undefined;
    return this.shmBuffer;
  }

  private ensureAtlas(): GlyphAtlas {
    return (this.atlas ??= new GlyphAtlas(this.device));
  }

  private nextSlot(): Slot {
    const slot = this.slots[this.slotIndex]!;
    this.slotIndex ^= 1;
    this.waitSlot(slot);
    return slot;
  }

  private waitSlot(slot: Slot): void {
    if (!slot.pending) return;
    run(slot.pending, selector("waitUntilCompleted"));
    run(slot.pending, selector("release"));
    slot.pending = undefined;
  }

  /** Waits until all submitted GPU work has finished. Required before CPU reads or writes an IOSurface. */
  finish(): void {
    this.waitSlot(this.slots[0]);
    this.waitSlot(this.slots[1]);
  }

  /** What the GPU draws in to change the pixels of an IOSurface. Readable too so scroll can blit from it. */
  textureOf(surface: ObjectPointer, width: number, height: number): ObjectPointer {
    return withAutoreleasePool(() => {
      const make = selector("texture2DDescriptorWithPixelFormat:width:height:mipmapped:");
      const description = describeTexture(getClass("MTLTextureDescriptor"), make, BGRA8, width, height, false);
      setInteger(description, selector("setUsage:"), USAGE_RENDER_TARGET | USAGE_SHADER_READ);
      setInteger(description, selector("setStorageMode:"), STORAGE_SHARED);
      const texture = makeTexture(this.device, selector("newTextureWithDescriptor:iosurface:plane:"), description, surface, 0);
      if (!texture) throw new Error("Metal could not use the picture");
      return texture;
    });
  }

  /** Draws lines over what is there, only in an area, and waits until they are. */
  draw(texture: ObjectPointer, size: Size, lines: Line[], area: Area, scale: number): void {
    const slot = this.nextSlot();
    const lineShared = (slot.lines = this.withRoom(slot.lines, lines.length * LINE_WORDS * 4));
    let numbers = 0;
    for (const line of lines) numbers += line.points.length;
    const pointShared = (slot.points = this.withRoom(slot.points, numbers * 4));
    this.packLines(lineShared, 0, pointShared, 0, lines, area, scale);
    this.encode(texture, slot, true, (encoder) => {
      this.setRound(encoder, lines[0]?.clip?.round, scale);
      this.sizeBytes[0] = size.width;
      this.sizeBytes[1] = size.height;
      setObject(encoder, selector("setRenderPipelineState:"), this.lineState);
      setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), lineShared.buffer, 0, 0);
      setBuffer(encoder, selector("setFragmentBuffer:offset:atIndex:"), lineShared.buffer, 0, 0);
      setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), pointShared.buffer, 0, 1);
      setBuffer(encoder, selector("setFragmentBuffer:offset:atIndex:"), pointShared.buffer, 0, 1);
      setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.sizeBytes, 8, 2);
      drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, lines.length);
    });
  }

  /** Draws one packed batch (rects, circles, or lines) over what is there, only in an area. */
  drawBatch(texture: ObjectPointer, size: Size, shape: BatchShape, area: Area, scale: number): void {
    if (shape.count <= 0) return;
    const slot = this.nextSlot();
    const shmBuf = shape.shm ? this.ensureShmBuffer() : undefined;
    let buffer: ObjectPointer;
    let byteOffset = 0;
    if (shape.shm && shmBuf) {
      buffer = shmBuf;
      byteOffset = shape.shm.offset;
    } else if (shape.data) {
      const batchShared = (slot.batch = this.withRoom(slot.batch, shape.data.byteLength));
      batchShared.raw.set(shape.data, 0);
      buffer = batchShared.buffer;
    } else return;
    this.encode(texture, slot, true, (encoder) => {
      this.setRound(encoder, shape.clip?.round, scale);
      setObject(encoder, selector("setRenderPipelineState:"), this.batchPipeline(shape));
      this.encodeBatch(encoder, buffer, byteOffset, shape, size, area, scale);
    });
  }

  /**
   * Draws all dirty areas of a frame (plus an optional shifted GPU blit from the previously shown texture) in a
   * single async Metal pass with zero CoreGraphics and zero IOSurfaceLock. Non-overlapping sibling boxes and text
   * lines coalesce into a single box draw call and a single glyph draw call while preserving exact painter's order.
   * Returns false if any shape requires CoreGraphics fallback (e.g. color emoji, a very large image, or a large polyline with many points).
   */
  drawFrame(
    texture: ObjectPointer,
    size: Size,
    areas: { area: Area; shapes: Shape[] }[],
    background: number,
    scale: number,
    scrollCopy?: ScrollCopy,
  ): boolean {
    if (areas.length === 0 && !scrollCopy) return true;

    // Resolve all TextLine glyph layouts upfront; bail out cleanly before touching `texture` if any needs CoreGraphics.
    const shapedTexts = new Map<TextLine, ShapedGlyph[]>();
    const textures = new Map<ImageShape, ObjectPointer>();
    this.images.startFrame();
    let atlas: GlyphAtlas | undefined;
    let totalBoxes = 0;
    let totalGlyphs = 0;
    let totalBatchBytes = 0;
    let totalLines = 0;
    let totalPoints = 0;
    let flushes = areas.length * 2 + 2;
    const shmBuf = this.shm ? this.ensureShmBuffer() : undefined;

    const dark = ((background >> 16) & 0xff) * 0.299 + ((background >> 8) & 0xff) * 0.587 + (background & 0xff) * 0.114 < 128;
    for (let a = 0; a < areas.length; a++) {
      const shapes = areas[a]!.shapes;
      totalBoxes++; // background or firstBox
      for (let i = 0; i < shapes.length; i++) {
        const shape = shapes[i]!;
        // One before it and one after it.
        if (shape.clip?.round) flushes += 2;
        if ("text" in shape) {
          atlas ??= this.ensureAtlas();
          let layout = shapedTexts.get(shape);
          if (!layout) {
            const built = atlas.layout(shape, scale, dark);
            if (!built) return false;
            shapedTexts.set(shape, (layout = built));
          }
          totalGlyphs += layout.length;
        } else if ("points" in shape) {
          if (!Gpu.canDraw(shape)) return false;
          totalLines++;
          totalPoints += shape.points.length;
          flushes++;
        } else if ("batch" in shape) {
          if (shape.count > 0 && !(shape.shm && shmBuf) && shape.data) totalBatchBytes = align(totalBatchBytes + shape.data.byteLength);
          flushes++;
        } else if ("image" in shape) {
          const picture = this.imageState && this.images.textureOf(shape, scale);
          if (!picture) return false;
          textures.set(shape, picture);
          flushes++;
        } else {
          totalBoxes += shape.shadow ? 2 : 1;
          if (shape.cuts) flushes += 2;
        }
      }
    }

    // Generous upper bound accounting for 256-byte alignment padding between flushes.
    const maxBoxBytes = totalBoxes > 0 ? align(totalBoxes * BOX_WORDS * 4 + (flushes + totalBoxes) * BUFFER_ALIGN) : 0;
    const maxGlyphBytes = totalGlyphs > 0 ? align(totalGlyphs * GLYPH_WORDS * 4 + (flushes + totalBoxes) * BUFFER_ALIGN) : 0;
    const maxLineBytes = totalLines > 0 ? align(totalLines * LINE_WORDS * 4 + flushes * BUFFER_ALIGN) : 0;
    const maxPointBytes = totalPoints > 0 ? align(totalPoints * 4 + flushes * BUFFER_ALIGN) : 0;

    const slot = this.nextSlot();
    const boxShared = maxBoxBytes > 0 ? (slot.boxes = this.withRoom(slot.boxes, maxBoxBytes)) : undefined;
    const glyphShared = maxGlyphBytes > 0 ? (slot.glyphs = this.withRoom(slot.glyphs, maxGlyphBytes)) : undefined;
    const batchShared = totalBatchBytes > 0 ? (slot.batch = this.withRoom(slot.batch, totalBatchBytes)) : undefined;
    const lineShared = maxLineBytes > 0 ? (slot.lines = this.withRoom(slot.lines, maxLineBytes)) : undefined;
    const pointShared = maxPointBytes > 0 ? (slot.points = this.withRoom(slot.points, maxPointBytes)) : undefined;

    const ops: Op[] = [];
    let boxCount = 0;
    let boxStart = 0;
    let glyphCount = 0;
    let glyphStart = 0;
    let batchOffset = 0;
    let lineOffset = 0;
    let pointOffset = 0;
    let lineRun: Line[] = [];
    /** What cuts off everything since the last flush. */
    let round: Clip["round"];
    // Clipped pixel bounding boxes [x0, y0, x1, y1, ...] of TextLines currently buffered in glyphLayer.
    const glyphBounds: number[] = [];

    const overlapsGlyphs = (x0: number, y0: number, x1: number, y1: number): boolean => {
      for (let i = 0; i < glyphBounds.length; i += 4) {
        if (x0 < glyphBounds[i + 2]! && x1 > glyphBounds[i]! && y0 < glyphBounds[i + 3]! && y1 > glyphBounds[i + 1]!) return true;
      }
      return false;
    };

    const flushLayer = (how: "blend" | "opaque" | "cut" = "blend") => {
      if (boxCount > 0) {
        ops.push({ kind: "boxes", round, byteOffset: boxStart, count: boxCount, how });
        boxStart = align(boxStart + boxCount * BOX_WORDS * 4);
        boxCount = 0;
      }
      if (glyphCount > 0) {
        ops.push({ kind: "glyphs", round, byteOffset: glyphStart, count: glyphCount });
        glyphStart = align(glyphStart + glyphCount * GLYPH_WORDS * 4);
        glyphCount = 0;
        glyphBounds.length = 0;
      }
    };

    for (let a = 0; a < areas.length; a++) {
      const { area, shapes } = areas[a]!;
      const clipLeft = area.x * scale;
      const clipTop = area.y * scale;
      const clipRight = (area.x + area.width) * scale;
      const clipBottom = (area.y + area.height) * scale;

      const writeBox = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        cLeft: number,
        cTop: number,
        cRight: number,
        cBottom: number,
        radius: number,
        color: number,
        borderColor: number,
        borderWidth: number,
        outsideColor: number,
        flags: number,
        alpha = 1,
        blur = 0,
        gradient?: Box["gradient"],
      ) => {
        if (!boxShared) return;
        const word = (boxStart + boxCount * BOX_WORDS * 4) >> 2;
        boxShared.floats[word] = x0;
        boxShared.floats[word + 1] = y0;
        boxShared.floats[word + 2] = x1;
        boxShared.floats[word + 3] = y1;
        boxShared.floats[word + 4] = cLeft;
        boxShared.floats[word + 5] = cTop;
        boxShared.floats[word + 6] = cRight;
        boxShared.floats[word + 7] = cBottom;
        boxShared.floats[word + 8] = radius;
        boxShared.floats[word + 9] = borderWidth;
        boxShared.integers[word + 10] = color;
        boxShared.integers[word + 11] = borderColor;
        boxShared.integers[word + 12] = outsideColor;
        boxShared.integers[word + 13] = flags;
        boxShared.floats[word + 14] = alpha;
        boxShared.floats[word + 15] = blur;
        if (gradient) {
          const turn = ((gradient.angle ?? 180) * Math.PI) / 180;
          const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
          const length = Math.max(Math.abs((x1 - x0) * dx) + Math.abs((y1 - y0) * dy), 1e-3);
          boxShared.integers[word + 16] = gradient.to;
          boxShared.floats[word + 17] = gradient.toAlpha ?? 1;
          boxShared.floats[word + 18] = dx / length;
          boxShared.floats[word + 19] = dy / length;
        }
        boxCount++;
      };
      const pushBox = (box: Box, opaqueOutside?: number) => {
        const { x, y, width, height, color, radius = 0, border, borderWidth = 1, shadow, alpha = 1, clip, gradient } = box;
        if (alpha <= 0.001) return;
        const cx0 = clip ? Math.max(clipLeft, clip.x * scale) : clipLeft;
        const cy0 = clip ? Math.max(clipTop, clip.y * scale) : clipTop;
        const cx1 = clip ? Math.min(clipRight, (clip.x + clip.width) * scale) : clipRight;
        const cy1 = clip ? Math.min(clipBottom, (clip.y + clip.height) * scale) : clipBottom;
        if (cx1 <= cx0 || cy1 <= cy0) return;
        const hasBorder = border !== undefined;
        const snap = !hasBorder && radius === 0;
        const x0 = snap ? Math.round(x * scale) : x * scale;
        const y0 = snap ? Math.round(y * scale) : y * scale;
        const x1 = snap ? Math.round((x + width) * scale) : (x + width) * scale;
        const y1 = snap ? Math.round((y + height) * scale) : (y + height) * scale;
        const spec = shadow && SHADOW_SPEC[shadow];
        const blur = spec ? spec.blur * scale : 0;
        const down = spec ? spec.dy * scale : 0;
        // If this box overlaps any pending text, flush the pending box+glyph layer first to keep exact painter's order.
        if (glyphCount > 0 && overlapsGlyphs(Math.max(x0 - blur, cx0), Math.max(y0 - blur, cy0), Math.min(x1 + blur, cx1), Math.min(y1 + down + blur, cy1))) {
          flushLayer();
        }
        if (spec) writeBox(x0, y0 + down, x1, y1 + down, cx0, cy0, cx1, cy1, radius * scale, 0, 0, 0, 0, 4, alpha * spec.alpha, blur);
        const isOpaque = opaqueOutside !== undefined && alpha >= 0.999 && !clip;
        const flags = (hasBorder ? 1 : 0) | (isOpaque ? 2 : 0) | (gradient ? (gradient.radial ? 24 : 8) : 0);
        writeBox(x0, y0, x1, y1, cx0, cy0, cx1, cy1, radius * scale, color, border ?? 0, borderWidth * scale, opaqueOutside ?? 0, flags, alpha, 0, gradient);
      };
      const pushText = (text: TextLine) => {
        if (!glyphShared) return;
        const alpha = text.alpha ?? 1;
        if (alpha <= 0.001) return;
        const items = shapedTexts.get(text)!;
        if (items.length === 0) return;
        const clip = text.clip;
        const cx0 = clip ? Math.max(clipLeft, clip.x * scale) : clipLeft;
        const cy0 = clip ? Math.max(clipTop, clip.y * scale) : clipTop;
        const cx1 = clip ? Math.min(clipRight, (clip.x + clip.width) * scale) : clipRight;
        const cy1 = clip ? Math.min(clipBottom, (clip.y + clip.height) * scale) : clipBottom;
        if (cx1 <= cx0 || cy1 <= cy0) return;
        const { floats, integers } = glyphShared;
        const tx = text.x;
        const ty = text.y;
        const color = text.color;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const txPx = Math.round(tx * scale);
        for (let i = 0; i < items.length; i++) {
          const item = items[i]!;
          const g = item.glyph;
          const gx0 = txPx + item.px + g.ox;
          const gy0 = Math.round((ty + item.baseline) * scale) - g.top;
          const gx1 = gx0 + g.w;
          const gy1 = gy0 + g.h;
          if (gx1 <= cx0 || gx0 >= cx1 || gy1 <= cy0 || gy0 >= cy1) continue;
          if (gx0 < minX) minX = gx0;
          if (gy0 < minY) minY = gy0;
          if (gx1 > maxX) maxX = gx1;
          if (gy1 > maxY) maxY = gy1;
          const word = (glyphStart + glyphCount * GLYPH_WORDS * 4) >> 2;
          floats[word] = gx0;
          floats[word + 1] = gy0;
          floats[word + 2] = gx1;
          floats[word + 3] = gy1;
          floats[word + 4] = cx0;
          floats[word + 5] = cy0;
          floats[word + 6] = cx1;
          floats[word + 7] = cy1;
          floats[word + 8] = g.ax;
          floats[word + 9] = g.ay;
          integers[word + 10] = color;
          floats[word + 11] = alpha;
          glyphCount++;
        }
        if (minX < maxX) glyphBounds.push(Math.max(minX, cx0), Math.max(minY, cy0), Math.min(maxX, cx1), Math.min(maxY, cy1));
      };
      const flushLines = () => {
        if (lineRun.length === 0 || !lineShared || !pointShared) return;
        const usedPoints = this.packLines(lineShared, lineOffset >> 2, pointShared, pointOffset >> 2, lineRun, area, scale);
        ops.push({ kind: "lines", round, lineByteOffset: lineOffset, pointByteOffset: pointOffset, count: lineRun.length });
        lineOffset = align(lineOffset + lineRun.length * LINE_WORDS * 4);
        pointOffset = align(pointOffset + usedPoints * 4);
        lineRun = [];
      };

      const rawFirst = shapes[0] && !("text" in shapes[0]) && !("points" in shapes[0]) && !("batch" in shapes[0]) && !("image" in shapes[0]) ? shapes[0] : undefined;
      const firstBox = rawFirst && !rawFirst.cuts && (rawFirst.alpha ?? 1) >= 0.999 && !rawFirst.clip && !rawFirst.shadow && !rawFirst.gradient ? rawFirst : undefined;
      const startIndex = firstBox ? 1 : 0;
      round = undefined;
      if (firstBox) pushBox(firstBox, background);
      else writeBox(clipLeft, clipTop, clipRight, clipBottom, clipLeft, clipTop, clipRight, clipBottom, 0, background, 0, 0, background, 2, 1);
      flushLayer("opaque");

      for (let index = startIndex; index < shapes.length; index++) {
        const shape = shapes[index]!;
        if (!isSameRound(round, shape.clip?.round)) {
          flushLines();
          flushLayer();
          round = shape.clip?.round;
        }
        if ("batch" in shape) {
          flushLines();
          flushLayer();
          if (shape.count <= 0) continue;
          if (shape.shm && shmBuf) {
            ops.push({ kind: "batch", round, buffer: shmBuf, byteOffset: shape.shm.offset, shape, area });
          } else if (shape.data && batchShared) {
            batchShared.raw.set(shape.data, batchOffset);
            ops.push({ kind: "batch", round, buffer: batchShared.buffer, byteOffset: batchOffset, shape, area });
            batchOffset = align(batchOffset + shape.data.byteLength);
          }
        } else if ("points" in shape) {
          flushLayer();
          lineRun.push(shape);
        } else if ("text" in shape) {
          flushLines();
          pushText(shape);
        } else if ("image" in shape) {
          flushLines();
          flushLayer();
          const { x, y, width, height, radius = 0, alpha = 1, clip } = shape;
          if (alpha <= 0.001 || width <= 0 || height <= 0) continue;
          const words = new Float32Array(IMAGE_WORDS);
          words.set([x * scale, y * scale, (x + width) * scale, (y + height) * scale]);
          words[4] = clip ? Math.max(clipLeft, clip.x * scale) : clipLeft;
          words[5] = clip ? Math.max(clipTop, clip.y * scale) : clipTop;
          words[6] = clip ? Math.min(clipRight, (clip.x + clip.width) * scale) : clipRight;
          words[7] = clip ? Math.min(clipBottom, (clip.y + clip.height) * scale) : clipBottom;
          words[8] = radius * scale;
          words[9] = alpha;
          ops.push({ kind: "image", round, texture: textures.get(shape)!, words });
        } else {
          flushLines();
          if (shape.cuts) flushLayer();
          pushBox(shape);
          if (shape.cuts) flushLayer("cut");
        }
      }
      flushLines();
      flushLayer();
    }

    this.sizeBytes[0] = size.width;
    this.sizeBytes[1] = size.height;

    this.encode(texture, slot, false, (encoder) => {
      let pipeline: ObjectPointer | undefined;
      let boundAtlas = false;
      let boundRound: Clip["round"];
      this.setRound(encoder, undefined, scale);

      if (scrollCopy) {
        const y0 = Math.max(0, scrollCopy.shiftY);
        const y1 = Math.min(size.height, size.height + scrollCopy.shiftY);
        if (y1 > y0) {
          this.blitBytes[0] = size.width;
          this.blitBytes[1] = size.height;
          this.blitBytes[2] = y0;
          this.blitBytes[3] = y1;
          this.blitBytes[4] = scrollCopy.shiftY;
          setObject(encoder, selector("setRenderPipelineState:"), (pipeline = this.blitState));
          setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.blitBytes, 24, 0);
          setFragmentTexture(encoder, selector("setFragmentTexture:atIndex:"), scrollCopy.source, 0);
          drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, 1);
        }
      }

      for (const op of ops) {
        if (!isSameRound(boundRound, op.round)) this.setRound(encoder, (boundRound = op.round), scale);
        if (op.kind === "boxes") {
          const wanted = op.how === "opaque" ? this.opaqueBoxState : op.how === "cut" ? this.cutState : this.boxState;
          if (pipeline !== wanted) {
            setObject(encoder, selector("setRenderPipelineState:"), (pipeline = wanted));
            setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.sizeBytes, 8, 1);
          }
          setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), boxShared!.buffer, op.byteOffset, 0);
          setBuffer(encoder, selector("setFragmentBuffer:offset:atIndex:"), boxShared!.buffer, op.byteOffset, 0);
          drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, op.count);
        } else if (op.kind === "glyphs") {
          if (pipeline !== this.glyphState) {
            setObject(encoder, selector("setRenderPipelineState:"), (pipeline = this.glyphState));
            setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.sizeBytes, 8, 1);
            if (!boundAtlas && atlas) {
              setFragmentTexture(encoder, selector("setFragmentTexture:atIndex:"), atlas.texture, 0);
              boundAtlas = true;
            }
          }
          setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), glyphShared!.buffer, op.byteOffset, 0);
          drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, op.count);
        } else if (op.kind === "batch") {
          const wanted = this.batchPipeline(op.shape);
          if (pipeline !== wanted) setObject(encoder, selector("setRenderPipelineState:"), (pipeline = wanted));
          this.encodeBatch(encoder, op.buffer, op.byteOffset, op.shape, size, op.area, scale);
        } else if (op.kind === "image") {
          if (pipeline !== this.imageState) {
            setObject(encoder, selector("setRenderPipelineState:"), (pipeline = this.imageState!));
            setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.sizeBytes, 8, 1);
          }
          setBytes(encoder, selector("setVertexBytes:length:atIndex:"), op.words, IMAGE_WORDS * 4, 0);
          setBytes(encoder, selector("setFragmentBytes:length:atIndex:"), op.words, IMAGE_WORDS * 4, 0);
          setFragmentTexture(encoder, selector("setFragmentTexture:atIndex:"), op.texture, 0);
          boundAtlas = false;
          drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, 1);
        } else {
          if (pipeline !== this.lineState) {
            setObject(encoder, selector("setRenderPipelineState:"), (pipeline = this.lineState));
            setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.sizeBytes, 8, 2);
          }
          setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), lineShared!.buffer, op.lineByteOffset, 0);
          setBuffer(encoder, selector("setFragmentBuffer:offset:atIndex:"), lineShared!.buffer, op.lineByteOffset, 0);
          setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), pointShared!.buffer, op.pointByteOffset, 1);
          setBuffer(encoder, selector("setFragmentBuffer:offset:atIndex:"), pointShared!.buffer, op.pointByteOffset, 1);
          drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, op.count);
        }
      }
    });
    return true;
  }

  /** Gives back all GPU buffers, atlas, and command-queue driver heaps when idle. */
  rest(): void {
    withAutoreleasePool(() => {
      this.finish();
      for (const slot of this.slots) {
        for (const shared of [slot.lines, slot.points, slot.batch, slot.boxes, slot.glyphs]) if (shared) run(shared.buffer, selector("release"));
        slot.lines = slot.points = slot.batch = slot.boxes = slot.glyphs = undefined;
      }
      if (this.shmBuffer) {
        run(this.shmBuffer, selector("release"));
        this.shmBuffer = undefined;
      }
      this.images.release();
      if (this.atlas) {
        this.atlas.release();
        this.atlas = undefined;
      }
      // Releasing the MTLCommandQueue lets Apple Silicon's driver free internal GPU parameter heaps (tens of MB).
      if (this.queue) {
        run(this.queue, selector("release"));
        this.queue = undefined;
      }
    });
  }

  /** What is drawn next only shows in this box with round corners. */
  private setRound(encoder: ObjectPointer, round: Clip["round"], scale: number): void {
    const { roundBytes } = this;
    roundBytes[0] = (round?.x ?? 0) * scale;
    roundBytes[1] = (round?.y ?? 0) * scale;
    roundBytes[2] = ((round?.x ?? 0) + (round?.width ?? 0)) * scale;
    roundBytes[3] = ((round?.y ?? 0) + (round?.height ?? 0)) * scale;
    roundBytes[4] = (round?.radius ?? 0) * scale;
    setBytes(encoder, selector("setFragmentBytes:length:atIndex:"), roundBytes, 32, 3);
  }

  private batchPipeline({ batch: kind, clip }: BatchShape): ObjectPointer {
    return kind === "rects" ? (clip?.round ? this.roundRectState : this.rectState) : kind === "circles" ? this.circleState : this.segmentState;
  }

  private encodeBatch(
    encoder: ObjectPointer,
    buffer: ObjectPointer,
    byteOffset: number,
    shape: BatchShape,
    size: Size,
    area: Area,
    scale: number,
  ): void {
    const clip = shape.clip ?? area;
    const left = Math.max(area.x, clip.x) * scale;
    const top = Math.max(area.y, clip.y) * scale;
    const right = Math.min(area.x + area.width, clip.x + clip.width) * scale;
    const bottom = Math.min(area.y + area.height, clip.y + clip.height) * scale;
    if (right <= left || bottom <= top) return;
    const { batchParamsFloats: floats, batchParamsUints: uints } = this;
    floats[0] = left;
    floats[1] = top;
    floats[2] = right;
    floats[3] = bottom;
    floats[4] = size.width;
    floats[5] = size.height;
    floats[6] = shape.x;
    floats[7] = shape.y;
    floats[8] = scale;
    const count = Math.min(8, shape.palette.length);
    uints[9] = Math.max(0, count - 1);
    for (let index = 0; index < count; index++) uints[10 + index] = shape.palette[index]!;
    setBuffer(encoder, selector("setVertexBuffer:offset:atIndex:"), buffer, byteOffset, 0);
    setBytes(encoder, selector("setVertexBytes:length:atIndex:"), this.batchParamsBytes, 80, 1);
    if (shape.batch !== "rects") setBytes(encoder, selector("setFragmentBytes:length:atIndex:"), this.batchParamsBytes, 80, 1);
    drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, shape.count);
  }

  private packLines(lineShared: Shared, wordStart: number, pointShared: Shared, pointStart: number, lines: Line[], area: Area, scale: number): number {
    const { floats, integers } = lineShared;
    const points = pointShared.floats;
    let word = wordStart;
    let number = 0;
    for (const line of lines) {
      const { x, y, clip = area } = line;
      const left = Math.max(area.x, clip.x);
      const top = Math.max(area.y, clip.y);
      const right = Math.min(area.x + area.width, clip.x + clip.width);
      const bottom = Math.min(area.y + area.height, clip.y + clip.height);
      const rLeft = Math.floor(Math.max(left, x) * scale) - 1;
      const rTop = Math.floor(Math.max(top, y) * scale) - 1;
      floats[word] = rLeft;
      floats[word + 1] = rTop;
      floats[word + 2] = Math.max(rLeft, Math.ceil(Math.min(right, x + line.width) * scale) + 1);
      floats[word + 3] = Math.max(rTop, Math.ceil(Math.min(bottom, y + line.height) * scale) + 1);
      floats[word + 4] = left * scale;
      floats[word + 5] = top * scale;
      floats[word + 6] = right * scale;
      floats[word + 7] = bottom * scale;
      integers[word + 8] = number / 2;
      integers[word + 9] = line.points.length / 2;
      floats[word + 10] = (line.stroke / 2) * scale;
      integers[word + 11] = line.color;
      integers[word + 12] = line.fill ?? 0;
      integers[word + 13] = line.fill === undefined ? 0 : 1;
      floats[word + 14] = line.alpha ?? 1;
      word += LINE_WORDS;
      for (let index = 0; index < line.points.length; index += 2) {
        points[pointStart + number++] = (x + line.points[index]!) * scale;
        points[pointStart + number++] = (y + line.points[index + 1]!) * scale;
      }
    }
    return number;
  }

  private encode(texture: ObjectPointer, slot: Slot, wait: boolean, body: (encoder: ObjectPointer) => void): void {
    withAutoreleasePool(() => {
      const pass = get(getClass("MTLRenderPassDescriptor"), selector("renderPassDescriptor"))!;
      const target = getAt(get(pass, selector("colorAttachments")), selector("objectAtIndexedSubscript:"), 0);
      setObject(target, selector("setTexture:"), texture);
      setInteger(target, selector("setLoadAction:"), LOAD);
      setInteger(target, selector("setStoreAction:"), STORE);
      const commands = get(this.ensureQueue(), selector("commandBuffer"))!;
      const encoder = getObject(commands, selector("renderCommandEncoderWithDescriptor:"), pass)!;
      body(encoder);
      run(encoder, selector("endEncoding"));
      run(commands, selector("commit"));
      if (wait) {
        run(commands, selector("waitUntilCompleted"));
      } else {
        run(commands, selector("retain"));
        slot.pending = commands;
        run(commands, selector("waitUntilScheduled"));
      }
    });
  }

  private withRoom(shared: Shared | undefined, bytes: number): Shared {
    if (shared && shared.bytes >= bytes) return shared;
    if (shared) run(shared.buffer, selector("release"));
    const size = Math.max(SMALLEST_BUFFER, 2 ** Math.ceil(Math.log2(bytes)));
    const buffer = makeBuffer(this.device, selector("newBufferWithLength:options:"), size, STORAGE_SHARED);
    if (!buffer) throw new Error(`Metal has no memory for ${size} bytes`);
    const memory = toArrayBuffer(get(buffer, selector("contents")) as Pointer, 0, size);
    return { buffer, bytes: size, raw: new Uint8Array(memory), floats: new Float32Array(memory), integers: new Uint32Array(memory) };
  }
}
