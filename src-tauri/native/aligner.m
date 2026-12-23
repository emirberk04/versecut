// The lyrics model (Core ML) for the word aligner (align.rs). One model, fixed input length:
//   in   features  [1, T, 160] float32   mask [1, T] float32 (1 = sound, 0 = padding)
//   out  logprobs  [1, T, V]             voicing [1, T]
// Runs on the GPU (~0.1 s per part, prepared once in ~30 s). The Neural Engine compiler did not finish
// this model within 8 minutes.
#import <CoreML/CoreML.h>
#import <Foundation/Foundation.h>
#include <string.h>

static void fail(char *err, int cap, NSString *why) {
  if (err && cap > 0) strlcpy(err, why.UTF8String ?: "unknown error", (size_t)cap);
}

/// units: 0 = Neural Engine + CPU, 1 = all, 2 = CPU only, 3 = GPU + CPU
void *sg_align_open(const char *path, int units, char *err, int cap) {
  @autoreleasepool {
    if (@available(macOS 14.0, *)) {
      MLModelConfiguration *c = [MLModelConfiguration new];
      c.computeUnits = units == 1 ? MLComputeUnitsAll : units == 2 ? MLComputeUnitsCPUOnly
        : units == 3 ? MLComputeUnitsCPUAndGPU : MLComputeUnitsCPUAndNeuralEngine;
      NSError *e = nil;
      MLModel *m = [MLModel modelWithContentsOfURL:[NSURL fileURLWithPath:@(path)] configuration:c error:&e];
      if (!m) { fail(err, cap, e.localizedDescription); return NULL; }
      return (void *)CFBridgingRetain(m);
    }
    fail(err, cap, @"needs macOS 14");
    return NULL;
  }
}

void sg_align_close(void *h) {
  if (h) CFRelease(h);
}

/// .mlpackage / .mlmodel → .mlmodelc at `to` (replaced). 1 = ok.
int sg_align_compile(const char *from, const char *to, char *err, int cap) {
  @autoreleasepool {
    NSError *e = nil;
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    NSURL *tmp = [MLModel compileModelAtURL:[NSURL fileURLWithPath:@(from)] error:&e];
#pragma clang diagnostic pop
    if (!tmp) { fail(err, cap, e.localizedDescription); return 0; }
    NSFileManager *fm = NSFileManager.defaultManager;
    NSURL *dst = [NSURL fileURLWithPath:@(to)];
    [fm removeItemAtURL:dst error:nil];
    if (![fm moveItemAtURL:tmp toURL:dst error:&e]) { fail(err, cap, e.localizedDescription); return 0; }
    return 1;
  }
}

/// the model's fixed length (rows) and vocabulary size; 0 when it is not the expected kind
int sg_align_shape(void *h, int *vocab) {
  @autoreleasepool {
    MLModel *m = (__bridge MLModel *)h;
    NSArray<NSNumber *> *in = m.modelDescription.inputDescriptionsByName[@"features"].multiArrayConstraint.shape;
    NSArray<NSNumber *> *out = m.modelDescription.outputDescriptionsByName[@"logprobs"].multiArrayConstraint.shape;
    if (in.count != 3 || in[2].intValue != 160) return 0;
    *vocab = out.count == 3 ? out[2].intValue : 0;
    return in[1].intValue;
  }
}

static float at(MLMultiArray *a, NSInteger i) {
  switch (a.dataType) {
    case MLMultiArrayDataTypeFloat32: return ((const float *)a.dataPointer)[i];
    case MLMultiArrayDataTypeFloat16: return (float)((const __fp16 *)a.dataPointer)[i];
    default: return [a objectAtIndexedSubscript:i].floatValue;
  }
}

/// `feat`: rows × 160. Writes rows × (ncols + 1): the chosen columns, then the voicing. 1 = ok.
int sg_align_run(void *h, const float *feat, int rows, const int *cols, int ncols, float *out, char *err, int cap) {
  @autoreleasepool {
    MLModel *m = (__bridge MLModel *)h;
    int vocab = 0;
    int T = sg_align_shape(h, &vocab);
    if (T <= 0 || rows > T) { fail(err, cap, @"unexpected model shape"); return 0; }
    NSError *e = nil;
    MLMultiArray *x = [[MLMultiArray alloc] initWithShape:@[@1, @(T), @160] dataType:MLMultiArrayDataTypeFloat32 error:&e];
    MLMultiArray *k = [[MLMultiArray alloc] initWithShape:@[@1, @(T)] dataType:MLMultiArrayDataTypeFloat32 error:&e];
    if (!x || !k) { fail(err, cap, e.localizedDescription); return 0; }
    float *xp = (float *)x.dataPointer, *kp = (float *)k.dataPointer;
    memset(xp, 0, sizeof(float) * (size_t)T * 160);
    memcpy(xp, feat, sizeof(float) * (size_t)rows * 160);
    for (int i = 0; i < T; i++) kp[i] = i < rows ? 1.f : 0.f;
    MLDictionaryFeatureProvider *in = [[MLDictionaryFeatureProvider alloc] initWithDictionary:@{ @"features": x, @"mask": k } error:&e];
    id<MLFeatureProvider> r = in ? [m predictionFromFeatures:in error:&e] : nil;
    MLMultiArray *lp = [r featureValueForName:@"logprobs"].multiArrayValue;
    MLMultiArray *v = [r featureValueForName:@"voicing"].multiArrayValue;
    if (!lp || !v || lp.shape.count != 3) { fail(err, cap, e.localizedDescription ?: @"no output"); return 0; }
    NSInteger sr = lp.strides[1].integerValue, sc = lp.strides[2].integerValue, sv = v.strides.count > 1 ? v.strides[1].integerValue : 1;
    int V = lp.shape[2].intValue;
    for (int t = 0; t < rows; t++) {
      float *o = out + (size_t)t * (size_t)(ncols + 1);
      for (int c = 0; c < ncols; c++) o[c] = cols[c] >= 0 && cols[c] < V ? at(lp, t * sr + cols[c] * sc) : -30.f;
      o[ncols] = at(v, t * sv);
    }
    return 1;
  }
}
