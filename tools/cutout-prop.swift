import Foundation
import Vision
import CoreImage
import AppKit

// Lift the subject out of a photographed prop and write it as an RGBA PNG,
// trimmed to its own bounding box. Same job the app's cutout.ts does for the
// camera art, but done once at build time with Vision's subject mask so the
// glow behind these product shots does not survive as a bright fringe.

func die(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count >= 4 else { die("usage: cutout <in.png> <out.png> <maxDimension>") }
let inPath = args[1], outPath = args[2]
let maxDimension = CGFloat(Int(args[3]) ?? 1000)

guard let source = CIImage(contentsOf: URL(fileURLWithPath: inPath)) else {
  die("cannot read \(inPath)")
}

let handler = VNImageRequestHandler(ciImage: source, options: [:])
let request = VNGenerateForegroundInstanceMaskRequest()
try handler.perform([request])
guard let observation = request.results?.first else { die("no subject found in \(inPath)") }

let maskBuffer = try observation.generateScaledMaskForImage(
  forInstances: observation.allInstances,
  from: handler
)
var mask = CIImage(cvPixelBuffer: maskBuffer)

// The mask comes back at the model's own scale; stretch it onto the photo.
if mask.extent.size != source.extent.size {
  mask = mask.transformed(
    by: CGAffineTransform(
      scaleX: source.extent.width / mask.extent.width,
      y: source.extent.height / mask.extent.height
    )
  )
}

let blend = CIFilter(name: "CIBlendWithMask")!
blend.setValue(source, forKey: kCIInputImageKey)
blend.setValue(CIImage(color: .clear).cropped(to: source.extent), forKey: kCIInputBackgroundImageKey)
blend.setValue(mask, forKey: kCIInputMaskImageKey)
guard var cut = blend.outputImage else { die("blend failed") }

// Trim to what is actually opaque — a prop's box is its art, not the sheet it
// was photographed on, and every attachment number is a fraction of that box.
let context = CIContext(options: [.workingColorSpace: NSNull()])
let width = Int(source.extent.width), height = Int(source.extent.height)
var alpha = [UInt8](repeating: 0, count: width * height * 4)
alpha.withUnsafeMutableBytes { raw in
  context.render(
    cut,
    toBitmap: raw.baseAddress!,
    rowBytes: width * 4,
    bounds: cut.extent,
    format: .RGBA8,
    colorSpace: CGColorSpaceCreateDeviceRGB()
  )
}

var minX = width, minY = height, maxX = -1, maxY = -1
for y in 0..<height {
  for x in 0..<width where alpha[(y * width + x) * 4 + 3] > 12 {
    if x < minX { minX = x }
    if x > maxX { maxX = x }
    if y < minY { minY = y }
    if y > maxY { maxY = y }
  }
}
guard maxX >= minX, maxY >= minY else { die("mask is empty for \(inPath)") }

// CIImage's y runs up from the bottom; the scan above ran down from the top.
let box = CGRect(
  x: CGFloat(minX),
  y: CGFloat(height - 1 - maxY),
  width: CGFloat(maxX - minX + 1),
  height: CGFloat(maxY - minY + 1)
)
cut = cut.cropped(to: box).transformed(by: CGAffineTransform(translationX: -box.minX, y: -box.minY))

let scale = min(1, maxDimension / max(cut.extent.width, cut.extent.height))
if scale < 1 {
  cut = cut.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
}

guard
  let cg = context.createCGImage(cut, from: cut.extent),
  let data = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
else { die("encode failed") }
try data.write(to: URL(fileURLWithPath: outPath))
print("\(outPath) \(Int(cut.extent.width))x\(Int(cut.extent.height))")
