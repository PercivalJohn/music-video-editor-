const video = document.querySelector("#sourceVideo");
const image = document.querySelector("#sourceImage");
const audio = document.querySelector("#sourceAudio");
const canvas = document.querySelector("#previewCanvas");
const context = canvas.getContext("2d");
const dialog = document.querySelector("#exportDialog");
const resultDialog = document.querySelector("#resultDialog");
const scrubber = document.querySelector("#scrubber");
const trimStart = document.querySelector("#trimStart");
const trimEnd = document.querySelector("#trimEnd");

const state = {
  videoUrl: null,
  imageUrl: null,
  audioUrl: null,
  photoPlaying: false,
  photoStartTime: 0,
  photoStartedAt: 0,
  photoPlayTimer: null,
  audioContext: null,
  inputMix: null,
  videoGain: null,
  musicGain: null,
  bands: [],
  bassFilter: null,
  punchCompressor: null,
  makeupGain: null,
  limiter: null,
  analyser: null,
  recordDestination: null,
  videoSource: null,
  audioSource: null,
  recorder: null,
  exportStream: null,
  canvasStream: null,
  exportedFile: null,
  exportTimer: null,
  toastTimer: null,
  dragging: false,
};

const frequencies = [60, 250, 1000, 4000, 12000];
const presets = {
  balanced: [0, 0, 0, 0, 0],
  vocal: [-2, 1, 3, 2, -1],
  dance: [5, 3, 0, 2, 4],
  power: [7, 5, -2, 1, 3],
};

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  return `${String(minutes).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function clipLabel(file) {
  return file.name.length > 22 ? `${file.name.slice(0, 19)}…` : file.name;
}

function updateProjectStatus(message = "All changes are in your browser") {
  document.querySelector("#projectStatus").textContent = message;
}

function getDuration() {
  if (state.videoUrl && Number.isFinite(video.duration)) return video.duration;
  if (state.audioUrl && Number.isFinite(audio.duration)) return audio.duration;
  return state.imageUrl ? 10 : 0;
}

function getCurrentTime() {
  if (state.videoUrl && Number.isFinite(video.duration)) return video.currentTime;
  if (state.audioUrl && Number.isFinite(audio.duration)) return audio.currentTime;
  if (state.photoPlaying) return state.photoStartTime + (performance.now() - state.photoStartedAt) / 1000;
  return state.photoStartTime;
}

function updateDuration() {
  const duration = getDuration();
  document.querySelector("#durationTime").textContent = formatTime(duration);
  trimStart.max = String(duration);
  trimEnd.max = String(duration);
  if (Number(trimEnd.value) === 0 || Number(trimEnd.value) > duration) {
    trimEnd.value = duration ? duration.toFixed(1) : "0";
  }
  document.querySelector("#videoTrack").classList.toggle("has-file", Boolean(state.videoUrl || state.imageUrl));
  document.querySelector("#audioTrack").classList.toggle("has-file", Boolean(state.audioUrl));
}

function makeAudioGraph() {
  if (state.audioContext) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    showToast("Audio effects need a browser with Web Audio support.");
    return;
  }

  const audioContext = new AudioContextClass();
  state.audioContext = audioContext;
  state.inputMix = audioContext.createGain();
  state.videoGain = audioContext.createGain();
  state.musicGain = audioContext.createGain();
  state.bands = frequencies.map((frequency, index) => {
    const filter = audioContext.createBiquadFilter();
    filter.type = "peaking";
    filter.frequency.value = frequency;
    filter.Q.value = index === 0 || index === 4 ? 0.8 : 1;
    return filter;
  });
  state.bassFilter = audioContext.createBiquadFilter();
  state.bassFilter.type = "lowshelf";
  state.bassFilter.frequency.value = 120;
  state.punchCompressor = audioContext.createDynamicsCompressor();
  state.makeupGain = audioContext.createGain();
  state.limiter = audioContext.createDynamicsCompressor();
  state.limiter.threshold.value = -1.5;
  state.limiter.knee.value = 0;
  state.limiter.ratio.value = 20;
  state.limiter.attack.value = 0.001;
  state.limiter.release.value = 0.12;
  state.analyser = audioContext.createAnalyser();
  state.analyser.fftSize = 256;
  state.recordDestination = audioContext.createMediaStreamDestination();

  state.videoGain.connect(state.inputMix);
  state.musicGain.connect(state.inputMix);
  let node = state.inputMix;
  for (const band of state.bands) {
    node.connect(band);
    node = band;
  }
  node.connect(state.bassFilter);
  state.bassFilter.connect(state.punchCompressor);
  state.punchCompressor.connect(state.makeupGain);
  state.makeupGain.connect(state.limiter);
  state.limiter.connect(state.analyser);
  state.analyser.connect(audioContext.destination);
  state.analyser.connect(state.recordDestination);

  try {
    state.videoSource = audioContext.createMediaElementSource(video);
    state.videoSource.connect(state.videoGain);
    state.audioSource = audioContext.createMediaElementSource(audio);
    state.audioSource.connect(state.musicGain);
  } catch (error) {
    console.error("Could not initialize the audio mixer:", error);
    showToast("Audio mixing could not start in this browser.");
  }
  updateAudioGraph();
}

function updateAudioGraph() {
  if (!state.audioContext) return;
  state.videoGain.gain.setTargetAtTime(Number(document.querySelector("#footageVolume").value) / 100, state.audioContext.currentTime, 0.015);
  state.musicGain.gain.setTargetAtTime(Number(document.querySelector("#musicVolume").value) / 100, state.audioContext.currentTime, 0.015);
  for (const [index, band] of state.bands.entries()) {
    band.gain.setTargetAtTime(Number(document.querySelector(`[data-band="${index}"]`).value), state.audioContext.currentTime, 0.015);
  }
  state.bassFilter.gain.setTargetAtTime(Number(document.querySelector("#bassBoost").value), state.audioContext.currentTime, 0.015);
  const punch = Number(document.querySelector("#punchControl").value);
  state.punchCompressor.threshold.setTargetAtTime(-3 - punch * 0.17, state.audioContext.currentTime, 0.015);
  state.punchCompressor.knee.setTargetAtTime(24 - punch * 0.2, state.audioContext.currentTime, 0.015);
  state.punchCompressor.ratio.setTargetAtTime(1 + punch * 0.11, state.audioContext.currentTime, 0.015);
  state.punchCompressor.attack.setTargetAtTime(0.025 - punch * 0.0002, state.audioContext.currentTime, 0.015);
  state.punchCompressor.release.setTargetAtTime(0.25 - punch * 0.001, state.audioContext.currentTime, 0.015);
  state.makeupGain.gain.setTargetAtTime(1 + punch * 0.008, state.audioContext.currentTime, 0.015);
}

function setRangeFill(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const fill = ((value - min) / (max - min)) * 100;
  input.style.setProperty("--fill", `${fill}%`);
}

function drawCanvas() {
  const width = canvas.width;
  const height = canvas.height;
  context.fillStyle = "#14131b";
  context.fillRect(0, 0, width, height);

  const source = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0
    ? { element: video, width: video.videoWidth, height: video.videoHeight }
    : image.complete && image.naturalWidth > 0
      ? { element: image, width: image.naturalWidth, height: image.naturalHeight }
      : null;
  if (source) {
    const scale = Math.max(width / source.width, height / source.height);
    const cropWidth = width / scale;
    const cropHeight = height / scale;
    context.drawImage(source.element, (source.width - cropWidth) / 2, (source.height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, width, height);
    const shade = context.createLinearGradient(0, height * 0.45, 0, height);
    shade.addColorStop(0, "transparent");
    shade.addColorStop(1, "rgba(10, 8, 15, .55)");
    context.fillStyle = shade;
    context.fillRect(0, 0, width, height);
  } else {
    const gradient = context.createRadialGradient(width * 0.5, height * 0.47, 10, width * 0.5, height * 0.5, width * 0.75);
    gradient.addColorStop(0, "#392940");
    gradient.addColorStop(0.5, "#211c2b");
    gradient.addColorStop(1, "#11131b");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }

  if (state.analyser && (audio.paused && video.paused)) {
    requestAnimationFrame(drawCanvas);
    return;
  }
  if (!video.videoWidth && !image.naturalWidth && state.analyser) {
    const data = new Uint8Array(state.analyser.frequencyBinCount);
    state.analyser.getByteFrequencyData(data);
    const barCount = 42;
    const barWidth = width / (barCount * 2.3);
    for (let index = 0; index < barCount; index += 1) {
      const heightValue = Math.max(3, (data[index] / 255) * height * 0.32);
      const x = width / 2 + (index - barCount / 2) * (barWidth * 1.7);
      context.fillStyle = `rgba(211, 150, 236, ${0.38 + data[index] / 600})`;
      context.fillRect(x, height * 0.68 - heightValue / 2, barWidth, heightValue);
      context.fillRect(x, height * 0.68 + heightValue / 2, barWidth, heightValue);
    }
    context.textAlign = "center";
    context.fillStyle = "#f3eaff";
    context.font = `600 ${Math.round(width * 0.075)}px "Space Grotesk", sans-serif`;
    context.fillText(document.querySelector("#projectName").value || "Music video", width / 2, height * 0.38);
    context.fillStyle = "#c8b9d1";
    context.font = `${Math.round(width * 0.022)}px "DM Sans", sans-serif`;
    context.fillText("A SOUND THAT'S ALL YOURS", width / 2, height * 0.43);
  }
  requestAnimationFrame(drawCanvas);
}

function showPreviewState() {
  const hasMedia = Boolean(state.videoUrl || state.imageUrl || state.audioUrl);
  document.querySelector("#previewOverlay").classList.toggle("hidden", hasMedia);
  document.querySelector("#previewQuality").textContent = hasMedia ? "Live" : "Ready";
}

function updateTimeUI() {
  const duration = getDuration();
  const current = getCurrentTime();
  document.querySelector("#currentTime").textContent = formatTime(current);
  scrubber.value = duration ? String((current / duration) * 1000) : "0";
  scrubber.style.setProperty("--progress", `${duration ? (current / duration) * 100 : 0}%`);
  if (state.recorder?.state === "recording" && current >= getTrimEnd() - 0.04) finishExport();
  if (state.dragging) return;
  if (state.videoUrl && state.audioUrl && !audio.paused && Math.abs(audio.currentTime - video.currentTime) > 0.35) {
    audio.currentTime = Math.min(video.currentTime, audio.duration || video.currentTime);
  }
}

function getTrimStart() {
  return Math.max(0, Number(trimStart.value) || 0);
}

function getTrimEnd() {
  const duration = getDuration();
  const requestedEnd = Number(trimEnd.value);
  return Math.min(duration, requestedEnd > 0 ? requestedEnd : duration);
}

function seekTo(seconds) {
  const duration = getDuration();
  const target = Math.max(0, Math.min(seconds, duration));
  if (state.videoUrl && Number.isFinite(video.duration)) video.currentTime = target;
  if (state.audioUrl && Number.isFinite(audio.duration)) audio.currentTime = Math.min(target, audio.duration);
  if (state.imageUrl && !state.videoUrl && !state.audioUrl) {
    state.photoStartTime = target;
    state.photoStartedAt = performance.now();
  }
  updateTimeUI();
}

function startPhotoPlayback() {
  state.photoPlaying = true;
  state.photoStartTime = getCurrentTime();
  state.photoStartedAt = performance.now();
  clearInterval(state.photoPlayTimer);
  state.photoPlayTimer = setInterval(() => {
    updateTimeUI();
    stopAtTrimEnd();
  }, 33);
}

async function playFromCurrent() {
  if (!state.videoUrl && !state.imageUrl && !state.audioUrl) {
    showToast("Add footage or a music track before playing.");
    return;
  }
  makeAudioGraph();
  if (state.audioContext?.state === "suspended") await state.audioContext.resume();
  const end = getTrimEnd();
  const current = getCurrentTime();
  if (current < getTrimStart() || current >= end) seekTo(getTrimStart());
  const playback = [];
  if (state.videoUrl) playback.push(video.play());
  if (state.audioUrl) playback.push(audio.play());
  if (state.imageUrl && !state.audioUrl) startPhotoPlayback();
  try {
    await Promise.all(playback);
    document.querySelector("#playIcon").textContent = "Ⅱ";
    document.querySelector("#playButton").setAttribute("aria-label", "Pause preview");
  } catch (error) {
    console.error("Preview playback failed:", error);
    showToast("This media could not be played. Try a different file format.");
  }
}

function pausePlayback() {
  if (state.photoPlaying) state.photoStartTime = getCurrentTime();
  state.photoPlaying = false;
  clearInterval(state.photoPlayTimer);
  state.photoPlayTimer = null;
  video.pause();
  audio.pause();
  document.querySelector("#playIcon").textContent = "▶";
  document.querySelector("#playButton").setAttribute("aria-label", "Play preview");
}

function stopAtTrimEnd() {
  const current = getCurrentTime();
  if (current >= getTrimEnd()) {
    pausePlayback();
    seekTo(getTrimEnd());
  }
}

function loadMedia(kind, file) {
  if (!file) return;
  const isFootage = kind === "video";
  const isImage = isFootage && file.type.startsWith("image/");
  if (isFootage && !file.type.startsWith("video/") && !isImage) {
    showToast("Choose a video or photo file to add footage.");
    return;
  }
  if (!isFootage && !file.type.startsWith("audio/")) {
    showToast("Choose an audio file to add a music track.");
    return;
  }
  pausePlayback();
  const url = URL.createObjectURL(file);
  if (isFootage) {
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
    if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
    state.videoUrl = isImage ? null : url;
    state.imageUrl = isImage ? url : null;
    video.pause();
    video.removeAttribute("src");
    video.load();
    image.removeAttribute("src");
    if (isImage) {
      image.src = url;
    } else {
      video.src = url;
    }
    document.querySelector("#videoFileName").textContent = clipLabel(file);
    document.querySelector("#videoTrackLabel").textContent = clipLabel(file);
    if (!isImage) video.load();
  } else {
    if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = url;
    audio.src = url;
    document.querySelector("#audioFileName").textContent = clipLabel(file);
    document.querySelector("#audioTrackLabel").textContent = clipLabel(file);
    audio.load();
  }
  makeAudioGraph();
  updateProjectStatus(`${file.name} added`);
  showPreviewState();
  updateDuration();
  seekTo(0);
}

function makeFilename() {
  const name = document.querySelector("#projectName").value.trim() || "music-video";
  return `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "music-video"}.webm`;
}

function downloadVideoFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function showExportResult(file) {
  const shareButton = document.querySelector("#shareVideoButton");
  const shareMessage = document.querySelector("#shareMessage");
  const canShareFile = typeof navigator.share === "function"
    && typeof navigator.canShare === "function"
    && navigator.canShare({ files: [file] });
  document.querySelector("#resultFileName").textContent = file.name;
  shareButton.hidden = !canShareFile;
  shareMessage.textContent = canShareFile
    ? "Choose a compatible app from your device’s share menu. Posting availability depends on each app."
    : "Sharing files isn’t available in this browser. Your download is ready to upload manually.";
  if (!resultDialog.open) resultDialog.showModal();
}

async function shareExportedFile() {
  const file = state.exportedFile;
  if (!file || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || !navigator.canShare({ files: [file] })) {
    showToast("File sharing is not available in this browser. Use the downloaded video instead.");
    return;
  }
  try {
    await navigator.share({ files: [file], title: file.name, text: "Made with Pulsecut" });
  } catch (error) {
    if (error.name !== "AbortError") {
      console.error("Could not share the exported video:", error);
      showToast("The video could not be shared. Your downloaded file is still available.");
    }
  }
}

function recorderOptions() {
  const candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  const mimeType = candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
  return mimeType ? { mimeType } : undefined;
}

async function startExport() {
  if (!state.videoUrl && !state.imageUrl && !state.audioUrl) {
    showToast("Add footage or a music track before exporting.");
    return;
  }
  if (state.recorder?.state === "recording") return;
  if (typeof MediaRecorder === "undefined" || !canvas.captureStream) {
    showToast("Video export is not supported in this browser. Try a current version of Chrome or Edge.");
    return;
  }
  makeAudioGraph();
  if (!state.audioContext || !state.recordDestination) return;
  if (state.audioContext.state === "suspended") await state.audioContext.resume();

  const end = getTrimEnd();
  const start = getTrimStart();
  if (end <= start) {
    showToast("Trim end must be later than trim start.");
    return;
  }

  const size = Number(document.querySelector("#exportSize").value);
  canvas.width = size;
  canvas.height = size;
  const videoStream = canvas.captureStream(30);
  state.canvasStream = videoStream;
  const tracks = [...videoStream.getVideoTracks(), ...state.recordDestination.stream.getAudioTracks()];
  state.exportStream = new MediaStream(tracks);
  const chunks = [];
  try {
    state.recorder = new MediaRecorder(state.exportStream, recorderOptions());
  } catch (error) {
    console.error("Could not start video export:", error);
    showToast("Export could not start. Try a lower resolution or another browser.");
    videoStream.getTracks().forEach((track) => track.stop());
    state.canvasStream = null;
    state.exportStream = null;
    return;
  }
  state.recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size) chunks.push(event.data);
  });
  state.recorder.addEventListener("stop", () => {
    const blob = new Blob(chunks, { type: state.recorder.mimeType || "video/webm" });
    if (blob.size) {
      state.exportedFile = new File([blob], makeFilename(), { type: blob.type });
      downloadVideoFile(state.exportedFile);
      document.querySelector("#exportStatus").textContent = `Done · ${size} × ${size} video downloaded`;
      document.querySelector("#exportProgress").style.width = "100%";
      document.querySelector("#cancelExportButton").textContent = "Close";
      showToast("Your music video is ready.");
      showExportResult(state.exportedFile);
    } else {
      document.querySelector("#exportStatus").textContent = "No video data was recorded. Try exporting again.";
      showToast("The export did not contain video data.");
    }
    if (dialog.open) dialog.close();
    state.canvasStream?.getTracks().forEach((track) => track.stop());
    state.canvasStream = null;
    state.exportStream = null;
    clearInterval(state.exportTimer);
    pausePlayback();
  }, { once: true });

  document.querySelector("#startExportButton").disabled = true;
  document.querySelector("#cancelExportButton").textContent = "Stop export";
  document.querySelector("#exportProgressWrap").hidden = false;
  document.querySelector("#exportStatus").textContent = "Rendering your video…";
  document.querySelector("#exportProgress").style.width = "2%";
  state.recorder.start(500);
  pausePlayback();
  seekTo(start);
  state.exportTimer = setInterval(() => {
    const current = getCurrentTime();
    const fraction = Math.max(0, Math.min(1, (current - start) / (end - start)));
    document.querySelector("#exportProgress").style.width = `${Math.max(2, fraction * 100)}%`;
  }, 200);
  try {
    const playback = [];
    if (state.videoUrl) playback.push(video.play());
    if (state.audioUrl) playback.push(audio.play());
    if (state.imageUrl && !state.audioUrl) startPhotoPlayback();
    await Promise.all(playback);
  } catch (error) {
    console.error("Could not play media for export:", error);
    finishExport();
    showToast("The media stopped before export could begin.");
  }
}

function finishExport() {
  if (state.recorder?.state === "recording") {
    state.recorder.stop();
    document.querySelector("#startExportButton").disabled = false;
  }
}

function resetProject() {
  if (state.recorder?.state === "recording") finishExport();
  pausePlayback();
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
  if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
  canvas.width = 720;
  canvas.height = 720;
  state.exportedFile = null;
  state.videoUrl = null;
  state.imageUrl = null;
  state.audioUrl = null;
  video.removeAttribute("src");
  image.removeAttribute("src");
  audio.removeAttribute("src");
  video.load();
  audio.load();
  document.querySelector("#videoFileName").textContent = "Add a video or photo";
  document.querySelector("#audioFileName").textContent = "Add a song or audio";
  document.querySelector("#videoTrackLabel").textContent = "Add video footage";
  document.querySelector("#audioTrackLabel").textContent = "Add a music track";
  document.querySelector("#videoTrack").classList.remove("has-file");
  document.querySelector("#audioTrack").classList.remove("has-file");
  document.querySelector("#projectName").value = "Untitled music video";
  trimStart.value = "0";
  trimEnd.value = "0";
  document.querySelector("#musicVolume").value = "80";
  document.querySelector("#footageVolume").value = "35";
  document.querySelector("#bassBoost").value = "6";
  document.querySelector("#punchControl").value = "55";
  document.querySelector("#musicVolumeValue").textContent = "80%";
  document.querySelector("#footageVolumeValue").textContent = "35%";
  document.querySelector("#bassValue").textContent = "+6 dB";
  document.querySelector("#punchValue").textContent = "55%";
  for (const input of document.querySelectorAll(".range-control")) setRangeFill(input);
  applyPreset("balanced");
  showPreviewState();
  updateDuration();
  seekTo(0);
  updateProjectStatus("Your studio is ready");
  showToast("New project ready.");
}

document.querySelector("#videoFile").addEventListener("change", (event) => loadMedia("video", event.target.files[0]));
document.querySelector("#audioFile").addEventListener("change", (event) => loadMedia("audio", event.target.files[0]));
video.addEventListener("loadedmetadata", () => { updateDuration(); showPreviewState(); });
image.addEventListener("load", () => { updateDuration(); showPreviewState(); });
image.addEventListener("error", () => {
  if (!state.imageUrl) return;
  URL.revokeObjectURL(state.imageUrl);
  state.imageUrl = null;
  image.removeAttribute("src");
  document.querySelector("#videoFileName").textContent = "Add a video or photo";
  document.querySelector("#videoTrackLabel").textContent = "Add video footage";
  updateDuration();
  showPreviewState();
  showToast("This photo could not be opened. Try a different image file.");
});
audio.addEventListener("loadedmetadata", () => { updateDuration(); showPreviewState(); });
video.addEventListener("timeupdate", () => { updateTimeUI(); stopAtTrimEnd(); });
audio.addEventListener("timeupdate", () => { updateTimeUI(); stopAtTrimEnd(); });
video.addEventListener("ended", pausePlayback);
audio.addEventListener("ended", () => { if (!state.videoUrl) pausePlayback(); });

document.querySelector("#playButton").addEventListener("click", () => {
  if (!video.paused || !audio.paused || state.photoPlaying) pausePlayback();
  else playFromCurrent();
});
document.querySelector("#restartButton").addEventListener("click", () => {
  pausePlayback();
  seekTo(getTrimStart());
});
scrubber.addEventListener("input", () => {
  const duration = getDuration();
  seekTo((Number(scrubber.value) / 1000) * duration);
});
trimStart.addEventListener("change", () => {
  const duration = getDuration();
  trimStart.value = String(Math.max(0, Math.min(Number(trimStart.value) || 0, duration)));
  if (Number(trimEnd.value) <= Number(trimStart.value)) trimEnd.value = duration.toFixed(1);
});
trimEnd.addEventListener("change", () => {
  const duration = getDuration();
  trimEnd.value = String(Math.max(getTrimStart(), Math.min(Number(trimEnd.value) || duration, duration)));
});

for (const input of document.querySelectorAll(".range-control")) {
  setRangeFill(input);
  input.addEventListener("input", () => {
    setRangeFill(input);
    if (input.id === "musicVolume") document.querySelector("#musicVolumeValue").textContent = `${input.value}%`;
    if (input.id === "footageVolume") document.querySelector("#footageVolumeValue").textContent = `${input.value}%`;
    if (input.id === "bassBoost") document.querySelector("#bassValue").textContent = `+${input.value} dB`;
    if (input.id === "punchControl") document.querySelector("#punchValue").textContent = `${input.value}%`;
    updateAudioGraph();
  });
}
for (const input of document.querySelectorAll(".eq-range")) {
  input.addEventListener("input", () => {
    const value = Number(input.value);
    const index = Number(input.dataset.band);
    document.querySelector(`#eqValue${index}`).textContent = `${value > 0 ? "+" : ""}${value}`;
    input.style.setProperty("--fill", `${((value + 12) / 24) * 100}%`);
    document.querySelectorAll(".preset-button").forEach((button) => button.classList.remove("active"));
    updateAudioGraph();
  });
  input.style.setProperty("--fill", "50%");
}

function applyPreset(name) {
  presets[name].forEach((value, index) => {
    const input = document.querySelector(`[data-band="${index}"]`);
    input.value = String(value);
    document.querySelector(`#eqValue${index}`).textContent = `${value > 0 ? "+" : ""}${value}`;
    input.style.setProperty("--fill", `${((value + 12) / 24) * 100}%`);
  });
  document.querySelectorAll(".preset-button").forEach((button) => button.classList.toggle("active", button.dataset.preset === name));
  if (name === "power") {
    const bass = document.querySelector("#bassBoost");
    const punch = document.querySelector("#punchControl");
    bass.value = "16";
    punch.value = "82";
    document.querySelector("#bassValue").textContent = "+16 dB";
    document.querySelector("#punchValue").textContent = "82%";
    setRangeFill(bass);
    setRangeFill(punch);
  }
  updateAudioGraph();
}

document.querySelectorAll(".preset-button").forEach((button) => button.addEventListener("click", () => applyPreset(button.dataset.preset)));
document.querySelector("#resetEqButton").addEventListener("click", () => applyPreset("balanced"));
document.querySelector("#projectName").addEventListener("input", () => updateProjectStatus("Project name updated"));
const installAppButton = document.querySelector("#installAppButton");
let installPrompt = null;

if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) {
  installAppButton.hidden = true;
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installAppButton.hidden = true;
  showToast("Pulsecut was installed.");
});

installAppButton.addEventListener("click", async () => {
  if (!installPrompt) {
    showToast("Use your browser menu and choose Install app or Add to Home Screen.");
    return;
  }
  await installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  installPrompt = null;
  if (outcome === "accepted") showToast("Pulsecut is installing.");
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js").catch((error) => {
    console.error("Could not register the offline app worker:", error);
  });
}

document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  window.scrollTo({ top: 0, behavior: "smooth" });
});
document.querySelector("#newProjectButton").addEventListener("click", resetProject);
document.querySelector("#exportButton").addEventListener("click", () => {
  document.querySelector("#exportProgressWrap").hidden = true;
  document.querySelector("#startExportButton").disabled = false;
  document.querySelector("#cancelExportButton").textContent = "Cancel";
  document.querySelector("#exportProgress").style.width = "0%";
  if (typeof dialog.showModal === "function") dialog.showModal();
  else showToast("Your browser cannot open the export settings.");
});
document.querySelector("#startExportButton").addEventListener("click", startExport);
document.querySelector("#cancelExportButton").addEventListener("click", () => {
  if (state.recorder?.state === "recording") finishExport();
  else if (document.querySelector("#cancelExportButton").textContent === "Close") dialog.close();
  else dialog.close();
});
document.querySelector("#downloadAgainButton").addEventListener("click", () => {
  if (state.exportedFile) downloadVideoFile(state.exportedFile);
});
document.querySelector("#shareVideoButton").addEventListener("click", shareExportedFile);
document.querySelector("#closeResultButton").addEventListener("click", () => resultDialog.close());

for (const card of document.querySelectorAll(".upload-card")) {
  card.addEventListener("dragover", (event) => { event.preventDefault(); card.classList.add("drag-over"); });
  card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
  card.addEventListener("drop", (event) => {
    event.preventDefault();
    card.classList.remove("drag-over");
    const file = event.dataTransfer.files[0];
    loadMedia(card.htmlFor === "videoFile" ? "video" : "audio", file);
  });
}

drawCanvas();
