/*
 * Baglæns – pure audio helpers.
 *
 * Works both in the browser (window.BaglaensAudio) and in Node (module.exports),
 * so the tricky parts – reversing, trimming and WAV encoding – can be unit-tested
 * without a browser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BaglaensAudio = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** Highest absolute sample value across all channels (0 if empty). */
  function peakOf(channels) {
    var peak = 0;
    for (var c = 0; c < channels.length; c++) {
      var data = channels[c];
      for (var i = 0; i < data.length; i++) {
        var value = Math.abs(data[i]);
        if (value > peak) peak = value;
      }
    }
    return peak;
  }

  /**
   * Reverse every channel: output[i] = input[length - 1 - i].
   * The input arrays are left untouched.
   */
  function reverseChannels(channels) {
    return channels.map(function (src) {
      var length = src.length;
      var dst = new Float32Array(length);
      for (var i = 0; i < length; i++) {
        dst[i] = src[length - 1 - i];
      }
      return dst;
    });
  }

  /** Cut channels down to the half-open range [start, end). */
  function sliceChannels(channels, start, end) {
    var total = channels[0] ? channels[0].length : 0;
    var from = Math.max(0, Math.min(total, start | 0));
    var to = Math.max(from, Math.min(total, end | 0));
    return channels.map(function (src) {
      var out = new Float32Array(to - from);
      out.set(src.subarray(from, to));
      return out;
    });
  }

  /**
   * Find the audible part of a recording, ignoring leading and trailing silence,
   * and keep a little padding around it so consonants are not clipped.
   *
   * Returns { start, end, silent } where [start, end) is the range to keep.
   */
  function findTrimRange(channels, sampleRate, options) {
    var opts = options || {};
    var length = channels[0] ? channels[0].length : 0;
    if (!length) return { start: 0, end: 0, silent: true };

    var peak = peakOf(channels);
    var silentThreshold = opts.silentThreshold != null ? opts.silentThreshold : 0.002;
    if (peak < silentThreshold) return { start: 0, end: length, silent: true };

    var threshold = Math.max(
      opts.minThreshold != null ? opts.minThreshold : 0.0035,
      peak * (opts.peakRatio != null ? opts.peakRatio : 0.03)
    );
    var paddingSeconds = opts.paddingSeconds != null ? opts.paddingSeconds : 0.07;
    var padding = Math.round(sampleRate * paddingSeconds);

    var first = -1;
    var last = -1;
    for (var i = 0; i < length; i++) {
      var hit = false;
      for (var c = 0; c < channels.length; c++) {
        if (Math.abs(channels[c][i]) > threshold) {
          hit = true;
          break;
        }
      }
      if (hit) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) return { start: 0, end: length, silent: false };

    var start = Math.max(0, first - padding);
    var end = Math.min(length, last + padding + 1);
    var minLength = Math.round(sampleRate * 0.12);
    if (end - start < minLength) return { start: 0, end: length, silent: false };
    return { start: start, end: end, silent: false };
  }

  /** Root-mean-square loudness across all channels. */
  function rmsOf(channels) {
    var sum = 0;
    var count = 0;
    for (var c = 0; c < channels.length; c++) {
      var data = channels[c];
      for (var i = 0; i < data.length; i++) {
        sum += data[i] * data[i];
        count++;
      }
    }
    return count ? Math.sqrt(sum / count) : 0;
  }

  /**
   * Peak envelope for waveform bars: `barCount` values between 0 and 1.
   * The loudest bar is always 1, so quiet recordings still look like something.
   */
  function computePeaks(channels, barCount) {
    var count = Math.max(1, barCount | 0);
    var peaks = new Array(count);
    for (var k = 0; k < count; k++) peaks[k] = 0;

    var length = channels[0] ? channels[0].length : 0;
    if (!length) return peaks;

    var maxPeak = 0;
    var step = length / count;
    for (var b = 0; b < count; b++) {
      var start = Math.floor(b * step);
      var end = Math.max(start + 1, Math.floor((b + 1) * step));
      // Cap the work per bucket on long recordings.
      var stride = Math.max(1, Math.floor((end - start) / 64));
      var peak = 0;
      for (var c = 0; c < channels.length; c++) {
        var data = channels[c];
        for (var i = start; i < end && i < length; i += stride) {
          var value = Math.abs(data[i]);
          if (value > peak) peak = value;
        }
      }
      peaks[b] = peak;
      if (peak > maxPeak) maxPeak = peak;
    }

    if (maxPeak > 0) {
      for (var j = 0; j < count; j++) {
        // A gentle curve keeps quiet parts visible next to loud ones.
        peaks[j] = Math.min(1, Math.pow(peaks[j] / maxPeak, 0.7));
      }
    }
    return peaks;
  }

  /**
   * Encode PCM audio as a 16-bit WAV file (keeps the original sample rate and
   * channel count). Returns an ArrayBuffer.
   */
  function encodeWav(channels, sampleRate) {
    var numChannels = Math.max(1, channels.length);
    var numFrames = channels[0] ? channels[0].length : 0;
    var bytesPerSample = 2;
    var blockAlign = numChannels * bytesPerSample;
    var dataSize = numFrames * blockAlign;
    var buffer = new ArrayBuffer(44 + dataSize);
    var view = new DataView(buffer);

    function writeString(offset, text) {
      for (var i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true); // size of the fmt chunk
    view.setUint16(20, 1, true); // format: PCM
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true); // bits per sample
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    var offset = 44;
    for (var i = 0; i < numFrames; i++) {
      for (var c = 0; c < numChannels; c++) {
        var data = channels[Math.min(c, channels.length - 1)];
        var sample = Math.max(-1, Math.min(1, data[i]));
        sample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, sample, true);
        offset += 2;
      }
    }
    return buffer;
  }

  /** Format seconds as "0:07". */
  function formatTime(seconds) {
    var total = Math.max(0, Math.floor(Number(seconds) || 0));
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  return {
    peakOf: peakOf,
    reverseChannels: reverseChannels,
    sliceChannels: sliceChannels,
    findTrimRange: findTrimRange,
    rmsOf: rmsOf,
    computePeaks: computePeaks,
    encodeWav: encodeWav,
    formatTime: formatTime
  };
});
