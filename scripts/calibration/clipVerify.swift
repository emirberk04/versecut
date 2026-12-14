// Clip export check (package 10): swiftc -O clipVerify.swift -o /tmp/clipVerify && clipVerify <file.mp4> [frame-dump-dir] [t1,t2,...]
// Prints codec / size / fps / duration / frame spacing and, for clips made with the `m` debug mark, audio click − video mark.
import AVFoundation
import AppKit

let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1])
let asset = AVURLAsset(url: url)
let sem = DispatchSemaphore(value: 0)
Task {
  do {
    let dur = try await asset.load(.duration)
    print("duration", CMTimeGetSeconds(dur))
    for track in try await asset.load(.tracks) {
      let descs = try await track.load(.formatDescriptions)
      let tr = try await track.load(.timeRange)
      let rate = try await track.load(.estimatedDataRate)
      for d in descs {
        let sub = CMFormatDescriptionGetMediaSubType(d)
        let code = String(format: "%c%c%c%c", (sub >> 24) & 255, (sub >> 16) & 255, (sub >> 8) & 255, sub & 255)
        if track.mediaType == .video {
          let dim = CMVideoFormatDescriptionGetDimensions(d)
          let fps = try await track.load(.nominalFrameRate)
          let ext = CMFormatDescriptionGetExtensions(d) as? [String: Any] ?? [:]
          print("video", code, dim.width, "x", dim.height, "fps", fps, "kbps", Int(rate / 1000), "start", CMTimeGetSeconds(tr.start), "dur", CMTimeGetSeconds(tr.duration),
                "primaries", ext["CVImageBufferColorPrimaries"] ?? "-", "matrix", ext["CVImageBufferYCbCrMatrix"] ?? "-", "fullRange", ext["FullRangeVideo"] ?? "-")
        } else if track.mediaType == .audio {
          let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(d)!.pointee
          print("audio", code, asbd.mSampleRate, "Hz ch", asbd.mChannelsPerFrame, "kbps", Int(rate / 1000), "start", CMTimeGetSeconds(tr.start), "dur", CMTimeGetSeconds(tr.duration))
        }
      }
    }
    // video: frame times + marker (top right corner luminance)
    var frameTimes: [Double] = []
    var marks: [Double] = []
    if let vt = try await asset.loadTracks(withMediaType: .video).first {
      let reader = try AVAssetReader(asset: asset)
      let out = AVAssetReaderTrackOutput(track: vt, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
      reader.add(out); reader.startReading()
      var prevOn = false
      let dumpDir = args.count > 2 ? args[2] : nil
      let dumpTimes = args.count > 3 ? args[3].split(separator: ",").compactMap { Double($0) } : []
      var dumped = Set<Int>()
      while let sb = out.copyNextSampleBuffer() {
        let t = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))
        frameTimes.append(t)
        guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
        CVPixelBufferLockBaseAddress(pb, .readOnly)
        let w = CVPixelBufferGetWidth(pb), h = CVPixelBufferGetHeight(pb), bpr = CVPixelBufferGetBytesPerRow(pb)
        let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
        let x = w - Int(Double(w) * 0.04), y = Int(Double(w) * 0.04)
        let p = base + y * bpr + x * 4
        let lum = (Int(p[0]) + Int(p[1]) + Int(p[2])) / 3
        let on = lum > 128
        if on && !prevOn { marks.append(t) }
        prevOn = on
        CVPixelBufferUnlockBaseAddress(pb, .readOnly)
        if let dir = dumpDir {
          for (i, dt) in dumpTimes.enumerated() where !dumped.contains(i) && t >= dt {
            dumped.insert(i)
            let ci = CIImage(cvPixelBuffer: pb)
            let rep = NSBitmapImageRep(ciImage: ci)
            let scale = 540.0 / Double(max(w, h))
            let small = NSImage(size: NSSize(width: Double(w) * scale, height: Double(h) * scale))
            small.lockFocus(); rep.draw(in: NSRect(origin: .zero, size: small.size)); small.unlockFocus()
            if let tiff = small.tiffRepresentation, let r2 = NSBitmapImageRep(data: tiff), let png = r2.representation(using: .png, properties: [:]) {
              try? png.write(to: URL(fileURLWithPath: "\(dir)/frame_\(String(format: "%05.2f", dt)).png"))
            }
          }
        }
      }
      var deltas: [Double] = []
      for i in 1..<frameTimes.count { deltas.append(frameTimes[i] - frameTimes[i - 1]) }
      print("frames", frameTimes.count, "first", frameTimes.first ?? -1, "last", frameTimes.last ?? -1, "delta min/max ms", (deltas.min() ?? 0) * 1000, (deltas.max() ?? 0) * 1000)
    }
    // audio: click onsets
    var clicks: [Double] = []
    if let at = try await asset.loadTracks(withMediaType: .audio).first {
      let reader = try AVAssetReader(asset: asset)
      let out = AVAssetReaderTrackOutput(track: at, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false])
      reader.add(out); reader.startReading()
      var lastClick = -1.0
      var total = 0
      var peak = 0
      while let sb = out.copyNextSampleBuffer() {
        let t0 = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))
        let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(CMSampleBufferGetFormatDescription(sb)!)!.pointee
        let ch = Int(asbd.mChannelsPerFrame)
        guard let bb = CMSampleBufferGetDataBuffer(sb) else { continue }
        var len = 0; var ptr: UnsafeMutablePointer<Int8>? = nil
        CMBlockBufferGetDataPointer(bb, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &len, dataPointerOut: &ptr)
        let n = len / 2 / ch
        ptr!.withMemoryRebound(to: Int16.self, capacity: n * ch) { s in
          for i in 0..<n {
            let v = abs(Int(s[i * ch]))
            peak = max(peak, v)
            let t = t0 + Double(i) / asbd.mSampleRate
            if v > 6000 && t - lastClick > 0.2 { clicks.append(t); lastClick = t }
          }
        }
        total += n
      }
      print("audio frames", total, "peak", peak, "clicks", clicks.count)
    }
    if !marks.isEmpty && !clicks.isEmpty {
      var diffs: [Double] = []
      for c in clicks { if let m = marks.min(by: { abs($0 - c) < abs($1 - c) }) { diffs.append((c - m) * 1000) } }
      let s = diffs.sorted()
      print("marks", marks.count, "A-V ms (audio click − video mark): min", s.first!, "median", s[s.count / 2], "max", s.last!)
      print("first marks", marks.prefix(4), "first clicks", clicks.prefix(4))
    }
  } catch { print("error", error) }
  sem.signal()
}
sem.wait()
