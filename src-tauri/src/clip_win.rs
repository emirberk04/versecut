//! Windows: the clip file writer of clip.rs on Media Foundation's sink writer. The H.264 the page
//! encoded with WebCodecs is passed through (no re-encode), the PCM is encoded to AAC by the
//! system encoder, the MPEG-4 sink interleaves both. Same contract as native/clip_writer.m.
use std::path::{Path, PathBuf};

use windows::Win32::Media::MediaFoundation::{
  IMFMediaType, IMFSample, IMFSinkWriter, MF_MT_AAC_PAYLOAD_TYPE, MF_MT_ALL_SAMPLES_INDEPENDENT, MF_MT_AUDIO_AVG_BYTES_PER_SECOND,
  MF_MT_AUDIO_BITS_PER_SAMPLE, MF_MT_AUDIO_BLOCK_ALIGNMENT, MF_MT_AUDIO_NUM_CHANNELS, MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_AVG_BITRATE,
  MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE, MF_MT_MPEG_SEQUENCE_HEADER, MF_MT_PIXEL_ASPECT_RATIO,
  MF_MT_SUBTYPE, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_TRANSCODE_CONTAINERTYPE, MF_VERSION, MFAudioFormat_AAC, MFAudioFormat_PCM,
  MFCreateAttributes, MFCreateMediaType, MFCreateMemoryBuffer, MFCreateSample, MFCreateSinkWriterFromURL, MFMediaType_Audio,
  MFMediaType_Video, MFSTARTUP_FULL, MFSampleExtension_CleanPoint, MFShutdown, MFStartup, MFTranscodeContainerType_MPEG4,
  MFVideoFormat_H264, MFVideoInterlace_Progressive,
};
use windows::core::HSTRING;

use super::ClipSpec;

/// The Windows AAC encoder takes 96 / 128 / 160 / 192 kb/s only: the highest (bytes per second).
const AAC_BYTES_PER_SEC: u32 = 24_000;

fn err(context: &str, e: windows::core::Error) -> String {
  format!("{context}: {e}")
}

/// `AVCDecoderConfigurationRecord` → (NAL length size, SPS + PPS as Annex B). Pure.
pub fn avcc_to_annexb(avcc: &[u8]) -> Option<(usize, Vec<u8>)> {
  if avcc.len() < 7 || avcc[0] != 1 {
    return None;
  }
  let len_size = (avcc[4] & 3) as usize + 1;
  let mut out = Vec::new();
  let mut i = 5;
  let n_sps = (avcc[i] & 0x1f) as usize;
  i += 1;
  let take = |i: &mut usize, out: &mut Vec<u8>| -> Option<()> {
    let len = u16::from_be_bytes([*avcc.get(*i)?, *avcc.get(*i + 1)?]) as usize;
    *i += 2;
    out.extend_from_slice(&[0, 0, 0, 1]);
    out.extend_from_slice(avcc.get(*i..*i + len)?);
    *i += len;
    Some(())
  };
  for _ in 0..n_sps {
    take(&mut i, &mut out)?;
  }
  let n_pps = *avcc.get(i)? as usize;
  i += 1;
  for _ in 0..n_pps {
    take(&mut i, &mut out)?;
  }
  Some((len_size, out))
}

/// Length-prefixed NAL units → Annex B start codes. Pure.
pub fn to_annexb(data: &[u8], len_size: usize) -> Vec<u8> {
  let mut out = Vec::with_capacity(data.len() + 16);
  let mut i = 0;
  while i + len_size <= data.len() {
    let mut len = 0usize;
    for b in &data[i..i + len_size] {
      len = (len << 8) | *b as usize;
    }
    i += len_size;
    let end = (i + len).min(data.len());
    out.extend_from_slice(&[0, 0, 0, 1]);
    out.extend_from_slice(&data[i..end]);
    i = end;
  }
  out
}

pub fn movies_dir() -> Option<PathBuf> {
  use windows::Win32::UI::Shell::{FOLDERID_Videos, KF_FLAG_DEFAULT, SHGetKnownFolderPath};
  unsafe {
    let p = SHGetKnownFolderPath(&FOLDERID_Videos, KF_FLAG_DEFAULT, None).ok()?;
    let s = p.to_string().ok();
    windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as *const _));
    s.map(PathBuf::from)
  }
}

/// File Explorer with the file selected.
pub fn reveal(path: &str) {
  let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{path}")).spawn();
}

/// An open file. Dropped without `finish` = cancelled, the partial file is deleted.
pub struct Writer {
  writer: Option<IMFSinkWriter>,
  path: PathBuf,
  video: u32,
  audio: Option<u32>,
  len_size: usize,
  timescale: i64,
  audio_rate: f64,
}

fn media_type() -> Result<IMFMediaType, String> {
  unsafe { MFCreateMediaType() }.map_err(|e| err("media type", e))
}

impl Writer {
  pub fn open(path: &Path, spec: &ClipSpec, timescale: i32, audio_rate: f64) -> Result<Writer, String> {
    let (len_size, header) = avcc_to_annexb(&spec.avcc).ok_or("bad H.264 configuration")?;
    unsafe {
      MFStartup(MF_VERSION, MFSTARTUP_FULL).map_err(|e| err("Media Foundation", e))?;
      let mut attrs = None;
      MFCreateAttributes(&mut attrs, 2).map_err(|e| err("attributes", e))?;
      let attrs = attrs.ok_or("attributes")?;
      let _ = attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1);
      let _ = attrs.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &MFTranscodeContainerType_MPEG4);
      let writer =
        MFCreateSinkWriterFromURL(&HSTRING::from(path.as_os_str()), None, &attrs).map_err(|e| err("could not create the file", e))?;

      // video: H.264 in, H.264 out (passthrough)
      let v = media_type()?;
      v.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| err("video type", e))?;
      v.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264).map_err(|e| err("video type", e))?;
      v.SetUINT64(&MF_MT_FRAME_SIZE, ((spec.width as u64) << 32) | spec.height as u64).map_err(|e| err("video size", e))?;
      v.SetUINT64(&MF_MT_FRAME_RATE, ((spec.fps as u64) << 32) | 1).map_err(|e| err("video rate", e))?;
      v.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1).map_err(|e| err("video aspect", e))?;
      v.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(|e| err("video type", e))?;
      let _ = v.SetUINT32(&MF_MT_AVG_BITRATE, 16_000_000);
      v.SetBlob(&MF_MT_MPEG_SEQUENCE_HEADER, &header).map_err(|e| err("video header", e))?;
      let video = writer.AddStream(&v).map_err(|e| err("video stream", e))?;
      writer.SetInputMediaType(video, &v, None).map_err(|e| err("video input", e))?;

      // audio: 16-bit stereo PCM in, AAC out
      let audio = if audio_rate > 0.0 {
        let rate = audio_rate.round() as u32;
        let out = media_type()?;
        out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).map_err(|e| err("audio type", e))?;
        out.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC).map_err(|e| err("audio type", e))?;
        out.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).map_err(|e| err("audio type", e))?;
        out.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, rate).map_err(|e| err("audio type", e))?;
        out.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2).map_err(|e| err("audio type", e))?;
        out.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, AAC_BYTES_PER_SEC).map_err(|e| err("audio type", e))?;
        let _ = out.SetUINT32(&MF_MT_AAC_PAYLOAD_TYPE, 0);
        let stream = writer.AddStream(&out).map_err(|e| err("audio stream (AAC needs 44.1 or 48 kHz)", e))?;
        let input = media_type()?;
        input.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).map_err(|e| err("audio type", e))?;
        input.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM).map_err(|e| err("audio type", e))?;
        input.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).map_err(|e| err("audio type", e))?;
        input.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, rate).map_err(|e| err("audio type", e))?;
        input.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2).map_err(|e| err("audio type", e))?;
        input.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, 4).map_err(|e| err("audio type", e))?;
        input.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, rate * 4).map_err(|e| err("audio type", e))?;
        let _ = input.SetUINT32(&MF_MT_ALL_SAMPLES_INDEPENDENT, 1);
        writer.SetInputMediaType(stream, &input, None).map_err(|e| err("audio encoder", e))?;
        Some(stream)
      } else {
        None
      };
      writer.BeginWriting().map_err(|e| err("could not start writing", e))?;
      Ok(Writer { writer: Some(writer), path: path.to_path_buf(), video, audio, len_size, timescale: timescale as i64, audio_rate })
    }
  }

  fn sample(data: &[u8], time_hns: i64, duration_hns: i64) -> Result<IMFSample, String> {
    unsafe {
      let buffer = MFCreateMemoryBuffer(data.len() as u32).map_err(|e| err("buffer", e))?;
      let mut ptr = std::ptr::null_mut();
      buffer.Lock(&mut ptr, None, None).map_err(|e| err("buffer", e))?;
      std::ptr::copy_nonoverlapping(data.as_ptr(), ptr, data.len());
      buffer.Unlock().map_err(|e| err("buffer", e))?;
      buffer.SetCurrentLength(data.len() as u32).map_err(|e| err("buffer", e))?;
      let sample = MFCreateSample().map_err(|e| err("sample", e))?;
      sample.AddBuffer(&buffer).map_err(|e| err("sample", e))?;
      sample.SetSampleTime(time_hns).map_err(|e| err("sample", e))?;
      sample.SetSampleDuration(duration_hns).map_err(|e| err("sample", e))?;
      Ok(sample)
    }
  }

  fn hns(&self, units: i64) -> i64 {
    units * 10_000_000 / self.timescale.max(1)
  }

  pub fn video(&mut self, data: &[u8], pts: i64, _dts: i64, duration: i64, key: bool) -> Result<(), String> {
    let writer = self.writer.as_ref().ok_or("the file writer stopped")?;
    let annexb = to_annexb(data, self.len_size);
    let sample = Self::sample(&annexb, self.hns(pts), self.hns(duration))?;
    unsafe {
      if key {
        let _ = sample.SetUINT32(&MFSampleExtension_CleanPoint, 1);
      }
      writer.WriteSample(self.video, &sample).map_err(|e| err("video frame", e))
    }
  }

  pub fn audio(&mut self, pcm: &[i16], start: i64) -> Result<(), String> {
    let (Some(writer), Some(stream)) = (self.writer.as_ref(), self.audio) else { return Ok(()) };
    let bytes: Vec<u8> = pcm.iter().flat_map(|s| s.to_le_bytes()).collect();
    let frames = (pcm.len() / 2) as f64;
    let t = (start as f64 / self.audio_rate * 1e7).round() as i64;
    let d = (frames / self.audio_rate * 1e7).round() as i64;
    let sample = Self::sample(&bytes, t, d)?;
    unsafe { writer.WriteSample(stream, &sample).map_err(|e| err("audio", e)) }
  }

  /// The sink writer blocks inside WriteSample instead of refusing: always ready.
  pub fn ready(&self, _which: i32) -> i32 {
    if self.writer.is_some() { 1 } else { -1 }
  }

  pub fn end_input(&mut self, _which: i32) {}

  pub fn finish(mut self, _end: i64) -> Result<(), String> {
    let writer = self.writer.take().ok_or("the file writer stopped")?;
    let r = unsafe { writer.Finalize() }.map_err(|e| err("could not finish the file", e));
    drop(writer);
    unsafe {
      let _ = MFShutdown();
    }
    if r.is_err() {
      let _ = std::fs::remove_file(&self.path);
    }
    r
  }
}

impl Drop for Writer {
  fn drop(&mut self) {
    if let Some(w) = self.writer.take() {
      drop(w);
      let _ = std::fs::remove_file(&self.path);
      unsafe {
        let _ = MFShutdown();
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn annexb() {
    // version 1, profile, compat, level, 4-byte lengths, 1 SPS (2 bytes), 1 PPS (1 byte)
    let avcc = [1, 0x64, 0, 0x28, 0xFF, 0xE1, 0, 2, 0x67, 0xAA, 1, 0, 1, 0x68];
    let (len, header) = avcc_to_annexb(&avcc).unwrap();
    assert_eq!(len, 4);
    assert_eq!(header, vec![0, 0, 0, 1, 0x67, 0xAA, 0, 0, 0, 1, 0x68]);
    assert_eq!(to_annexb(&[0, 0, 0, 2, 0x65, 0x11, 0, 0, 0, 1, 0x41], 4), vec![0, 0, 0, 1, 0x65, 0x11, 0, 0, 0, 1, 0x41]);
  }
}
