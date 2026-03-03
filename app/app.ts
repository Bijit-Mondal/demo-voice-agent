type Role = "user" | "assistant";

type ServerMessage = {
  type: string;
  text?: string;
  data?: string;
  format?: string;
  error?: string;
};

export function setupApp(element: HTMLElement) {
  element.innerHTML = "";

  const wsEndpoint = `${window.location.origin.replace(/^http/, "ws")}/api/voice`;

  let socket: WebSocket | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let mediaStream: MediaStream | null = null;
  let micChunks: Blob[] = [];
  let assistantBuffer = "";
  let assistantBubble: HTMLDivElement | null = null;
  let isRecording = false;
  let isAssistantSpeaking = false;
  let audioContext: AudioContext | null = null;
  let scheduledUntil = 0;
  let playbackGeneration = 0;
  let selectedInputDeviceId = "";

  const container = document.createElement("section");
  container.className = "voice-ui";

  const header = document.createElement("header");
  header.className = "voice-header";

  const title = document.createElement("h2");
  title.textContent = "Nitro Voice Assistant";

  const endpointEl = document.createElement("p");
  endpointEl.className = "voice-endpoint";
  endpointEl.textContent = wsEndpoint;

  const statusRow = document.createElement("div");
  statusRow.className = "status-row";

  const statusDot = document.createElement("span");
  statusDot.className = "status-dot";

  const statusText = document.createElement("span");
  statusText.className = "status-text";
  statusText.textContent = "Disconnected";

  statusRow.append(statusDot, statusText);
  header.append(title, endpointEl, statusRow);

  const transcript = document.createElement("div");
  transcript.className = "transcript";

  const controls = document.createElement("div");
  controls.className = "controls";

  const audioInputRow = document.createElement("div");
  audioInputRow.className = "audio-input-row";

  const audioInputLabel = document.createElement("label");
  audioInputLabel.className = "audio-input-label";
  audioInputLabel.htmlFor = "audio-input-select";
  audioInputLabel.textContent = "Microphone";

  const audioInputSelect = document.createElement("select");
  audioInputSelect.className = "audio-input-select";
  audioInputSelect.id = "audio-input-select";
  audioInputSelect.disabled = true;

  const pushToTalkButton = document.createElement("button");
  pushToTalkButton.className = "ptt";
  pushToTalkButton.textContent = "Hold to Talk";

  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "Press and hold to speak, release to send.";

  audioInputRow.append(audioInputLabel, audioInputSelect);
  controls.append(audioInputRow, pushToTalkButton, hint);
  container.append(header, transcript, controls);
  element.append(container);

  function updateAudioInputSelect(devices: MediaDeviceInfo[]) {
    const previousValue = selectedInputDeviceId || audioInputSelect.value;
    audioInputSelect.innerHTML = "";

    if (devices.length === 0) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No microphone found";
      audioInputSelect.appendChild(option);
      audioInputSelect.disabled = true;
      selectedInputDeviceId = "";
      return;
    }

    devices.forEach((device, index) => {
      const option = document.createElement("option");
      option.value = device.deviceId;
      option.textContent = device.label || `Microphone ${index + 1}`;
      audioInputSelect.appendChild(option);
    });

    const preferredExists = devices.some((device) => device.deviceId === previousValue);
    if (preferredExists) {
      audioInputSelect.value = previousValue;
      selectedInputDeviceId = previousValue;
    } else {
      const firstDevice = devices[0];
      if (!firstDevice) {
        audioInputSelect.disabled = true;
        selectedInputDeviceId = "";
        return;
      }
      audioInputSelect.value = firstDevice.deviceId;
      selectedInputDeviceId = firstDevice.deviceId;
    }

    audioInputSelect.disabled = false;
  }

  async function loadAudioInputs() {
    try {
      const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionStream.getTracks().forEach((track) => track.stop());
    } catch {
      updateAudioInputSelect([]);
      return;
    }

    const allDevices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = allDevices.filter((device) => device.kind === "audioinput");
    updateAudioInputSelect(audioInputs);
  }

  function setStatus(connected: boolean, label: string) {
    statusDot.classList.toggle("online", connected);
    statusText.textContent = label;
  }

  function addMessage(role: Role, text: string) {
    const row = document.createElement("div");
    row.className = `msg-row ${role}`;

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.textContent = text;

    row.appendChild(bubble);
    transcript.appendChild(row);
    transcript.scrollTop = transcript.scrollHeight;

    return bubble;
  }

  async function blobToBase64(blob: Blob) {
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    const chunkSize = 0x8000;

    for (let i = 0; i < bytes.length; i += chunkSize) {
      const chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...chunk);
    }

    return btoa(binary);
  }

  function getAudioContext() {
    if (!audioContext || audioContext.state === "closed") {
      audioContext = new AudioContext();
    }
    if (audioContext.state === "suspended") {
      void audioContext.resume();
    }
    return audioContext;
  }

  function clearAssistantAudioPlayback() {
    playbackGeneration += 1;
    // Invalidate the scheduled timeline by closing and nulling the context.
    // All already-scheduled BufferSourceNodes on it will go silent immediately.
    if (audioContext) {
      void audioContext.close();
      audioContext = null;
    }
    scheduledUntil = 0;
    isAssistantSpeaking = false;
  }

  async function enqueueAssistantAudio(base64: string, mimeType: string) {
    const generationAtEnqueue = playbackGeneration;

    let arrayBuffer: ArrayBuffer;
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      arrayBuffer = bytes.buffer;
    } catch {
      return;
    }

    // Decode can be slow — check generation before and after
    let audioBuffer: AudioBuffer;
    try {
      const ctx = getAudioContext();
      audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    } catch {
      return;
    }

    if (generationAtEnqueue !== playbackGeneration) return;

    const ctx = getAudioContext();
    const startAt = Math.max(ctx.currentTime, scheduledUntil);
    scheduledUntil = startAt + audioBuffer.duration;

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    source.start(startAt);

    isAssistantSpeaking = true;
    source.onended = () => {
      if (generationAtEnqueue === playbackGeneration && scheduledUntil <= ctx.currentTime + 0.05) {
        isAssistantSpeaking = false;
      }
    };
  }

  function guessMime(format?: string) {
    if (!format) {
      return "audio/mpeg";
    }
    if (format === "mp3") {
      return "audio/mpeg";
    }
    if (format === "opus") {
      return "audio/ogg; codecs=opus";
    }
    if (format === "wav") {
      return "audio/wav";
    }
    return `audio/${format}`;
  }

  function attachSocketEvents(ws: WebSocket) {
    ws.addEventListener("open", () => {
      setStatus(true, "Connected");
    });

    ws.addEventListener("close", () => {
      setStatus(false, "Disconnected");
      socket = null;
    });

    ws.addEventListener("error", () => {
      setStatus(false, "Connection error");
    });

    ws.addEventListener("message", async (event) => {
      let payload: ServerMessage;

      try {
        payload = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      if (payload.type === "text_delta" && payload.text) {
        assistantBuffer += payload.text;
        if (!assistantBubble) {
          assistantBubble = addMessage("assistant", assistantBuffer);
        } else {
          assistantBubble.textContent = assistantBuffer;
        }
      }

      if (payload.type === "stream_finish") {
        assistantBuffer = "";
        assistantBubble = null;
      }

      if ((payload.type === "audio_chunk" || payload.type === "audio") && payload.data) {
        void enqueueAssistantAudio(payload.data, guessMime(payload.format));
      }

      if (payload.type === "speech_interrupted") {
        clearAssistantAudioPlayback();
      }

      if (payload.type === "transcription_error" || payload.type === "stream_error") {
        addMessage("assistant", payload.error || "Something went wrong.");
      }
    });
  }

  function ensureSocket() {
    if (socket && socket.readyState === WebSocket.OPEN) {
      return socket;
    }

    socket = new WebSocket(wsEndpoint);
    attachSocketEvents(socket);
    setStatus(false, "Connecting...");
    return socket;
  }

  async function startRecording() {
    if (isRecording) {
      return;
    }

    if (isAssistantSpeaking && socket?.readyState === WebSocket.OPEN) {
      clearAssistantAudioPlayback();
      socket.send(JSON.stringify({ type: "interrupt", reason: "user_speaking" }));
    }

    const ws = ensureSocket();

    if (ws.readyState !== WebSocket.OPEN) {
      await new Promise<void>((resolve, reject) => {
        const onOpen = () => {
          ws.removeEventListener("open", onOpen);
          ws.removeEventListener("error", onError);
          resolve();
        };
        const onError = () => {
          ws.removeEventListener("open", onOpen);
          ws.removeEventListener("error", onError);
          reject(new Error("Unable to connect websocket"));
        };
        ws.addEventListener("open", onOpen);
        ws.addEventListener("error", onError);
      });
    }

    const audioConstraints: boolean | MediaTrackConstraints = selectedInputDeviceId
      ? { deviceId: { exact: selectedInputDeviceId } }
      : true;

    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });

    const preferredType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "audio/webm";

    mediaRecorder = new MediaRecorder(mediaStream, { mimeType: preferredType });
    micChunks = [];

    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        micChunks.push(event.data);
      }
    };

    mediaRecorder.start();
    isRecording = true;
    pushToTalkButton.classList.add("active");
    pushToTalkButton.textContent = "Listening... release to send";
  }

  async function stopRecording() {
    if (!isRecording || !mediaRecorder) {
      return;
    }

    const ws = socket;

    await new Promise<void>((resolve) => {
      mediaRecorder!.onstop = async () => {
        const recordedBlob = new Blob(micChunks, { type: mediaRecorder!.mimeType });
        const base64Audio = await blobToBase64(recordedBlob);

        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: "audio",
              data: base64Audio,
              format: mediaRecorder!.mimeType,
            }),
          );
          addMessage("user", "🎙️ Voice message sent");
        }

        resolve();
      };

      mediaRecorder!.stop();
    });

    mediaStream?.getTracks().forEach((track) => track.stop());
    mediaStream = null;
    mediaRecorder = null;
    micChunks = [];
    isRecording = false;
    pushToTalkButton.classList.remove("active");
    pushToTalkButton.textContent = "Hold to Talk";
  }

  const startPress = async () => {
    try {
      await startRecording();
    } catch {
      setStatus(false, "Mic permission denied");
      pushToTalkButton.classList.remove("active");
      pushToTalkButton.textContent = "Hold to Talk";
    }
  };

  const stopPress = async () => {
    await stopRecording();
  };

  pushToTalkButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    void startPress();
  });

  pushToTalkButton.addEventListener("pointerup", (event) => {
    event.preventDefault();
    void stopPress();
  });

  pushToTalkButton.addEventListener("pointerleave", () => {
    if (isRecording) {
      void stopPress();
    }
  });

  pushToTalkButton.addEventListener("pointercancel", () => {
    if (isRecording) {
      void stopPress();
    }
  });

  audioInputSelect.addEventListener("change", () => {
    selectedInputDeviceId = audioInputSelect.value;
  });

  const onDeviceChange = () => {
    void loadAudioInputs();
  };

  navigator.mediaDevices.addEventListener("devicechange", onDeviceChange);

  window.addEventListener("beforeunload", () => {
    socket?.close();
    mediaStream?.getTracks().forEach((track) => track.stop());
    navigator.mediaDevices.removeEventListener("devicechange", onDeviceChange);
  });

  void loadAudioInputs();
  ensureSocket();
}
