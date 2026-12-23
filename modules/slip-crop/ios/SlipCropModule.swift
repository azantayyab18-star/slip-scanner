import ExpoModulesCore
import CoreImage
import ImageIO
import UIKit

public class SlipCropModule: Module {
  private let context = CIContext()
  private var cache: URL { FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0] }

  private func decode(_ uri: String, limit: Int) throws -> CGImage {
    guard let url = URL(string: uri), url.isFileURL,
          url.resolvingSymlinksInPath().path.hasPrefix(cache.resolvingSymlinksInPath().path + "/"),
          let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: limit
          ] as CFDictionary) else { throw CocoaError(.fileReadCorruptFile) }
    return image
  }

  public func definition() -> ModuleDefinition {
    Name("SlipCrop")

    AsyncFunction("thumbnail") { (uri: String) throws -> Data in
      let image = try self.decode(uri, limit: 512)
      var bytes = Data(count: 256 * 256)
      try bytes.withUnsafeMutableBytes { (ptr: UnsafeMutableRawBufferPointer) in
        guard let ctx = CGContext(data: ptr.baseAddress, width: 256, height: 256, bitsPerComponent: 8,
                                  bytesPerRow: 256, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)
        else { throw CocoaError(.fileReadUnknown) }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: 256, height: 256))
      }
      return bytes
    }

    AsyncFunction("rectify") { (uri: String, coordinates: [Double]) throws -> String in
      guard coordinates.count == 8 || coordinates.count == 16 else { throw CocoaError(.fileReadCorruptFile) }
      let source = CIImage(cgImage: try self.decode(uri, limit: 3072))
      var pages: [UIImage] = []
      for offset in stride(from: 0, to: coordinates.count, by: 8) {
        func point(_ i: Int) -> CIVector {
          CIVector(x: coordinates[offset + i] * source.extent.width,
                   y: (1 - coordinates[offset + i + 1]) * source.extent.height)
        }
        let page = source.applyingFilter("CIPerspectiveCorrection", parameters: [
          "inputTopLeft": point(0), "inputTopRight": point(2),
          "inputBottomRight": point(4), "inputBottomLeft": point(6)
        ])
        guard page.extent.width <= 4096, page.extent.height <= 4096,
              let image = self.context.createCGImage(page, from: page.extent)
        else { throw CocoaError(.fileReadCorruptFile) }
        pages.append(UIImage(cgImage: image))
      }
      let width = pages.reduce(CGFloat(0)) { $0 + $1.size.width } + (pages.count == 2 ? 32 : 0)
      let height = pages.map { $0.size.height }.max() ?? 0
      guard width > 0, width <= 4096, height > 0 else { throw CocoaError(.fileReadCorruptFile) }
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      let renderer = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format)
      let jpeg = renderer.jpegData(withCompressionQuality: 0.94) { ctx in
        ctx.cgContext.setFillColor(UIColor.white.cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        var x: CGFloat = 0
        for page in pages {
          page.draw(at: CGPoint(x: x, y: 0))
          x += page.size.width + 32
        }
      }
      let url = self.cache.appendingPathComponent("slip-\(UUID().uuidString).jpg")
      try jpeg.write(to: url, options: .atomic)
      return url.absoluteString
    }
  }
}
