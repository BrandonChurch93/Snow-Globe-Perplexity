// read.swift <film> <list out> <picture dir> <comma list of picture numbers to save>
// Reads the film's picture track with AVFoundation's AVAssetReader (the library QuickTime Player and Safari decode
// with), asks for the decoder's own 4:2:0 two-plane pictures with no conversion, and writes one line a picture:
// its number and the md5 of its bytes (the Y rows, then the CbCr rows), the same bytes ffmpeg hashes for nv12.
// The pictures named in the last argument are also written as grey PGM files (the Y plane alone).
import AVFoundation
import CryptoKit
import Foundation

let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1])
let listPath = args[2]
let picDir = args[3]
let want = Set(args[4].split(separator: ",").compactMap { Int($0) })
let asset = AVURLAsset(url: url)
let tracks = asset.tracks(withMediaType: .video)
guard let track = tracks.first else { print("NO PICTURE TRACK"); exit(2) }
let reader = try! AVAssetReader(asset: asset)
let settings: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
let out = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
out.alwaysCopiesSampleData = false
reader.add(out)
guard reader.startReading() else { print("READER DID NOT START: \(String(describing: reader.error))"); exit(3) }
var lines = [String]()
var n = 0
var noImage = 0
while let sb = out.copyNextSampleBuffer() {
    guard let pb = CMSampleBufferGetImageBuffer(sb) else { noImage += 1; continue }
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    var md5 = Insecure.MD5()
    var luma = Data()
    for plane in 0..<2 {
        let base = CVPixelBufferGetBaseAddressOfPlane(pb, plane)!
        let bpr = CVPixelBufferGetBytesPerRowOfPlane(pb, plane)
        let w = CVPixelBufferGetWidthOfPlane(pb, plane) * (plane == 0 ? 1 : 2)
        let h = CVPixelBufferGetHeightOfPlane(pb, plane)
        for y in 0..<h {
            let row = UnsafeRawBufferPointer(start: base + y * bpr, count: w)
            md5.update(bufferPointer: row)
            if plane == 0 && want.contains(n) { luma.append(contentsOf: row) }
        }
    }
    if want.contains(n) {
        let w = CVPixelBufferGetWidthOfPlane(pb, 0), h = CVPixelBufferGetHeightOfPlane(pb, 0)
        var d = "P5\n\(w) \(h)\n255\n".data(using: .ascii)!
        d.append(luma)
        try! d.write(to: URL(fileURLWithPath: "\(picDir)/picture-\(String(format: "%06d", n)).pgm"))
    }
    CVPixelBufferUnlockBaseAddress(pb, .readOnly)
    let t = CMSampleBufferGetPresentationTimeStamp(sb)
    lines.append("\(n) \(md5.finalize().map { String(format: "%02x", $0) }.joined()) \(t.value)/\(t.timescale)")
    n += 1
}
try! lines.joined(separator: "\n").write(toFile: listPath, atomically: true, encoding: .ascii)
let size = track.naturalSize
print("pictures \(n) samples without a picture \(noImage) reader status \(reader.status.rawValue) error \(String(describing: reader.error)) size \(Int(size.width))x\(Int(size.height)) rate \(track.nominalFrameRate)")
