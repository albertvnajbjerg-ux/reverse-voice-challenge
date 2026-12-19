/*
 * Baglæns
 *
 * Tre knapper, én side:
 *   Optag            – optager mikrofonen.
 *   Afspil bagvendt  – spiller optagelsen baglæns.
 *   Afspil           – spiller optagelsen som den blev sagt.
 *
 * Al lyd håndteres lokalt i browseren og forsvinder, når fanen lukkes.
 */
(function () {
  'use strict';

  var A = window.BaglaensAudio;
  var MAX_SECONDS = 20;

  var MSG = {
    idle: 'Tryk Optag og sig noget.',
    preparing: 'Klargør mikrofonen …',
    recording: 'Optager …',
    processing: 'Vender lyden …',
    ready: 'Klar. Tryk Afspil bagvendt for at høre det baglæns – eller Afspil for originalen.',
    playingReversed: 'Spiller baglæns …',
    playingForward: 'Spiller fremlæns …',
    tryYourself: 'Prøv selv: sig det baglæns, og tryk Afspil bagvendt.',
    again: 'Prøv igen – eller optag en ny sætning.',
    quiet: 'Det lød meget stille. Prøv igen tættere på mikrofonen.'
  };

  function $(id) {
    return document.getElementById(id);
  }

  var el = {
    recordBtn: $('recordBtn'),
    playReversedBtn: $('playReversedBtn'),
    playForwardBtn: $('playForwardBtn'),
    timer: $('timer'),
    status: $('status')
  };

  var state = {
    recording: false,
    playing: null, // null | 'reversed' | 'forward'
    busy: false, // true mens optagelsen afkodes
    starting: false // true mens der ventes på mikrofonadgang
  };

  var audioCtx = null;
  var currentClip = null; // { forward, reversed, duration, silent }
  var currentPlayback = null; // { source, mode }
  var recordingsMade = 0;

  var mediaStream = null;
  var mediaRecorder = null;
  var runToken = 0;
  var recordStart = 0;
  var recordRaf = 0;
  var recordAutoStop = 0;

  /* ------------------------------------------------------------------ *
   *  UI
   * ------------------------------------------------------------------ */

  function setStatus(text, kind) {
    el.status.textContent = text;
    el.status.classList.toggle('error', kind === 'error');
  }

  function updateUi() {
    var unavailable = state.busy || state.starting;
    var canPlay = !!currentClip && !state.recording && !unavailable;

    el.recordBtn.disabled = unavailable;
    el.recordBtn.textContent = state.recording ? 'Stop' : 'Optag';
    el.recordBtn.setAttribute('aria-label', state.recording ? 'Stop optagelsen' : 'Optag');

    var reversedActive = state.playing === 'reversed';
    el.playReversedBtn.disabled = !canPlay;
    el.playReversedBtn.textContent = reversedActive ? 'Stop' : 'Afspil bagvendt';
    el.playReversedBtn.setAttribute(
      'aria-label',
      reversedActive ? 'Stop afspilningen' : 'Afspil bagvendt'
    );

    var forwardActive = state.playing === 'forward';
    el.playForwardBtn.disabled = !canPlay;
    el.playForwardBtn.textContent = forwardActive ? 'Stop' : 'Afspil';
    el.playForwardBtn.setAttribute(
      'aria-label',
      forwardActive ? 'Stop afspilningen' : 'Afspil'
    );

    if (state.recording || state.busy) {
      el.timer.hidden = false;
    } else if (currentClip) {
      el.timer.hidden = false;
      el.timer.textContent = A.formatTime(currentClip.duration);
    } else {
      el.timer.hidden = true;
      el.timer.textContent = '0:00';
    }
  }

  function afterPlaybackMessage() {
    return recordingsMade <= 1 ? MSG.tryYourself : MSG.again;
  }

  function friendlyMicError(error) {
    var name = error && error.name ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      return 'Mikrofonen er blokeret. Tillad adgang til mikrofonen i browserens adresselinje og prøv igen.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Jeg kan ikke finde en mikrofon. Tjek, at der er en mikrofon, og prøv igen.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Mikrofonen er optaget af et andet program. Luk det og prøv igen.';
    }
    if (name === 'OverconstrainedError') {
      return 'Mikrofonen kunne ikke bruges lige nu. Prøv igen.';
    }
    return 'Jeg kunne ikke få adgang til mikrofonen. Tjek tilladelserne og prøv igen.';
  }

  /* ------------------------------------------------------------------ *
   *  Lyd: Web Audio
   * ------------------------------------------------------------------ */

  function ensureContext() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('no-web-audio');
      audioCtx = new AC();
    }
    return audioCtx;
  }

  function stopPlayback() {
    var playback = currentPlayback;
    currentPlayback = null;
    state.playing = null;
    if (!playback) return;
    playback.source.onended = null;
    try {
      playback.source.stop();
    } catch (e) {}
    try {
      playback.source.disconnect();
    } catch (e) {}
  }

  function bufferFor(mode) {
    return mode === 'reversed' ? currentClip.reversed : currentClip.forward;
  }

  function playClip(mode) {
    if (!currentClip || state.recording || state.busy || state.starting) return;

    var ctx;
    try {
      ctx = ensureContext();
    } catch (e) {
      setStatus('Din browser understøtter ikke lydafspilning.', 'error');
      return;
    }

    var started = false;
    function begin() {
      if (started) return;
      started = true;
      stopPlayback();

      var source;
      try {
        source = ctx.createBufferSource();
        source.buffer = bufferFor(mode);
        source.connect(ctx.destination);
      } catch (e) {
        setStatus('Lyden kunne ikke afspilles. Prøv igen.', 'error');
        updateUi();
        return;
      }

      var playback = { source: source, mode: mode };
      source.onended = function () {
        if (currentPlayback !== playback) return;
        currentPlayback = null;
        state.playing = null;
        try {
          source.disconnect();
        } catch (e) {}
        setStatus(afterPlaybackMessage());
        updateUi();
      };

      currentPlayback = playback;
      state.playing = mode;
      setStatus(mode === 'reversed' ? MSG.playingReversed : MSG.playingForward);
      updateUi();

      try {
        source.start();
      } catch (e) {
        currentPlayback = null;
        state.playing = null;
        setStatus('Lyden kunne ikke afspilles. Prøv igen.', 'error');
        updateUi();
      }
    }

    if (ctx.state === 'suspended') {
      ctx.resume().then(begin).catch(function () {
        setStatus('Tryk igen for at høre lyden.', 'error');
        updateUi();
      });
    } else {
      begin();
    }
  }

  function onPlayClick(mode) {
    if (state.playing === mode) {
      stopPlayback();
      setStatus(afterPlaybackMessage());
      updateUi();
      return;
    }
    playClip(mode);
  }

  /* ------------------------------------------------------------------ *
   *  Optagelse
   * ------------------------------------------------------------------ */

  function pickMimeType() {
    if (typeof window.MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    var candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    for (var i = 0; i < candidates.length; i++) {
      try {
        if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
      } catch (e) {}
    }
    return '';
  }

  function tickTimer() {
    if (!state.recording) return;
    var elapsed = (performance.now() - recordStart) / 1000;
    el.timer.textContent = A.formatTime(Math.min(elapsed, MAX_SECONDS));
    recordRaf = requestAnimationFrame(tickTimer);
  }

  function stopStream() {
    if (!mediaStream) return;
    mediaStream.getTracks().forEach(function (track) {
      track.stop();
    });
    mediaStream = null;
  }

  async function startRecording() {
    if (state.recording || state.busy || state.starting) return;
    stopPlayback();

    if (
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof window.MediaRecorder === 'undefined'
    ) {
      setStatus(
        location.protocol === 'file:'
          ? 'Åbn siden via https:// eller localhost, så virker mikrofonen.'
          : 'Din browser kan ikke optage lyd. Prøv Chrome, Safari, Edge eller Firefox.',
        'error'
      );
      updateUi();
      return;
    }

    state.starting = true;
    setStatus(MSG.preparing);
    updateUi();

    var requestToken = runToken;
    var stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
    } catch (error) {
      state.starting = false;
      setStatus(friendlyMicError(error), 'error');
      updateUi();
      return;
    }
    state.starting = false;

    if (requestToken !== runToken || state.recording) {
      stream.getTracks().forEach(function (track) {
        track.stop();
      });
      updateUi();
      return;
    }

    var ctx;
    try {
      ctx = ensureContext();
      ctx.resume();
    } catch (e) {
      stream.getTracks().forEach(function (track) {
        track.stop();
      });
      setStatus('Din browser understøtter ikke lydoptagelse.', 'error');
      updateUi();
      return;
    }

    var recorder;
    var mimeType = pickMimeType();
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType: mimeType })
        : new MediaRecorder(stream);
    } catch (e) {
      try {
        recorder = new MediaRecorder(stream);
      } catch (e2) {
        stream.getTracks().forEach(function (track) {
          track.stop();
        });
        setStatus('Kunne ikke starte optageren. Prøv en anden browser.', 'error');
        updateUi();
        return;
      }
    }

    var recordedChunks = [];
    var localError = false;
    var token = runToken;
    recorder._chunks = recordedChunks;
    recorder._token = token;
    recorder.ondataavailable = function (event) {
      if (event.data && event.data.size > 0) recordedChunks.push(event.data);
    };
    recorder.onerror = function () {
      localError = true;
      if (mediaRecorder === recorder) stopRecording();
    };
    recorder.onstop = function () {
      handleRecorderStopped(recorder, recordedChunks, localError, token);
    };

    try {
      recorder.start(100);
    } catch (e) {
      stream.getTracks().forEach(function (track) {
        track.stop();
      });
      setStatus('Optagelsen kunne ikke starte. Prøv igen.', 'error');
      updateUi();
      return;
    }

    mediaStream = stream;
    mediaRecorder = recorder;
    currentClip = null;
    state.recording = true;
    recordStart = performance.now();
    el.timer.textContent = '0:00';
    setStatus(MSG.recording);
    updateUi();
    tickTimer();

    recordAutoStop = window.setTimeout(function () {
      if (state.recording) stopRecording();
    }, MAX_SECONDS * 1000);
  }

  function stopRecording() {
    if (!state.recording) return;
    state.recording = false;
    window.clearTimeout(recordAutoStop);
    cancelAnimationFrame(recordRaf);
    state.busy = true;
    setStatus(MSG.processing);
    updateUi();

    var recorder = mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch (e) {
        handleRecorderStopped(recorder, recorder._chunks || [], true, recorder._token);
      }
    } else if (!recorder) {
      state.busy = false;
      updateUi();
    }
    stopStream();
  }

  function channelsFromBuffer(audioBuffer) {
    var channels = [];
    for (var c = 0; c < audioBuffer.numberOfChannels; c++) {
      channels.push(new Float32Array(audioBuffer.getChannelData(c)));
    }
    return channels;
  }

  function audioBufferFromChannels(ctx, channels, sampleRate) {
    var buffer = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
    for (var c = 0; c < channels.length; c++) {
      buffer.copyToChannel(channels[c], c);
    }
    return buffer;
  }

  function decodeAudio(ctx, arrayBuffer) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      function ok(buffer) {
        if (settled) return;
        settled = true;
        resolve(buffer);
      }
      function fail(error) {
        if (settled) return;
        settled = true;
        reject(error || new Error('decode-failed'));
      }
      try {
        var maybePromise = ctx.decodeAudioData(arrayBuffer, ok, fail);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(ok, fail);
        }
      } catch (e) {
        fail(e);
      }
    });
  }

  async function handleRecorderStopped(recorder, recordedChunks, failed, token) {
    if (mediaRecorder === recorder) mediaRecorder = null;
    if (!recorder || token !== runToken) return;

    var mime = recorder.mimeType || (recordedChunks[0] && recordedChunks[0].type) || 'audio/webm';
    var blob = new Blob(recordedChunks, { type: mime });

    try {
      if (failed) throw new Error('recorder-error');
      if (!blob.size) throw new Error('empty-recording');

      var ctx = ensureContext();
      var arrayBuffer = await blob.arrayBuffer();
      var decoded = await decodeAudio(ctx, arrayBuffer);
      if (token !== runToken) return;
      if (!decoded || !decoded.length) throw new Error('empty-audio');

      // Skær stilhed væk i starten og slutningen, så lyden starter med det samme.
      var channels = channelsFromBuffer(decoded);
      var range = A.findTrimRange(channels, decoded.sampleRate);
      var trimmed = A.sliceChannels(channels, range.start, range.end);
      if (!trimmed[0] || !trimmed[0].length) throw new Error('empty-trim');

      var reversedChannels = A.reverseChannels(trimmed);
      currentClip = {
        forward: audioBufferFromChannels(ctx, trimmed, decoded.sampleRate),
        reversed: audioBufferFromChannels(ctx, reversedChannels, decoded.sampleRate),
        duration: trimmed[0].length / decoded.sampleRate,
        silent: range.silent
      };

      state.busy = false;
      recordingsMade++;
      updateUi();
      setStatus(range.silent ? MSG.quiet : MSG.ready);
    } catch (error) {
      if (token !== runToken) return;
      state.busy = false;
      updateUi();
      setStatus(
        error && error.message === 'recorder-error'
          ? 'Optagelsen blev afbrudt. Prøv igen.'
          : 'Jeg kunne ikke aflæse optagelsen. Prøv at optage igen.',
        'error'
      );
    }
  }

  /* ------------------------------------------------------------------ *
   *  Start
   * ------------------------------------------------------------------ */

  el.recordBtn.addEventListener('click', function () {
    if (state.recording) {
      stopRecording();
      return;
    }
    if (state.busy || state.starting) return;
    startRecording();
  });

  el.playReversedBtn.addEventListener('click', function () {
    onPlayClick('reversed');
  });

  el.playForwardBtn.addEventListener('click', function () {
    onPlayClick('forward');
  });

  // Skjules fanen midt i en optagelse, stopper vi pænt og gør klippet klar.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state.recording) stopRecording();
  });

  setStatus(MSG.idle);
  updateUi();
})();
