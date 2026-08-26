import Foundation
import AppKit

// Build the three-window stamp frame out of the one-window stamp frame.
//
// The perforated edge, the paper, the caption and the wax seal all come from
// `stamp.png` itself — nothing here redraws them. The sheet is simply made
// taller by repeating a band of its own side border, the old window area is
// painted back to paper, and three new windows are punched into it.
//
// The band that gets repeated is a whole number of scallop periods tall, which
// is the only thing keeping the perforations from stuttering at the seam. The
// period is measured off the art rather than typed in, so redrawing the stamp
// with bigger teeth does not silently break this.
//
//   swiftc -O tools/stamp-trio.swift -o /tmp/stamp-trio
//   /tmp/stamp-trio public/assets/layouts/stamp.png public/assets/layouts/stamp-trio.png

func die(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 3 else { die("usage: stamp-trio <stamp.png> <out.png>") }

guard
  let source = NSImage(contentsOfFile: args[1]),
  let sourceCG = source.cgImage(forProposedRect: nil, context: nil, hints: nil)
else { die("cannot read \(args[1])") }

let W = sourceCG.width
let H = sourceCG.height
let bytesPerRow = W * 4
var pixels = [UInt8](repeating: 0, count: W * H * 4)
guard
  let readContext = CGContext(
    data: &pixels,
    width: W,
    height: H,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )
else { die("no context") }
readContext.draw(sourceCG, in: CGRect(x: 0, y: 0, width: W, height: H))

@inline(__always) func alpha(_ x: Int, _ y: Int) -> UInt8 { pixels[(y * W + x) * 4 + 3] }
@inline(__always) func rgb(_ x: Int, _ y: Int) -> (Int, Int, Int) {
  let i = (y * W + x) * 4
  return (Int(pixels[i]), Int(pixels[i + 1]), Int(pixels[i + 2]))
}

/* ---- read the art ------------------------------------------------------ */

// the paper: everything that is not the sheet's transparent margin
var paperMinX = W, paperMaxX = -1, paperMinY = H, paperMaxY = -1
for y in 0..<H {
  for x in 0..<W where alpha(x, y) > 40 {
    paperMinX = min(paperMinX, x); paperMaxX = max(paperMaxX, x)
    paperMinY = min(paperMinY, y); paperMaxY = max(paperMaxY, y)
  }
}

// the window: the flattened checkerboard — bright and neutral, the same test
// engine/layouts.ts uses to find it at runtime
func isWindow(_ x: Int, _ y: Int) -> Bool {
  guard alpha(x, y) >= 32 else { return false }
  let (r, g, b) = rgb(x, y)
  return r >= 220 && max(r, max(g, b)) - min(r, min(g, b)) < 10
}
var checkX0 = W, checkX1 = -1, checkY0 = H, checkY1 = -1
for y in 0..<H {
  for x in 0..<W where isWindow(x, y) {
    checkX0 = min(checkX0, x); checkX1 = max(checkX1, x)
    checkY0 = min(checkY0, y); checkY1 = max(checkY1, y)
  }
}
guard checkX1 > checkX0, checkY1 > checkY0 else { die("no window found in the stamp art") }

// The checkerboard's raw bounding box is *not* the printable area. Along the
// right edge the perforation notches bite past the checkerboard's own right
// edge, so the outermost columns of it are cut off from the body and joined to
// the sheet's transparent margin. engine/layouts.ts floods and then throws away
// any region touching the sheet edge, which is how it lands on a window box
// 36px narrower than the checkerboard. Flood the same way here, or the punched
// windows leak into the margin through a notch and the runtime finds no windows
// at all.
func floodBody() -> (Int, Int, Int, Int) {
  var seen = [UInt8](repeating: 0, count: W * H)
  var best = (0, W, H, -1, -1)   // count, minX, minY, maxX, maxY
  var stack = [Int]()
  @inline(__always) func open(_ p: Int) -> Bool {
    let x = p % W, y = p / W
    return alpha(x, y) < 32 || isWindow(x, y)
  }
  for start in 0..<(W * H) where seen[start] == 0 && open(start) {
    var minX = W, maxX = -1, minY = H, maxY = -1, count = 0
    stack.removeAll(keepingCapacity: true)
    stack.append(start)
    seen[start] = 1
    while let p = stack.popLast() {
      let x = p % W, y = p / W
      count += 1
      minX = min(minX, x); maxX = max(maxX, x)
      minY = min(minY, y); maxY = max(maxY, y)
      if x > 0, seen[p - 1] == 0, open(p - 1) { seen[p - 1] = 1; stack.append(p - 1) }
      if x < W - 1, seen[p + 1] == 0, open(p + 1) { seen[p + 1] = 1; stack.append(p + 1) }
      if y > 0, seen[p - W] == 0, open(p - W) { seen[p - W] = 1; stack.append(p - W) }
      if y < H - 1, seen[p + W] == 0, open(p + W) { seen[p + W] = 1; stack.append(p + W) }
    }
    let touchesEdge = minX == 0 || minY == 0 || maxX == W - 1 || maxY == H - 1
    if touchesEdge || count <= best.0 { continue }
    best = (count, minX, minY, maxX, maxY)
  }
  guard best.0 > 0 else { die("no printable body found in the stamp art") }
  return (best.1, best.2, best.3, best.4)
}
let body = floodBody()
// and keep a wall of paper between a window and the nearest notch
let inset = 10
let winX0 = body.0 + inset
let winY0 = body.1 + inset
let winX1 = body.2 - inset
let winY1 = body.3 - inset

// The vertical period of the sheet: how far down you have to go before the
// rows repeat. Found by autocorrelating each row's signature — where the paper
// starts on the left and ends on the right — over a clean stretch of the
// window, well clear of the wax seal. Peak-hunting got this wrong by a factor
// of two, and half a tooth is exactly the error that makes the repeated band
// come out as square nubs instead of round teeth.
var signature = [Int](repeating: 0, count: H)
for y in 0..<H {
  var left = 0
  while left < W && alpha(left, y) <= 40 { left += 1 }
  var right = W - 1
  while right >= 0 && alpha(right, y) <= 40 { right -= 1 }
  signature[y] = left * 4096 + right
}
let scanTop = winY0 + 40
let scanBottom = max(scanTop + 400, winY0 + (winY1 - winY0) / 2)
var scores = [Int: Double]()
for candidate in 30...420 {
  var total = 0.0
  var count = 0
  var y = scanTop
  while y + candidate <= scanBottom {
    total += abs(Double(signature[y + candidate] - signature[y]))
    count += 1
    y += 1
  }
  guard count > 50 else { continue }
  scores[candidate] = total / Double(count)
}
// Take the outright winner, and resist the urge to prefer the shortest period
// that scores about as well. The tooth pitch on this sheet is not a whole
// number of pixels — it is about 104.7 — so one tooth never repeats cleanly and
// three teeth do. The best score is the honest answer to "how far down do the
// rows actually repeat", which is the only question that matters here.
guard let period = scores.min(by: { $0.value < $1.value })?.key else {
  die("could not read the perforation period")
}

// The paper's own colour, averaged over the margin beside the window. Sampling
// a single pixel is not safe here: the sheet's left edge is scalloped, so a
// point that looks like it is on the paper is as likely to be in a notch, and
// the buffer is premultiplied — a transparent notch reads as pure black, which
// is then painted across the whole printable column.
var paperR = 0, paperG = 0, paperB = 0, paperN = 0
for y in stride(from: winY0, through: winY1, by: 3) {
  for x in 0..<winX0 {
    let (r, g, b) = rgb(x, y)
    guard alpha(x, y) > 240, r >= 200, max(r, max(g, b)) - min(r, min(g, b)) <= 26 else { continue }
    paperR += r; paperG += g; paperB += b; paperN += 1
  }
}
guard paperN > 0 else { die("could not sample the paper colour") }
let paperSample = (paperR / paperN, paperG / paperN, paperB / paperN)

// Where the wax seal starts. The repeated band has to clear it, or the stamp
// comes out wearing a ladder of seals.
//
// The test is the wax's *redness*, not "darker than paper": the window's own
// antialiased border is a half-transparent grey, and looking for anything that
// is not paper finds that on the very first row, which puts the seal 700px
// above where it really is. A run is required for the same reason — one stray
// pixel is not a seal.
var sealTop = winY1
for y in winY0...winY1 {
  var run = 0
  var found = false
  for x in winX0...winX1 {
    let (r, _, b) = rgb(x, y)
    if alpha(x, y) > 250 && r - b >= 45 {
      run += 1
      if run >= 12 { found = true; break }
    } else {
      run = 0
    }
  }
  if found { sealTop = y; break }
}

/* ---- decide the new sheet ---------------------------------------------- */

// Three windows of roughly the plate's shape, with a gutter between them. The
// old window's width is kept — it is the printable width of this stamp.
let winW = winX1 - winX0 + 1
let gutter = Int(Double(winW) * 0.055)
let newWinH = Int(Double(winW) / 1.06)          // a shade taller than square
let neededH = newWinH * 3 + gutter * 2
let oldWinH = winY1 - winY0 + 1
// grow by whole teeth only, or the perforations stutter at the seam
let grow = max(0, Int(ceil(Double(neededH - oldWinH) / Double(period))) * period)
let newH = H + grow

// The seam sits inside the old window, so both halves carry real border art —
// and the band that gets repeated has to end before the wax seal begins.
let cut = winY0 + period
guard cut + period <= sealTop else {
  die("no clean band between the window top (\(winY0)) and the seal (\(sealTop)) for a \(period)px tooth")
}

/* ---- compose ------------------------------------------------------------ */

var out = [UInt8](repeating: 0, count: W * newH * 4)

@inline(__always) func isWindowOut(_ x: Int, _ y: Int) -> Bool {
  let i = (y * W + x) * 4
  guard out[i + 3] >= 32 else { return false }
  let r = Int(out[i]), g = Int(out[i + 1]), b = Int(out[i + 2])
  return r >= 220 && max(r, max(g, b)) - min(r, min(g, b)) < 10
}

@inline(__always) func copyRow(from srcY: Int, to dstY: Int) {
  let s = srcY * bytesPerRow
  let d = dstY * bytesPerRow
  for i in 0..<bytesPerRow { out[d + i] = pixels[s + i] }
}

for y in 0..<cut { copyRow(from: y, to: y) }
for y in 0..<grow { copyRow(from: cut + (y % period), to: cut + y) }
for y in cut..<H { copyRow(from: y, to: y + grow) }

// Anything bright and neutral is paper or checkerboard; the wax seal is not.
// The distinction is the whole reason this is a test and not a filled rect:
// the seal overlaps the window in the original art, and a rectangle of paint
// across the printable column wipes it off the stamp.
@inline(__always) func isPaperish(_ x: Int, _ y: Int) -> Bool {
  let i = (y * W + x) * 4
  guard out[i + 3] > 40 else { return false }
  let r = Int(out[i]), g = Int(out[i + 1]), b = Int(out[i + 2])
  return r >= 200 && max(r, max(g, b)) - min(r, min(g, b)) <= 26
}

// The old checkerboard goes back to paper — copied from the paper margin on
// the *same row* rather than filled with one invented colour, so it carries the
// sheet's own tone and cannot drift away from it.
//
// Then the guard that matters: a fill that happens to be bright and neutral is
// itself a window as far as engine/layouts.ts is concerned. The averaged cream
// came out (237,233,228) — a spread of 9, one short of the threshold — which
// merged all three windows and the paper between them into a single region and
// left the runtime finding no windows at all. Push the fill just outside the
// test and the ambiguity is gone.
@inline(__always) func notAWindow(_ r: Int, _ g: Int, _ b: Int) -> (Int, Int, Int) {
  let spread = max(r, max(g, b)) - min(r, min(g, b))
  guard r >= 220, spread < 10 else { return (r, g, b) }
  return (r, g, max(0, b - (10 - spread) - 1))
}

let paperColumn = max(0, checkX0 - 12)
let printableTop = winY0
let printableBottom = winY1 + grow
for y in checkY0...(checkY1 + grow) {
  let j = (y * W + paperColumn) * 4
  var tone = (Int(out[j]), Int(out[j + 1]), Int(out[j + 2]))
  if out[j + 3] < 250 { tone = paperSample }
  let (fr, fg, fb) = notAWindow(tone.0, tone.1, tone.2)
  for x in checkX0...checkX1 where isWindowOut(x, y) {
    let i = (y * W + x) * 4
    out[i] = UInt8(fr)
    out[i + 1] = UInt8(fg)
    out[i + 2] = UInt8(fb)
    out[i + 3] = 255
  }
}

// Punch the three windows. Transparent is what engine/layouts.ts reads as a
// window, and every byte goes to zero: the buffer is premultiplied, so cream
// left sitting under a zero alpha decodes as a black bar.
let available = printableBottom - printableTop + 1
let block = newWinH * 3 + gutter * 2
let top = printableTop + (available - block) / 2
for slot in 0..<3 {
  let y0 = top + slot * (newWinH + gutter)
  for y in y0..<(y0 + newWinH) {
    for x in winX0...winX1 where isPaperish(x, y) {
      let i = (y * W + x) * 4
      out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0
    }
  }
}

/* ---- write -------------------------------------------------------------- */

guard
  let writeContext = CGContext(
    data: &out,
    width: W,
    height: newH,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  ),
  let cg = writeContext.makeImage(),
  let data = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
else { die("encode failed") }
try data.write(to: URL(fileURLWithPath: args[2]))

print("""
source \(W)x\(H)  paper x[\(paperMinX)…\(paperMaxX)] y[\(paperMinY)…\(paperMaxY)]
checkerboard x[\(checkX0)…\(checkX1)] y[\(checkY0)…\(checkY1)]
printable (flooded, inset \(inset)) x[\(winX0)…\(winX1)] y[\(winY0)…\(winY1)]  tooth period \(period)px
paper rgb \(paperSample)  seal starts y=\(sealTop)  seam at y=\(cut)
grew by \(grow) (\(grow / period) teeth) → \(W)x\(newH)
three windows \(winW)x\(newWinH) (aspect \(String(format: "%.3f", Double(winW) / Double(newWinH)))), gutter \(gutter)
wrote \(args[2])
""")
